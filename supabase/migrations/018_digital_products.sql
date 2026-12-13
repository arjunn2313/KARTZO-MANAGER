-- KARTZO UPDATE 18: Digital products (ebooks) — sales, KARTZO ad account wallet, payouts and tool costs
-- Copy EVERYTHING in this file, paste into Supabase SQL Editor (New query), click Run.
-- Safe to run more than once. Kept completely separate from the Kartzo shop tables.

-- 1) Your ebooks
create table if not exists dp_products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  price       int  not null check (price >= 0),
  -- platform fee in % of the price (Superprofile: 5% + 18% GST = 5.9%)
  fee_percent numeric(5,2) not null default 5.9 check (fee_percent >= 0 and fee_percent < 100),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- 2) Sales (one row per sale, or a count for the day)
create table if not exists dp_sales (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  product_id  uuid not null references dp_products(id) on delete restrict,
  qty         int  not null default 1 check (qty between 1 and 1000),
  unit_price  int  not null check (unit_price >= 0),
  -- platform fee for the whole row, in ₹ (can have paise)
  fee         numeric(10,2) not null default 0 check (fee >= 0),
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists dp_sales_date_idx on dp_sales (date);

-- 3) KARTZO ad account: one balance reading per morning (taken BEFORE recharging that day)
create table if not exists dp_wallet_readings (
  date        date primary key,
  balance     int  not null check (balance >= 0),
  created_at  timestamptz not null default now()
);

-- 4) Money: ad wallet recharges, payouts from Superprofile, tool costs (ElevenLabs, Canva …)
create table if not exists dp_cash (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  kind        text not null check (kind in ('recharge', 'payout', 'expense')),
  amount      int  not null check (amount > 0),
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists dp_cash_date_idx on dp_cash (date);

alter table dp_products enable row level security;
alter table dp_sales enable row level security;
alter table dp_wallet_readings enable row level security;
alter table dp_cash enable row level security;
drop policy if exists "owner full access" on dp_products;
drop policy if exists "owner full access" on dp_sales;
drop policy if exists "owner full access" on dp_wallet_readings;
drop policy if exists "owner full access" on dp_cash;
create policy "owner full access" on dp_products for all to authenticated using (true) with check (true);
create policy "owner full access" on dp_sales for all to authenticated using (true) with check (true);
create policy "owner full access" on dp_wallet_readings for all to authenticated using (true) with check (true);
create policy "owner full access" on dp_cash for all to authenticated using (true) with check (true);

-- 5) Your first ebook (change the name / price on the Digital → Products page)
insert into dp_products (name, price) values ('South Indian Fat Loss Plan', 199)
on conflict (name) do nothing;
