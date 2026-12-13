-- KARTZO UPDATE 19: orders from your Shopify website come into Kartzo by themselves
-- Copy EVERYTHING in this file, paste into Supabase SQL Editor (New query), click Run.
-- Run UPDATE-13 first. Safe to run more than once.

-- 1) Signature checking (Shopify signs every order it sends with your secret key)
create extension if not exists pgcrypto with schema extensions;

-- 2) Orders can now be taken by: staff, owner (you) or website
alter table orders drop constraint if exists orders_taken_by_check;
alter table orders add constraint orders_taken_by_check check (taken_by in ('staff', 'owner', 'website'));

-- 3) Every order Shopify sends, and what happened to it
create table if not exists shopify_orders (
  shopify_id   bigint primary key,
  name         text,                       -- the Shopify order number, e.g. #1007
  received_at  timestamptz not null default now(),
  status       text not null default 'new' check (status in ('new', 'imported', 'needs_fix', 'cancelled', 'ignored')),
  problem      text,
  order_id     uuid references orders(id) on delete set null,
  order_code   text,
  fix          jsonb not null default '{}'::jsonb,   -- corrections you typed (phone, pincode …)
  payload      jsonb not null
);
create index if not exists shopify_orders_received on shopify_orders (received_at desc);

-- 4) Which Kartzo product(s) each Shopify product is (a combo can be several)
create table if not exists shopify_product_map (
  key          text primary key,           -- lower-case Shopify product title (" / variant" when it has one)
  product_ids  uuid[] not null
);

alter table shopify_orders enable row level security;
alter table shopify_product_map enable row level security;
drop policy if exists "owner full access" on shopify_orders;
drop policy if exists "owner full access" on shopify_product_map;
create policy "owner full access" on shopify_orders for all to authenticated using (true) with check (true);
create policy "owner full access" on shopify_product_map for all to authenticated using (true) with check (true);

-- 5) Phone numbers: "+91 98470 12345" / "098470 12345" → 9847012345
create or replace function kz_shopify_phone(t text)
returns text language sql immutable as $$
  select case
    when length(d) = 12 and d like '91%' then right(d, 10)
    when length(d) = 11 and d like '0%' then right(d, 10)
    else d end
  from (select regexp_replace(coalesce(t, ''), '\D', '', 'g') as d) x
$$;

-- What a Shopify line item is called in the product matches list
create or replace function kz_shopify_key(li jsonb)
returns text language sql immutable as $$
  select lower(trim(li->>'title')) ||
    case when coalesce(li->>'variant_title', '') not in ('', 'Default Title') then ' / ' || lower(trim(li->>'variant_title')) else '' end
$$;

-- 6) Turns one Shopify order into a Kartzo order. Returns the Kartzo order ID, or null when something needs fixing.
create or replace function shopify_import(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare
  s record;
  p jsonb;
  f jsonb;
  addr jsonb;
  li jsonb;
  k text;
  ids uuid[];
  w_total numeric;
  line_total numeric;
  q int;
  pr record;
  items jsonb := '[]'::jsonb;
  problems text[] := '{}';
  unmatched text[] := '{}';
  v_name text;
  v_phone text;
  v_pin text;
  v_address text;
  v_total int;
  v_outstanding int;
  v_cod boolean;
  v_mode text;
  v_advance int;
  c record;
  code text;
begin
  select * into s from shopify_orders where shopify_id = p_id for update;
  if not found then return null; end if;
  if s.status in ('imported', 'cancelled', 'ignored') then return s.order_code; end if;
  p := s.payload;
  f := s.fix;
  addr := coalesce(p->'shipping_address', p->'billing_address', '{}'::jsonb);

  v_name := upper(coalesce(nullif(trim(f->>'customer_name'), ''), nullif(trim(addr->>'name'), ''),
    nullif(trim(concat_ws(' ', p->'customer'->>'first_name', p->'customer'->>'last_name')), ''), ''));
  v_phone := kz_shopify_phone(coalesce(nullif(f->>'phone', ''), nullif(addr->>'phone', ''), nullif(p->>'phone', ''),
    nullif(p->'customer'->>'phone', ''), nullif(p->'billing_address'->>'phone', ''), ''));
  v_pin := regexp_replace(coalesce(nullif(f->>'pincode', ''), addr->>'zip', ''), '\D', '', 'g');
  v_address := upper(coalesce(nullif(trim(f->>'address'), ''), concat_ws(E'\n',
    nullif(trim(addr->>'address1'), ''), nullif(trim(addr->>'address2'), ''),
    nullif(trim(addr->>'city'), ''), nullif(trim(addr->>'province'), ''))));

  if v_name = '' then problems := array_append(problems, 'Name is missing'::text); end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then problems := array_append(problems, 'Check the phone number'::text); end if;
  if v_pin !~ '^[1-9][0-9]{5}$' then problems := array_append(problems, 'Check the pincode'::text); end if;
  if length(coalesce(v_address, '')) < 10 then problems := array_append(problems, 'Address is too short'::text); end if;

  -- money: COD orders are paid on delivery, everything else was paid online
  v_total := round(coalesce(nullif(p->>'current_total_price', '')::numeric, nullif(p->>'total_price', '')::numeric, 0));
  v_outstanding := round(coalesce(nullif(p->>'total_outstanding', '')::numeric, v_total));
  v_cod := exists (
    select 1 from jsonb_array_elements_text(coalesce(p->'payment_gateway_names', '[]'::jsonb)) g
    where g ilike '%cash on delivery%' or g ilike '%(cod)%' or lower(g) = 'cod'
  );
  if v_cod and coalesce(p->>'financial_status', '') <> 'paid' then
    v_mode := 'cod';
    v_advance := case when p->>'financial_status' = 'partially_paid' then greatest(0, v_total - v_outstanding) else 0 end;
  else
    v_mode := 'paid';
    v_advance := v_total;
  end if;

  -- products
  for li in select value from jsonb_array_elements(coalesce(p->'line_items', '[]'::jsonb)) loop
    q := coalesce(nullif(li->>'current_quantity', '')::int, nullif(li->>'quantity', '')::int, 0);
    continue when q <= 0;
    k := kz_shopify_key(li);
    select product_ids into ids from shopify_product_map where key = k;
    if ids is null then
      select product_ids into ids from shopify_product_map where key = lower(trim(li->>'title'));
    end if;
    if ids is null then
      select array[id] into ids from products where lower(name) = lower(trim(li->>'title')) limit 1;
    end if;
    if ids is null or cardinality(ids) = 0 then
      unmatched := array_append(unmatched, li->>'title' ||
        case when coalesce(li->>'variant_title', '') not in ('', 'Default Title') then ' / ' || (li->>'variant_title') else '' end);
      ids := null;
      continue;
    end if;

    -- the line's price after discount, shared between the products of a combo by their COD price
    line_total := coalesce(nullif(li->>'price', '')::numeric, 0) * q - coalesce(nullif(li->>'total_discount', '')::numeric, 0);
    select sum(greatest(price_cod, 1)) into w_total from products where id = any(ids);
    for pr in select id, cost, price_cod from products where id = any(ids) loop
      items := items || jsonb_build_object(
        'product_id', pr.id,
        'qty', q,
        'unit_cost', pr.cost,
        'unit_price', round(line_total * greatest(pr.price_cod, 1) / w_total / q)
      );
    end loop;
    ids := null;
  end loop;

  if cardinality(unmatched) > 0 then
    problems := array_append(problems, 'Match product: ' || array_to_string(unmatched, ', '));
  elsif jsonb_array_length(items) = 0 then
    problems := array_append(problems, 'No products in this order'::text);
  end if;

  if cardinality(problems) > 0 then
    update shopify_orders set status = 'needs_fix', problem = array_to_string(problems, ' · ') where shopify_id = p_id;
    return null;
  end if;

  -- India Post unless it isn't set up
  select id, default_shipping_cost, shipping_cost_outside, default_rto_charge, cod_fee_slabs into c
  from couriers where active
  order by (name ilike 'india post%') desc, created_at
  limit 1;

  select x into code from create_orders(jsonb_build_array(jsonb_build_object(
    'order_date', ((coalesce(nullif(p->>'created_at', '')::timestamptz, now())) at time zone 'Asia/Kolkata')::date,
    'customer_name', v_name,
    'phone', v_phone,
    'address', v_address,
    'pincode', v_pin,
    'order_type', 'normal',
    'payment_mode', v_mode,
    'order_value', v_total,
    'advance_paid', v_advance,
    'courier_id', c.id,
    'shipping_cost', case when c.id is null then 0
                          when v_pin !~ '^6[7-9]' and c.shipping_cost_outside is not null then c.shipping_cost_outside
                          else c.default_shipping_cost end,
    'rto_charge', coalesce(c.default_rto_charge, 0),
    'cod_fee', case when v_mode = 'cod' then kz_cod_fee(c.cod_fee_slabs, v_total - v_advance) else 0 end,
    'status', 'new',
    'notes', 'Website order ' || coalesce(s.name, '') || coalesce(' · ' || nullif(trim(p->>'note'), ''), ''),
    'taken_by', 'website',
    'items', items
  ))) x;

  update shopify_orders
  set status = 'imported', problem = null, order_code = code,
      order_id = (select id from orders where order_code = code)
  where shopify_id = p_id;
  return code;
end $$;

-- 7) What Shopify calls. Checks the signature, saves the order and adds it to Kartzo.
create or replace function shopify_webhook(p_body text, p_hmac text, p_topic text)
returns text language plpgsql security definer set search_path = public as $$
declare
  secret text := (select value from app_settings where key = 'shopify_webhook_secret');
  p jsonb;
  v_id bigint;
  v_order uuid;
begin
  if coalesce(secret, '') = '' then return 'not_set_up'; end if;
  if coalesce(p_hmac, '') = ''
     or encode(extensions.hmac(convert_to(p_body, 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'), 'base64') <> p_hmac then
    return 'bad_signature';
  end if;

  p := p_body::jsonb;
  v_id := nullif(p->>'id', '')::bigint;
  insert into app_settings (key, value) values ('shopify_last_webhook', now()::text)
  on conflict (key) do update set value = excluded.value;
  if v_id is null then return 'ok'; end if;   -- Shopify's "send test" button

  if p_topic = 'orders/create' then
    insert into shopify_orders (shopify_id, name, payload) values (v_id, p->>'name', p)
    on conflict (shopify_id) do nothing;
    if found then
      begin
        perform shopify_import(v_id);
      exception when others then
        update shopify_orders set status = 'needs_fix', problem = sqlerrm where shopify_id = v_id;
      end;
    end if;
  elsif p_topic = 'orders/cancelled' then
    update shopify_orders set status = 'cancelled' where shopify_id = v_id returning order_id into v_order;
    if v_order is not null then
      update orders set status = 'cancelled' where id = v_order and status = 'new';
    end if;
  end if;
  return 'ok';
end $$;

-- 8) From the Website orders page: save corrections / product matches and try again.
--    Matching a product also retries every other order that was waiting for it.
create or replace function shopify_fix(p_id bigint, p_fix jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  m jsonb;
  code text;
  r record;
begin
  for m in select value from jsonb_array_elements(coalesce(p_fix->'map', '[]'::jsonb)) loop
    if jsonb_array_length(coalesce(m->'product_ids', '[]'::jsonb)) > 0 then
      insert into shopify_product_map (key, product_ids)
      values (lower(trim(m->>'key')), array(select jsonb_array_elements_text(m->'product_ids')::uuid))
      on conflict (key) do update set product_ids = excluded.product_ids;
    end if;
  end loop;

  update shopify_orders
  set fix = fix || jsonb_strip_nulls(jsonb_build_object(
        'customer_name', nullif(trim(p_fix->>'customer_name'), ''),
        'phone', nullif(trim(p_fix->>'phone'), ''),
        'pincode', nullif(trim(p_fix->>'pincode'), ''),
        'address', nullif(trim(p_fix->>'address'), ''))),
      status = 'new'
  where shopify_id = p_id and status = 'needs_fix';

  code := shopify_import(p_id);

  for r in select shopify_id from shopify_orders where status = 'needs_fix' and shopify_id <> p_id order by received_at loop
    perform shopify_import(r.shopify_id);
  end loop;
  return code;
end $$;

revoke all on function shopify_import(bigint) from public, anon;
revoke all on function shopify_fix(bigint, jsonb) from public, anon;
revoke all on function shopify_webhook(text, text, text) from public;
grant execute on function shopify_import(bigint) to authenticated;
grant execute on function shopify_fix(bigint, jsonb) to authenticated;
grant execute on function shopify_webhook(text, text, text) to anon, authenticated;
