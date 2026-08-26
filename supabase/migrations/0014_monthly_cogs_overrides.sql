-- Monthly COGS overrides: let admin/manager manually set cost-of-goods per month
-- instead of relying solely on the computed value from product cost prices.

create table if not exists monthly_cogs_overrides (
  month          text        primary key,  -- format: 'YYYY-MM'
  cogs_override  numeric     not null check (cogs_override >= 0),
  updated_at     timestamptz not null default now()
);

-- Simple update trigger to keep updated_at fresh
create or replace function update_monthly_cogs_overrides_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace trigger trg_monthly_cogs_overrides_updated_at
  before update on monthly_cogs_overrides
  for each row execute function update_monthly_cogs_overrides_updated_at();

-- RLS: only manager / admin can read/write
alter table monthly_cogs_overrides enable row level security;

create policy "manager_admin_all" on monthly_cogs_overrides
  for all
  using (get_user_role() in ('admin', 'manager'))
  with check (get_user_role() in ('admin', 'manager'));
