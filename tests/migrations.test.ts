// Runs the real migrations on a throwaway in-memory Postgres (PGlite). Nothing
// here connects to Supabase; the few things Supabase provides are stubbed.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'

const DIR = join(process.cwd(), 'supabase/migrations')
const migration = (name: string) => readFileSync(join(DIR, name), 'utf8')

const ADMIN = '00000000-0000-0000-0000-00000000000a'
const MANAGER = '00000000-0000-0000-0000-00000000000b'
const SELLER = '00000000-0000-0000-0000-00000000000c'

let db: PGlite

/** Runs a statement the way the API does for a signed-in user; always rolled back. */
async function as(userId: string | null, role: string, sql: string) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    await tx.exec(`SET LOCAL ROLE ${role}`)
    const result = await tx.query(sql)
    await tx.rollback()
    return result
  })
}

before(async () => {
  db = new PGlite({ extensions: { pgcrypto, uuid_ossp } })
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT, raw_user_meta_data JSONB);
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT NOT NULL, public BOOLEAN DEFAULT false);
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  `)
  for (const name of readdirSync(DIR).filter((file) => file.endsWith('.sql')).sort()) {
    try {
      await db.exec(migration(name))
    } catch (error) {
      throw new Error(`${name}: ${(error as Error).message}`)
    }
  }
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'a@x'), ('${MANAGER}', 'b@x'), ('${SELLER}', 'c@x');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${ADMIN}';
    UPDATE public.profiles SET role = 'manager' WHERE id = '${MANAGER}';
    UPDATE public.profiles SET manager_id = '${MANAGER}' WHERE id = '${SELLER}';
  `)
})

after(() => db.close())

test('nobody but an admin can raise their own access', async () => {
  for (const id of [SELLER, MANAGER]) {
    for (const column of [`role = 'admin'`, 'max_discount_pct = 90', `manager_id = '${id}'`, 'annual_target = 1']) {
      await assert.rejects(
        as(id, 'authenticated', `UPDATE public.profiles SET ${column} WHERE id = '${id}'`),
        /Only an admin/,
        column,
      )
    }
  }
})

test('people can still change their own name and phone', async () => {
  const result = await as(SELLER, 'authenticated', `UPDATE public.profiles SET name = 'New', phone = '1' WHERE id = '${SELLER}' RETURNING id`)
  assert.equal(result.rows.length, 1)
})

test('an admin and the server key can still change access', async () => {
  const sql = `UPDATE public.profiles SET role = 'manager', max_discount_pct = 20 WHERE id = '${SELLER}' RETURNING role`
  assert.deepEqual((await as(ADMIN, 'authenticated', sql)).rows, [{ role: 'manager' }])
  assert.deepEqual((await as(null, 'service_role', sql)).rows, [{ role: 'manager' }])
})

test('a person without a profile cannot create one as an admin', async () => {
  const id = '00000000-0000-0000-0000-00000000000d'
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${id}', 'd@x'); DELETE FROM public.profiles WHERE id = '${id}'`)
  await assert.rejects(as(id, 'authenticated', `INSERT INTO public.profiles (id, role) VALUES ('${id}', 'admin')`), /Only an admin/)
})

test('the HR tables take what the app writes', async () => {
  const type = (await db.query<{ id: string }>(`INSERT INTO public.leave_types (name, default_days) VALUES ('Casual', 12) RETURNING id`)).rows[0].id
  const grant = (days: number) => `
    INSERT INTO public.leave_balances (employee_id, leave_type_id, year, total_days) VALUES ('${SELLER}', '${type}', 2026, ${days})
    ON CONFLICT (employee_id, leave_type_id, year) DO UPDATE SET total_days = EXCLUDED.total_days RETURNING total_days::float`
  await db.query(grant(12))
  assert.deepEqual((await db.query(grant(10.5))).rows, [{ total_days: 10.5 }])
  await db.exec(`
    INSERT INTO public.leave_applications (employee_id, leave_type_id, start_date, end_date, days_requested, half_day, status)
      VALUES ('${SELLER}', '${type}', '2026-12-24', '2026-12-24', 0.5, true, 'Pending');
    INSERT INTO public.attendance_records (employee_id, date, check_in, status) VALUES ('${SELLER}', '2026-12-24', now(), 'Late');
  `)
  await assert.rejects(
    db.exec(`INSERT INTO public.attendance_records (employee_id, date, status) VALUES ('${SELLER}', '2026-12-24', 'Present')`),
    /duplicate key/,
  )
})

test('only the server can reach the HR tables, even if an open policy was added by hand', async () => {
  for (const table of ['leave_types', 'leave_balances', 'leave_applications', 'attendance_records']) {
    await db.exec(`CREATE POLICY by_hand ON public.${table} FOR ALL USING (true)`)
    for (const [id, role] of [[SELLER, 'authenticated'], [ADMIN, 'authenticated'], [null, 'anon']] as const) {
      await assert.rejects(as(id, role, `SELECT * FROM public.${table}`), /permission denied/, `${table} ${role}`)
    }
    assert.ok((await as(null, 'service_role', `SELECT * FROM public.${table}`)).rows)
  }
})

test('the new migrations can be run twice and keep existing rows', async () => {
  const count = async () => (await db.query(`SELECT count(*)::int AS n FROM public.attendance_records`)).rows
  const rows = await count()
  await db.exec(migration('0022_protect_profile_access.sql'))
  await db.exec(migration('0023_hr_tables.sql'))
  assert.deepEqual(await count(), rows)
})

// ---------------------------------------------------------------------------
// Roles made by the admin (0025)
// ---------------------------------------------------------------------------

const GUARD = '00000000-0000-0000-0000-0000000000f1'
const COUNTER = '00000000-0000-0000-0000-0000000000f2'
const LEAD = '00000000-0000-0000-0000-0000000000e1'

test('a role opens only the ticked tabs, in the database too', async () => {
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${GUARD}', 'g@x'), ('${COUNTER}', 'k@x');
    INSERT INTO public.app_roles (name, tabs) VALUES ('Counter', ARRAY['leads']);
    UPDATE public.profiles SET custom_role_id = (SELECT id FROM public.app_roles WHERE name = 'Office Guard') WHERE id = '${GUARD}';
    UPDATE public.profiles SET custom_role_id = (SELECT id FROM public.app_roles WHERE name = 'Counter') WHERE id = '${COUNTER}';
    INSERT INTO public.leads (id, name, phone, assigned_to) VALUES ('${LEAD}', 'Ramesh', '9829012345', '${COUNTER}');
    INSERT INTO public.products (sku, name, price, stock, type) VALUES ('P-1', 'Sofa', 1000, 5, 'made by admin');
    INSERT INTO public.customers (name, phone) VALUES ('Sharma', '9829012346');
  `)
  const seen = async (id: string, table: string) => (await as(id, 'authenticated', `SELECT 1 FROM public.${table}`)).rows.length
  for (const table of ['leads', 'lead_activities', 'customers', 'quotations', 'quotation_items', 'invoices', 'invoice_items', 'products', 'offers']) {
    assert.equal(await seen(GUARD, table), 0, `guard reads ${table}`)
  }
  assert.equal(await seen(COUNTER, 'leads'), 1)
  assert.equal(await seen(COUNTER, 'products'), 0)
  for (const id of [ADMIN, MANAGER, SELLER]) {
    assert.equal(await seen(id, 'leads'), 1)
    assert.equal(await seen(id, 'products'), 1)
    assert.equal(await seen(id, 'customers'), 1)
  }
  await assert.rejects(as(GUARD, 'authenticated', `INSERT INTO public.leads (name, phone, assigned_to) VALUES ('x', '1', '${GUARD}')`), /row-level security/)
  assert.equal((await as(COUNTER, 'authenticated', `UPDATE public.leads SET city = 'Udaipur' WHERE id = '${LEAD}' RETURNING id`)).rows.length, 1)
})

test('switching a tab off for a built-in role takes effect in the database', async () => {
  await db.exec(`UPDATE public.app_roles SET tabs = ARRAY['hr'] WHERE key = 'salesperson'`)
  assert.equal((await as(SELLER, 'authenticated', 'SELECT 1 FROM public.leads')).rows.length, 0)
  await db.exec(`UPDATE public.app_roles SET tabs = ARRAY['dashboard','leads','customers','orders','quotations','invoices','deliveries','inventory','catalog','scan','hr'] WHERE key = 'salesperson'`)
})

test('nobody can give themselves a role or change what a role sees', async () => {
  const other = `(SELECT id FROM public.app_roles WHERE key = 'manager')`
  await assert.rejects(as(GUARD, 'authenticated', `UPDATE public.profiles SET custom_role_id = ${other} WHERE id = '${GUARD}'`), /Only an admin/)
  await assert.rejects(as(GUARD, 'authenticated', `UPDATE public.profiles SET custom_role_id = NULL WHERE id = '${GUARD}'`), /Only an admin/)
  await assert.rejects(as(GUARD, 'authenticated', `UPDATE public.app_roles SET tabs = ARRAY['invoices']`), /permission denied/)
  await assert.rejects(db.exec(`DELETE FROM public.app_roles WHERE name = 'Counter'`), /foreign key/, 'a role in use stays')
})

// ---------------------------------------------------------------------------
// Orders (0026)
// ---------------------------------------------------------------------------

test('orders are reached only through the server, and the factory is told from the start', async () => {
  for (const table of ['orders', 'order_items', 'order_money', 'order_payments', 'order_activities', 'order_notifications', 'order_departments']) {
    for (const id of [ADMIN, SELLER]) {
      await assert.rejects(as(id, 'authenticated', `SELECT * FROM public.${table}`), /permission denied/, table)
    }
  }
  const { rows } = await db.query<{ ok: boolean }>(`
    SELECT value->'alerts'->'notifyRoles' = jsonb_build_array((SELECT id FROM public.app_roles WHERE name = 'Manufacturing')) AS ok
    FROM public.business_settings WHERE key = 'orders'`)
  assert.deepEqual(rows, [{ ok: true }])
  assert.deepEqual((await db.query(`SELECT public FROM storage.buckets WHERE id = 'order-photos'`)).rows, [{ public: false }])
})

test('only the server reaches the devices that get notifications, and they go with the person (0028)', async () => {
  await db.exec(migration('0028_push_subscriptions.sql'))
  const add = `INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('${ADMIN}', 'https://x', 'k', 'a')`
  for (const [id, role] of [[ADMIN, 'authenticated'], [null, 'anon']] as const) {
    await assert.rejects(as(id, role, `SELECT * FROM public.push_subscriptions`), /permission denied/)
    await assert.rejects(as(id, role, add), /permission denied/)
  }
  await db.exec(add)
  await assert.rejects(db.exec(add), /duplicate key/, 'one row per device')
  await db.exec('DELETE FROM public.push_subscriptions')
  const person = '00000000-0000-0000-0000-0000000000e8'
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'e8@x');
    INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('${person}', 'https://y', 'k', 'a');
    DELETE FROM public.profiles WHERE id = '${person}'`)
  assert.equal((await db.query(`SELECT 1 FROM public.push_subscriptions`)).rows.length, 0)
})

test('two orders cannot have the same number', async () => {
  const add = `INSERT INTO public.orders (order_no, order_date, customer_id, customer_name) SELECT 980, '2026-12-26', id, name FROM public.customers LIMIT 1`
  await db.exec(add)
  await assert.rejects(db.exec(add), /duplicate key/)
})

test('0024 to 0026 can be run twice without undoing what the admin changed', async () => {
  await db.exec(`
    DELETE FROM public.order_departments WHERE name = 'Polish Work';
    UPDATE public.app_roles SET tabs = ARRAY['hr','scan'] WHERE name = 'Office Boy';
    UPDATE public.business_settings SET value = '{"startNumber": 981}' WHERE key = 'orders';
  `)
  const state = async () => (await db.query(`
    SELECT (SELECT json_agg(r ORDER BY name) FROM (SELECT name, tabs FROM public.app_roles) r) AS roles,
           (SELECT count(*)::int FROM public.order_departments) AS departments,
           (SELECT value FROM public.business_settings WHERE key = 'orders') AS settings`)).rows
  const before = await state()
  for (const name of ['0024_quotation_date_and_product_types.sql', '0025_roles_and_tabs.sql', '0026_orders.sql']) await db.exec(migration(name))
  assert.deepEqual(await state(), before)
})

// ---------------------------------------------------------------------------
// Quotations no longer hold stock (0027)
// ---------------------------------------------------------------------------

test('stock held by quotations goes back once, and only once', async () => {
  await db.exec(`
    INSERT INTO public.products (id, sku, name, price, stock) VALUES ('${COUNTER}', 'H-1', 'Bed', 1000, 3);
    INSERT INTO public.quotations (id, created_by) VALUES ('${COUNTER}', '${SELLER}');
    INSERT INTO public.quotation_items (quotation_id, product_id, name, qty, unit_price, stock_taken) VALUES
      ('${COUNTER}', '${COUNTER}', 'Bed', 2, 1000, 2), ('${COUNTER}', '${COUNTER}', 'Bed', 4, 1000, 1),
      ('${COUNTER}', '${COUNTER}', 'Bed', 1, 1000, NULL), ('${COUNTER}', NULL, 'Custom', 1, 1000, 0);
  `)
  const stock = async () => (await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE sku = 'H-1'`)).rows[0].stock
  await db.exec(migration('0027_release_quotation_stock.sql'))
  assert.equal(await stock(), 6)
  await db.exec(migration('0027_release_quotation_stock.sql'))
  assert.equal(await stock(), 6)
})
