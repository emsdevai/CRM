// A backup of a filled database, put back into an empty one, on the real
// migrations with their triggers (PGlite, in memory). The rows go in and out as
// JSON the way the Supabase API does it. Nothing here connects to Supabase.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { makeBackup, openBackup, type BackupSource, type Manifest, type OpenBackup } from '../src/lib/export/backup'
import { restoreLinks, restoreManagers, restorePeople, restoreRows, sameValue, StoreError, type Login, type PeopleStore, type RestoreMode } from '../src/lib/export/restore'
import { batches, runRestore, type RestoreTarget } from '../src/lib/export/restore-run'
import { NOT_BACKED_UP, TABLES, TABLE_NAMES, type Row, type TableName } from '../src/lib/export/tables'
import { ZipWriter, type Bytes } from '../src/lib/export/zip'

const DIR = join(process.cwd(), 'supabase/migrations')

async function database(upTo = '9999'): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto, uuid_ossp } })
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT UNIQUE, raw_user_meta_data JSONB, raw_app_meta_data JSONB);
    CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT, public BOOLEAN);
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  `)
  for (const name of readdirSync(DIR).filter((file) => file.endsWith('.sql') && file < upTo).sort()) {
    try {
      await db.exec(readFileSync(join(DIR, name), 'utf8'))
    } catch (error) {
      throw new Error(`${name}: ${(error as Error).message}`)
    }
  }
  // The API writes times in UTC.
  await db.exec(`SET TIME ZONE 'UTC'`)
  return db
}

const quoted = (columns: string[]) => columns.map((column) => `"${column}"`).join(', ')

/** The same reads and writes the Supabase API makes for the app's store. */
function storeFor(db: PGlite): PeopleStore {
  const run = async (sql: string, params: unknown[] = []): Promise<Row[]> => {
    try {
      return (await db.query<{ j: Row }>(sql, params)).rows.map((row) => row.j)
    } catch (error) {
      const { message, code, detail } = error as { message: string; code?: string; detail?: string }
      throw new StoreError(message, code, detail)
    }
  }
  const write = (table: TableName, rows: Row[], conflict: string) => {
    const columns = Object.keys(rows[0])
    return run(
      `INSERT INTO public.${table} AS t (${quoted(columns)}) SELECT ${quoted(columns)} FROM json_populate_recordset(NULL::public.${table}, $1::json)
       ON CONFLICT ("${TABLES[table].key}") ${conflict} RETURNING to_json(t) AS j`, [JSON.stringify(rows)])
  }
  const login = async (where: string, value: string): Promise<Login | null> => {
    const [found] = await run(`SELECT json_build_object('id', id, 'unfinished', COALESCE((raw_app_meta_data->>'u')::boolean, false)) AS j FROM auth.users WHERE ${where} = $1`, [value])
    return (found as unknown as Login) ?? null
  }
  return {
    async columns(table) {
      const names = (await db.query<{ c: string }>(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table])).rows.map((row) => row.c)
      return names.length === 0 ? null : TABLES[table].columns.filter((column) => names.includes(column))
    },
    find: (table, columns, ids) => run(`SELECT to_json(x) AS j FROM (SELECT ${quoted(columns)} FROM public.${table} WHERE "${TABLES[table].key}"::text = ANY($1)) x`, [ids]),
    all: (table, columns) => run(`SELECT to_json(x) AS j FROM (SELECT ${quoted(columns)} FROM public.${table}) x`),
    add: (table, rows) => write(table, rows, 'DO NOTHING'),
    put: (table, rows) => write(table, rows, `DO UPDATE SET ${Object.keys(rows[0]).map((column) => `"${column}" = EXCLUDED."${column}"`).join(', ')}`),
    async update(table, id, values) {
      const columns = Object.keys(values)
      await run(
        `UPDATE public.${table} t SET ${columns.map((column) => `"${column}" = v."${column}"`).join(', ')}
         FROM json_populate_record(NULL::public.${table}, $1::json) v WHERE t."${TABLES[table].key}"::text = $2 RETURNING to_json(t) AS j`, [JSON.stringify(values), id])
    },
    findLogin: async (id, email) => (await login('id::text', id)) ?? (email ? login('email', email) : null),
    async createLogin(id, email, name) {
      await run(`INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES ($1, $2, $3, '{"u": true}') RETURNING to_json(id) AS j`, [id, email, JSON.stringify({ name })])
      return { id, unfinished: true }
    },
    async finishLogin(id) {
      await db.query(`UPDATE auth.users SET raw_app_meta_data = NULL WHERE id = $1`, [id])
    },
  }
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]) as Bytes
const OLD_BASE = 'https://old.supabase.co/storage/v1/object/public/product-images/'
const NEW_BASE = 'https://new.supabase.co/storage/v1/object/public/product-images/'

function sourceFor(db: PGlite, pageSize = 2): BackupSource {
  return {
    photoBase: OLD_BASE,
    async readPage(table, after) {
      const exists = await storeFor(db).columns(table)
      if (!exists) return { rows: '[]', next: null, missing: true, leftOut: [] }
      const { key } = TABLES[table]
      const rows = (await db.query<{ j: Row }>(
        `SELECT to_json(x) AS j FROM (SELECT ${quoted(exists)} FROM public.${table} WHERE $1::text IS NULL OR "${key}" > ($1::text)::${key === 'month' ? 'text' : table === 'store_settings' ? 'int' : 'uuid'} ORDER BY "${key}" LIMIT ${pageSize}) x`, [after])).rows.map((row) => row.j)
      return { rows: JSON.stringify(rows), next: rows.length === pageSize ? String(rows[rows.length - 1][key]) : null, missing: false, leftOut: [] }
    },
    listPhotos: async () => [
      { bucket: 'product-images', path: 'products/a.jpg' }, { bucket: 'order-photos', path: 'orders/b.jpg' }, { bucket: 'product-images', path: 'products/gone.jpg' },
    ],
    fetchPhoto: async (photo) => (photo.path.includes('gone') ? null : JPEG),
  }
}

function targetFor(db: PGlite, adminId: string, photos = new Map<string, Bytes>()): RestoreTarget {
  const store = storeFor(db)
  return {
    photoBase: NEW_BASE,
    async send(step, table, sent, mode) {
      const rows = JSON.parse(JSON.stringify(sent)) as Row[]
      if (step === 'people') return restorePeople(store, rows, mode, adminId)
      if (step === 'managers') return restoreManagers(store, rows, mode, adminId)
      return step === 'links' ? restoreLinks(store, table, rows, mode) : restoreRows(store, table, rows, mode)
    },
    photoTickets: async (bucket, paths) => paths.map((path) => ({ path, token: photos.has(`${bucket}/${path}`) ? null : 'token' })),
    uploadPhoto: async (bucket, ticket, bytes) => void photos.set(`${bucket}/${ticket.path}`, bytes),
  }
}

async function dump(db: PGlite): Promise<Record<string, Row[]>> {
  const all: Record<string, Row[]> = {}
  for (const table of TABLE_NAMES) all[table] = (await db.query<{ j: Row }>(`SELECT to_json(t) AS j FROM public.${table} t ORDER BY "${TABLES[table].key}"`)).rows.map((row) => row.j)
  return all
}

const id = (n: number) => `10000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const OLD_ADMIN = id(1)
const NEW_ADMIN = '20000000-0000-0000-0000-000000000001'
const T = `'2025-05-05T05:05:05.123456+00:00'`

async function fill(db: PGlite) {
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${id(1)}', 'admin@x.in'), ('${id(2)}', 'manager@x.in'), ('${id(3)}', 'seller@x.in'), ('${id(4)}', 'factory@x.in');
    UPDATE public.app_roles SET tabs = ARRAY['hr','orders','scan'] WHERE name = 'Manufacturing';
    INSERT INTO public.app_roles (id, name, tabs) VALUES ('${id(9)}', 'Accountant', ARRAY['invoices']);
    UPDATE public.profiles SET role = 'admin', name = 'Boss' WHERE id = '${id(1)}';
    UPDATE public.profiles SET role = 'manager', manager_id = '${id(1)}', max_discount_pct = 12.5, created_at = ${T} WHERE id = '${id(2)}';
    UPDATE public.profiles SET manager_id = '${id(2)}', annual_target = 500000 WHERE id = '${id(3)}';
    UPDATE public.profiles SET custom_role_id = (SELECT id FROM public.app_roles WHERE name = 'Manufacturing') WHERE id = '${id(4)}';
    UPDATE public.discount_rules SET max_pct = 11, updated_by = '${id(1)}' WHERE role = 'salesperson';
    UPDATE public.business_settings SET value = value || '{"gst_number": "08ABCDE1234F1Z5", "logo_url": "${OLD_BASE}products/a.jpg"}', updated_by = '${id(1)}' WHERE key = 'company';
    INSERT INTO public.business_settings (id, key, value) VALUES ('${id(8)}', 'lists', '{"materials": ["Teak", "शीशम"]}');
    UPDATE public.store_settings SET radius_meters = 33, store_latitude = 24.585445, updated_by = '${id(1)}';
    INSERT INTO public.monthly_cogs_overrides VALUES ('2025-05', 1234.56, ${T}), ('2025-06', 1, ${T});
    INSERT INTO public.leave_types (id, name) VALUES ('${id(20)}', 'Casual');
    INSERT INTO public.products (id, sku, barcode, name, type, cost, price, stock, image_url, metadata, created_by, created_at, updated_at) VALUES
      ('${id(30)}', 'S-1', '890', 'Sofa ''Royal''', 'made by admin', 99.99, 1000.01, 5, '${OLD_BASE}products/a.jpg', '{"dimensions": {"l": 1.5}}', '${id(1)}', ${T}, ${T}),
      ('${id(31)}', 'S-2', NULL, 'Bed', NULL, NULL, 0, -1, '${OLD_BASE}products/gone.jpg', NULL, NULL, ${T}, ${T}),
      ('${id(32)}', 'S-3', NULL, 'Chair', NULL, NULL, 5, 0, NULL, NULL, NULL, ${T}, ${T});
    INSERT INTO public.offers (id, title, discount_type, discount_value, created_by, updated_at) VALUES ('${id(35)}', 'Diwali', 'flat', 500, '${id(1)}', ${T});
    INSERT INTO public.customers (id, name, customer_number, salesperson_id, total_spent, created_at, updated_at) VALUES
      ('${id(40)}', 'Ravi', 'JB-1', '${id(3)}', 100.1, ${T}, ${T}), ('${id(41)}', 'Meera', NULL, NULL, 0, ${T}, ${T});
    UPDATE public.customers SET customer_number = NULL WHERE id = '${id(41)}';
    INSERT INTO public.leads (id, name, phone, stage, assigned_to, interested_categories, customer_id, created_at, updated_at) VALUES
      ('${id(50)}', 'Ravi', '1', 'Won', '${id(3)}', ARRAY['Sofa, big', 'Bed "x"'], '${id(40)}', ${T}, ${T}), ('${id(51)}', 'New', '2', 'New', NULL, '{}', NULL, ${T}, ${T});
    UPDATE public.customers SET lead_id = '${id(50)}' WHERE id = '${id(40)}';
    INSERT INTO public.lead_activities (id, lead_id, type, text, by) VALUES ('${id(55)}', '${id(50)}', 'note', E'two\\nlines', '${id(3)}');
    INSERT INTO public.quotations (id, customer_id, quote_no, quote_fy, quote_seq, created_by, approved_by, billed_to, terms, created_at, updated_at) VALUES
      ('${id(60)}', '${id(40)}', '57/25-26', '25-26', 57, '${id(3)}', '${id(1)}', '{"name": "Ravi"}', 'a', ${T}, ${T});
    INSERT INTO public.quotation_items (id, quotation_id, product_id, name, unit_price, stock_taken) VALUES ('${id(61)}', '${id(60)}', '${id(30)}', 'Sofa', 1, 2);
    INSERT INTO public.invoices (id, invoice_no, quotation_id, customer_id, salesperson_id, grand_total, invoice_date, expected_delivery_date, created_at, updated_at) VALUES
      ('${id(70)}', 'JB/1', '${id(60)}', '${id(40)}', '${id(3)}', 2360, ${T}, '2025-06-30', ${T}, ${T}), ('${id(71)}', 'JB/2', NULL, NULL, NULL, 1, ${T}, NULL, ${T}, ${T});
    UPDATE public.invoices SET expected_delivery_date = NULL WHERE id = '${id(71)}';
    INSERT INTO public.invoice_items (id, invoice_id, product_id, name, qty, unit_price, gst_pct) VALUES ('${id(72)}', '${id(70)}', '${id(30)}', 'Sofa', 2, 1000, 18);
    INSERT INTO public.leave_balances (id, employee_id, leave_type_id, year, total_days) VALUES ('${id(80)}', '${id(3)}', '${id(20)}', 2025, 10.5);
    INSERT INTO public.leave_applications (id, employee_id, leave_type_id, start_date, end_date, days_requested, reviewed_by) VALUES ('${id(81)}', '${id(3)}', '${id(20)}', '2025-05-05', '2025-05-05', 0.5, '${id(1)}');
    INSERT INTO public.attendance_records (id, employee_id, date, check_in) VALUES ('${id(82)}', '${id(1)}', '2025-05-05', ${T});
    INSERT INTO public.orders (id, order_no, order_date, customer_id, customer_name, department_id, taken_by, photos, created_at, updated_at) VALUES
      ('${id(90)}', 12, '2025-05-05', '${id(40)}', 'Ravi', (SELECT id FROM public.order_departments WHERE name = 'Polish Work'), '${id(4)}', '["orders/b.jpg"]', ${T}, ${T});
    INSERT INTO public.order_items (id, order_id, name) VALUES ('${id(91)}', '${id(90)}', 'Bed');
    INSERT INTO public.order_money (order_id, rates, total) VALUES ('${id(90)}', '{"${id(91)}": 900}', 900);
    INSERT INTO public.order_payments (id, order_id, amount, paid_on, created_by) VALUES ('${id(92)}', '${id(90)}', 100, '2025-05-05', '${id(1)}');
    INSERT INTO public.order_activities (id, order_id, type, text, by) VALUES ('${id(93)}', '${id(90)}', 'created', 'x', '${id(1)}');
    INSERT INTO public.order_notifications (id, user_id, order_id, kind, text) VALUES ('${id(94)}', '${id(4)}', '${id(90)}', 'new_order', 'x');
  `)
}

let from: PGlite
let original: Record<string, Row[]>
let zip: Blob
let manifest: Manifest
let backup: OpenBackup

before(async () => {
  from = await database()
  await fill(from)
  original = await dump(from)
  ;({ zip, manifest } = await makeBackup(sourceFor(from), { photos: true }))
  backup = await openBackup(zip)
})
after(() => from.close())

/** An empty project in which only the admin has signed up, under a new id. */
async function newProject(): Promise<PGlite> {
  const db = await database()
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW_ADMIN}', 'admin@x.in')`)
  await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${NEW_ADMIN}'`)
  return db
}

const problemsOf = (report: Awaited<ReturnType<typeof runRestore>>) => [...report.tables.flatMap((table) => table.problems), ...report.photos.problems]

test('the test data fills every table, so nothing is left untested', () => {
  for (const table of TABLE_NAMES) assert.ok(original[table].length > 0, table)
  assert.equal(manifest.tables.length, TABLE_NAMES.length)
})

test('every column of every table is in the backup list, and the other way round', async () => {
  const { rows } = await from.query<{ t: string; c: string }>(`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'`)
  const tables = new Set(rows.map((row) => row.t))
  assert.deepEqual([...tables].sort(), [...TABLE_NAMES, ...NOT_BACKED_UP].sort())
  for (const table of TABLE_NAMES) {
    assert.deepEqual(rows.filter((row) => row.t === table).map((row) => row.c).sort(), [...TABLES[table].columns].sort(), table)
  }
})

test('every link to a table that is translated is listed', async () => {
  const { rows } = await from.query<{ t: string; c: string; target: string }>(`
    SELECT c.conrelid::regclass::text AS t, a.attname AS c, c.confrelid::regclass::text AS target
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`)
  const done = new Set<string>()
  for (const { t, c, target } of rows.filter((row) => !NOT_BACKED_UP.includes(row.t))) {
    const table = t as TableName
    const to = target === 'auth.users' ? 'profiles' : target
    if (['profiles', 'app_roles', 'order_departments', 'leave_types'].includes(to)) assert.equal(TABLES[table].refs?.[c], to, `${t}.${c}`)
    // Everything else must be restored before the row that points at it.
    else if (TABLES[table].late !== c) assert.ok(TABLE_NAMES.indexOf(to as TableName) < TABLE_NAMES.indexOf(table), `${t}.${c}`)
    done.add(t)
  }
  assert.ok(done.size > 10)
})

test('into a new project: all records are equal, and a second run changes nothing', async () => {
  const db = await newProject()
  const photos = new Map<string, Bytes>()
  const target = targetFor(db, NEW_ADMIN, photos)
  const seeds = Object.fromEntries((['app_roles', 'order_departments', 'discount_rules', 'business_settings'] as const).map((table) => [table, original[table]]))

  const report = await runRestore(backup, target, { mode: 'replace', photos: true })
  assert.deepEqual(problemsOf(report), [])
  const restored = await dump(db)

  // Records a new project already has keep their own id; everything pointing at them follows.
  const ids = new Map<string, string>([[OLD_ADMIN, NEW_ADMIN]])
  for (const [table, rows] of Object.entries(seeds)) {
    const word = table === 'discount_rules' ? 'role' : table === 'business_settings' ? 'key' : 'name'
    for (const row of rows) ids.set(row.id as string, restored[table].find((other) => other[word] === row[word])!.id as string)
  }
  const expected = (value: unknown): unknown => {
    if (typeof value === 'string') return ids.get(value) ?? value.replace(`${OLD_BASE}products/a.jpg`, `${NEW_BASE}products/a.jpg`)
    if (Array.isArray(value)) return value.map(expected)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [ids.get(key) ?? key, expected(inner)]))
    return value
  }
  // updated_at cannot be kept where the row had to be written a second time.
  const rewritten: Partial<Record<TableName, (row: Row) => boolean>> = {
    profiles: () => true, discount_rules: () => true, store_settings: () => true,
    customers: (row) => row.lead_id !== null || row.customer_number === null,
    invoices: (row) => row.expected_delivery_date === null,
  }
  for (const table of TABLE_NAMES) {
    const key = TABLES[table].key
    const sort = (rows: Row[]) => [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])))
    const want = sort(original[table].map((row) => expected(row) as Row))
    const got = sort(restored[table])
    assert.equal(got.length, want.length, table)
    want.forEach((row, index) => {
      const skip = rewritten[table]?.(row) ? ['updated_at'] : []
      for (const column of Object.keys(row).filter((name) => !skip.includes(name))) {
        assert.ok(sameValue(row[column], got[index][column]), `${table}.${column}: ${JSON.stringify(row[column])} became ${JSON.stringify(got[index][column])}`)
      }
    })
  }
  assert.deepEqual([...photos.keys()].sort(), ['order-photos/orders/b.jpg', 'product-images/products/a.jpg'])

  for (const mode of ['replace', 'missing'] as RestoreMode[]) {
    const again = await runRestore(backup, target, { mode, photos: true })
    assert.deepEqual(problemsOf(again), [])
    assert.deepEqual(again.tables.filter((table) => table.added + table.changed > 0), [])
    assert.deepEqual(await dump(db), restored, mode)
  }
  await db.close()
})

test('adding only what is missing leaves everything that is here alone', async () => {
  const db = await database()
  await fill(db)
  await db.exec(`
    UPDATE public.products SET price = 5 WHERE id = '${id(30)}';
    DELETE FROM public.products WHERE id = '${id(32)}';
    UPDATE public.profiles SET role = 'manager', manager_id = NULL WHERE id = '${id(3)}';
    DELETE FROM public.leads WHERE id = '${id(50)}';
  `)
  const report = await runRestore(backup, targetFor(db, OLD_ADMIN), { mode: 'missing', photos: false })
  assert.deepEqual(problemsOf(report), [])
  assert.equal(report.keptOwnSetup, true)
  const now = await dump(db)
  const find = (table: TableName, key: string) => now[table].find((row) => row.id === key)!
  assert.equal(find('products', id(30)).price, 5)
  assert.ok(find('products', id(32)))
  assert.deepEqual([find('profiles', id(3)).role, find('profiles', id(3)).manager_id], ['manager', null])
  // The deleted lead is back, and linked with its customer on both sides.
  assert.equal(find('leads', id(50)).customer_id, id(40))
  assert.equal(find('customers', id(40)).lead_id, id(50))
  assert.equal(now.lead_activities.length, 1)
  await db.close()
})

test('putting changed records back never touches the access of the admin doing it', async () => {
  const db = await database()
  await fill(db)
  await db.exec(`
    UPDATE public.profiles SET name = 'Other' WHERE id IN ('${id(1)}', '${id(3)}');
    UPDATE public.profiles SET role = 'admin', max_discount_pct = 50, manager_id = NULL WHERE id = '${id(2)}';
    UPDATE public.products SET price = 5 WHERE id = '${id(30)}';
    INSERT INTO public.products (sku, name, price) VALUES ('EXTRA', 'Extra', 1);
  `)
  const report = await runRestore(backup, targetFor(db, id(2)), { mode: 'replace', photos: false })
  assert.deepEqual(problemsOf(report), [])
  const now = await dump(db)
  const person = (key: string) => now.profiles.find((row) => row.id === key)!
  assert.deepEqual([person(id(2)).role, person(id(2)).max_discount_pct, person(id(2)).manager_id], ['admin', 50, null])
  assert.equal(person(id(1)).name, 'Boss')
  assert.equal(now.products.find((row) => row.id === id(30))!.price, 1000.01)
  assert.ok(now.products.some((row) => row.sku === 'EXTRA'))
  await db.close()
})

test('a clash is reported and the rest carries on', async () => {
  const db = await newProject()
  await db.exec(`INSERT INTO public.products (sku, name, price) VALUES ('S-2', 'Mine', 1); INSERT INTO public.invoices (invoice_no) VALUES ('JB/1');`)
  const report = await runRestore(backup, targetFor(db, NEW_ADMIN), { mode: 'missing', photos: false })
  const byTable = Object.fromEntries(report.tables.map((table) => [table.table, table]))
  assert.deepEqual(byTable.products.problems, [{ name: 'S-2', reason: 'another record already has this SKU' }])
  assert.equal(byTable.products.added, 2)
  assert.deepEqual(byTable.invoices.problems, [{ name: 'JB/1', reason: 'another record already has this invoice number' }])
  assert.deepEqual(byTable.invoice_items.problems, [{ name: 'Sofa', reason: 'a record it belongs to is not here' }])
  assert.equal(byTable.orders.added, 1)
  assert.equal(report.keptOwnSetup, true)
  await db.close()
})

test('a restore that stops at any point is finished by the next one', async () => {
  const whole = await newProject()
  await runRestore(backup, targetFor(whole, NEW_ADMIN), { mode: 'missing', photos: false })
  const complete = await dump(whole)
  const strip = (all: Record<string, Row[]>) => Object.fromEntries(Object.entries(all).map(([table, rows]) => [table, rows.map((row) => {
    // Ids and times a new database makes up itself differ between two databases.
    if (TABLES[table as TableName].same) return { name: row.name, key: row.key, role: row.role }
    return Object.fromEntries(Object.entries(row).filter(([column]) => !['updated_at', 'custom_role_id', 'department_id'].includes(column)))
  })]))
  const sorted = (all: Record<string, Row[]>) => Object.fromEntries(Object.entries(strip(all)).map(([table, rows]) => [table, rows.map((row) => JSON.stringify(row)).sort()]))

  for (const stopAt of [2, 3, 4, 11, 13, 14, 17]) {
    const db = await newProject()
    const target = targetFor(db, NEW_ADMIN)
    let calls = 0
    const failing: RestoreTarget = {
      ...target,
      async send(...args) {
        if (++calls === stopAt) throw new Error('connection lost')
        return target.send(...args)
      },
    }
    await assert.rejects(runRestore(backup, failing, { mode: 'missing', photos: false }), /connection lost/)
    assert.deepEqual(problemsOf(await runRestore(backup, target, { mode: 'missing', photos: false })), [])
    const now = sorted(await dump(db))
    const want = sorted(complete)
    for (const table of TABLE_NAMES) if (table !== 'profiles') assert.deepEqual(now[table], want[table], `${table}, stopped at ${stopAt}`)
    const access = (all: Record<string, Row[]>) => all.profiles.map(({ id: key, role, manager_id, max_discount_pct }) => ({ key, role, manager_id, max_discount_pct }))
    assert.deepEqual(access(await dump(db)), access(complete), `profiles, stopped at ${stopAt}`)
    await db.close()
  }
  await whole.close()
})

test('works with a database whose newer migrations have not been run', async () => {
  const old = await database('0024')
  await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW_ADMIN}', 'admin@x.in'); UPDATE public.profiles SET role = 'admin'`)
  const report = await runRestore(backup, targetFor(old, NEW_ADMIN), { mode: 'missing', photos: false })
  const byTable = Object.fromEntries(report.tables.map((table) => [table.table, table]))
  assert.match(byTable.orders.problems[0].reason, /not set up/)
  assert.equal(byTable.invoices.added, 2)

  const partial = await makeBackup(sourceFor(old), { photos: false })
  assert.ok(partial.manifest.skipped.includes('orders') && partial.manifest.skipped.includes('app_roles'))
  assert.equal(partial.manifest.photos, null)
  // And such an older backup goes into an up-to-date database.
  const db = await newProject()
  assert.equal(problemsOf(await runRestore(await openBackup(partial.zip), targetFor(db, NEW_ADMIN), { mode: 'replace', photos: false })).length, 0)
  await db.close()
  await old.close()
})

test('a changed or foreign file is refused before anything is written', async () => {
  await assert.rejects(openBackup(new Blob(['hello'])), /not a complete ZIP/)
  const other = new ZipWriter()
  other.add('x.txt', 'x')
  await assert.rejects(openBackup(other.finish()), /not a backup made by this CRM/)

  const rewrite = (change: (copy: Manifest) => void, data = '{"id":"1"}\n') => {
    const copy = JSON.parse(JSON.stringify(manifest)) as Manifest
    change(copy)
    const writer = new ZipWriter()
    writer.add('manifest.json', JSON.stringify(copy))
    writer.add('data/products.ndjson', data)
    return writer.finish()
  }
  await assert.rejects(openBackup(rewrite((copy) => { copy.tables = copy.tables.filter((table) => table.name === 'products') })), /Products in this backup are damaged/)
  await assert.rejects(openBackup(rewrite((copy) => { copy.version = 2 })), /newer version/)
  const strange = await openBackup(rewrite((copy) => {
    copy.tables = [{ ...copy.tables[0], name: 'users' as TableName }]
    copy.photos = { failed: [], files: [{ bucket: 'product-images', path: '../evil.jpg', file: 'x', sha256: '' }] }
  }))
  assert.deepEqual([strange.manifest.tables, strange.manifest.photos?.files], [[], []])
})

test('photos that could not be saved are listed in the backup', async () => {
  assert.deepEqual(manifest.photos?.failed, ['product-images/products/gone.jpg'])
  assert.equal(manifest.photos?.files.length, 2)
})

test('batches stay small, whatever is in the rows', () => {
  const rows = Array.from({ length: 250 }, (_, n) => ({ id: n, text: 'क'.repeat(n % 50 === 0 ? 100_000 : 10) }))
  const list = batches(rows)
  assert.deepEqual(list.flat(), rows)
  assert.ok(list.every((batch) => batch.length <= 100 && (batch.length === 1 || Buffer.byteLength(JSON.stringify(batch)) < 410_000)))
})
