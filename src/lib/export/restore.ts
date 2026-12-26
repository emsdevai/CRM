// Putting records back, one small batch at a time. This is the part that runs on
// the server; it reaches the database only through `RestoreStore`, so the tests
// run the same code on the real tables with their triggers.
//
// Nothing is ever deleted. Every step can be repeated with the same result, so a
// restore that was interrupted is finished by running it again.

import { TABLES, type Row, type TableName } from './tables'

/**
 * missing: add what is not there, leave everything else alone.
 * replace: also put back records that were changed since the backup.
 */
export type RestoreMode = 'missing' | 'replace'

export const MAX_BATCH_ROWS = 100

/** Translates ids of the backup to the ids the same records have here. */
export type IdMap = Record<string, string>

export interface Problem {
  /** What the record is called: "Ravi Kumar", "INV-12". */
  name: string
  reason: string
}

export interface BatchResult {
  added: number
  changed: number
  /** Already here and left as it is. */
  kept: number
  problems: Problem[]
  ids: IdMap
}

/** An error of the database, with its code. */
export class StoreError extends Error {
  constructor(message: string, readonly code: string | undefined, readonly detail = '') {
    super(message)
  }
}

export interface RestoreStore {
  /** Which of the known columns this database has; null when the table is missing. */
  columns(table: TableName): Promise<string[] | null>
  find(table: TableName, columns: string[], ids: string[]): Promise<Row[]>
  all(table: TableName, columns: string[]): Promise<Row[]>
  /** Adds rows, skipping ids that exist. Returns the rows that were added. */
  add(table: TableName, rows: Row[]): Promise<Row[]>
  /** Adds rows, or overwrites the ones with the same id. Returns them. */
  put(table: TableName, rows: Row[]): Promise<Row[]>
  update(table: TableName, id: string, values: Row): Promise<void>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const keyOf = (table: TableName, row: Row): string => String(row[TABLES[table].key] ?? '')

export function hasValidKey(table: TableName, row: Row): boolean {
  const value = row[TABLES[table].key]
  if (TABLES[table].keyType === 'uuid') return typeof value === 'string' && UUID.test(value)
  if (TABLES[table].keyType === 'number') return typeof value === 'number' && Number.isInteger(value)
  return typeof value === 'string' && value.length > 0 && value.length < 100
}

function nameOf(row: Row): string {
  for (const column of ['invoice_no', 'quote_no', 'order_no', 'sku', 'name', 'title', 'customer_number', 'key', 'email', 'role', 'text', 'month']) {
    const value = row[column]
    if (value !== null && value !== undefined && value !== '') return String(value).slice(0, 80)
  }
  return `record ${String(row.id ?? row.order_id ?? '').slice(0, 8)}`
}

/** Same content, whatever the order of the keys inside a JSON value. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || ((a === null || a === undefined) && (b === null || b === undefined))) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const left = a as Row
  const right = b as Row
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
}

function isDifferent(table: TableName, wanted: Row, stored: Row): boolean {
  return Object.keys(wanted).some((column) => !(column === 'updated_at' && TABLES[table].stamped) && !sameValue(wanted[column], stored[column]))
}

const WORDS: Record<string, string> = {
  sku: 'SKU', invoice_no: 'invoice number', quote_seq: 'quotation number', order_no: 'order number', customer_number: 'customer number', email: 'email',
  barcode: 'barcode', key: 'name', name: 'name', role: 'role', date: 'date',
}

/** Something wrong with the row itself (codes 22… and 23…), not with the connection. */
const isRowError = (error: unknown): error is StoreError & { code: string } => error instanceof StoreError && /^2[23]/.test(error.code ?? '')

function reasonOf(error: StoreError): string {
  const source = `${error.detail} ${error.message}`
  if (error.code === '23505') {
    const column = Object.keys(WORDS).find((name) => new RegExp(`(^|[^a-z])${name}([^a-z]|$)`).test(source))
    return column ? `another record already has this ${WORDS[column]}` : 'another record like this is already here'
  }
  if (error.code === '23503') return 'a record it belongs to is not here'
  return `the database does not accept it (${error.message})`
}

/** Writes a batch; if the database refuses it, halves it until the bad rows are found. */
async function write(rows: Row[], save: (rows: Row[]) => Promise<Row[]>, problems: Problem[]): Promise<Row[]> {
  if (rows.length === 0) return []
  try {
    return await save(rows)
  } catch (error) {
    if (!isRowError(error)) throw error
    if (rows.length === 1) {
      problems.push({ name: nameOf(rows[0]), reason: reasonOf(error) })
      return []
    }
    const middle = Math.ceil(rows.length / 2)
    return [...(await write(rows.slice(0, middle), save, problems)), ...(await write(rows.slice(middle), save, problems))]
  }
}

/** The database fills some empty columns by itself; what was empty has to stay empty. */
async function emptyAgain(store: RestoreStore, table: TableName, wanted: Row[], written: Row[]): Promise<void> {
  const filled = TABLES[table].filledByDatabase
  if (!filled) return
  const byKey = new Map(wanted.map((row) => [keyOf(table, row), row]))
  for (const row of written) {
    const source = byKey.get(keyOf(table, row))
    const columns = filled.filter((column) => source && source[column] === null && row[column] !== null)
    if (columns.length > 0) await store.update(table, keyOf(table, row), Object.fromEntries(columns.map((column) => [column, null])))
  }
}

const empty = (): BatchResult => ({ added: 0, changed: 0, kept: 0, problems: [], ids: {} })

/** Rows with the columns that both the whitelist and this database have. */
function clean(table: TableName, rows: Row[], live: string[], skip?: string): Row[] {
  const columns = live.filter((column) => column !== skip && rows.some((row) => column in row))
  return rows.map((row) => Object.fromEntries(columns.map((column) => [column, row[column] ?? null])))
}

const sameWord = (a: unknown, b: unknown): boolean => typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase()

/** One batch of any table except the team members. */
export async function restoreRows(store: RestoreStore, table: TableName, rows: Row[], mode: RestoreMode): Promise<BatchResult> {
  const def = TABLES[table]
  const result = empty()
  const live = await store.columns(table)
  if (!live) {
    result.problems.push({ name: `All ${rows.length}`, reason: 'this part of the CRM is not set up in this database yet' })
    return result
  }
  const wanted = clean(table, rows, live, def.late)
  const columns = Object.keys(wanted[0] ?? {})
  if (wanted.length === 0) return result

  // Only a comparison needs the content of the records that are already here.
  const needed = mode === 'replace' ? columns : columns.filter((column) => column === def.key || def.same?.includes(column))
  const existing = def.same ? await store.all(table, needed) : await store.find(table, needed, wanted.map((row) => keyOf(table, row)))
  const byKey = new Map(existing.map((row) => [keyOf(table, row), row]))

  const fresh: Row[] = []
  const changed: Row[] = []
  for (const row of wanted) {
    const key = keyOf(table, row)
    const stored = byKey.get(key) ?? (def.same && existing.find((other) => def.same!.some((column) => sameWord(row[column], other[column]))))
    if (!stored) {
      fresh.push(row)
      continue
    }
    const storedKey = keyOf(table, stored)
    if (storedKey !== key) result.ids[key] = storedKey
    const target = { ...row, [def.key]: stored[def.key] }
    if (mode === 'replace' && isDifferent(table, target, stored)) changed.push(target)
    else result.kept++
  }

  const added = await write(fresh, (batch) => store.add(table, batch), result.problems)
  await emptyAgain(store, table, fresh, added)
  const failed = result.problems.length
  result.added = added.length
  // Neither added nor refused: someone else added it a moment ago.
  result.kept += fresh.length - added.length - failed

  const put = await write(changed, (batch) => store.put(table, batch), result.problems)
  await emptyAgain(store, table, changed, put)
  result.changed = put.length
  return result
}

/**
 * Second pass for the one column that points at a table restored later
 * (customers.lead_id). In 'missing' mode only an empty link is filled in.
 */
export async function restoreLinks(store: RestoreStore, table: TableName, rows: Row[], mode: RestoreMode): Promise<BatchResult> {
  const result = empty()
  const { late, key } = TABLES[table]
  if (!late) throw new Error(`${table} has no links to fill in`)
  if (!(await store.columns(table))?.includes(late)) return result
  const stored = new Map((await store.find(table, [key, late], rows.map((row) => keyOf(table, row)))).map((row) => [keyOf(table, row), row]))
  for (const row of rows) {
    const id = keyOf(table, row)
    const current = stored.get(id)
    const value = row[late] ?? null
    if (!current || sameValue(current[late], value) || (mode === 'missing' && current[late] !== null)) continue
    try {
      await store.update(table, id, { [late]: value })
    } catch (error) {
      if (!isRowError(error)) throw error
      result.problems.push({ name: nameOf(row), reason: reasonOf(error) })
    }
  }
  return result
}

// ── Team members ────────────────────────────────────────────────────────────

export interface Login {
  id: string
  /** Made by a restore that has not finished with this person yet. */
  unfinished: boolean
}

export interface PeopleStore extends RestoreStore {
  findLogin(id: string, email: string): Promise<Login | null>
  /** Makes a sign-in with a password nobody knows, marked as unfinished. */
  createLogin(id: string, email: string, name: string): Promise<Login>
  finishLogin(id: string): Promise<void>
}

/** What a person may do. Never changed for the admin who is doing the restore. */
const ACCESS_COLUMNS = ['role', 'custom_role_id', 'manager_id', 'max_discount_pct']

/**
 * A profile belongs to a sign-in, so that is made first when it is missing. The
 * person sets a new password themselves, or the admin gives them one. Someone
 * with the same email but another id is the same person: their id is translated.
 */
export async function restorePeople(store: PeopleStore, rows: Row[], mode: RestoreMode, adminId: string): Promise<BatchResult> {
  const result = empty()
  const live = await store.columns('profiles')
  if (!live) throw new Error('The team members table is missing in this database')
  for (const row of clean('profiles', rows, live, 'manager_id')) {
    const id = String(row.id)
    const email = typeof row.email === 'string' ? row.email.trim().toLowerCase() : ''
    try {
      let login = await store.findLogin(id, email)
      if (!login && !email) {
        result.problems.push({ name: nameOf(row), reason: 'has no email address, so no sign-in can be made' })
        continue
      }
      login ??= await store.createLogin(id, email, String(row.name ?? ''))
      if (login.id !== id) result.ids[id] = login.id

      const [stored] = await store.find('profiles', Object.keys(row), [login.id])
      if (!stored || login.unfinished) {
        await store.put('profiles', [{ ...row, id: login.id }])
        result.added++
        continue
      }
      // Their email is the one they sign in with here, so it stays.
      const target: Row = { ...row, id: login.id, email: stored.email }
      if (login.id === adminId) for (const column of ACCESS_COLUMNS) delete target[column]
      if (mode === 'replace' && isDifferent('profiles', target, stored)) {
        await store.update('profiles', login.id, target)
        result.changed++
      } else result.kept++
    } catch (error) {
      if (!(error instanceof StoreError)) throw error
      result.problems.push({ name: nameOf(row), reason: isRowError(error) ? reasonOf(error) : error.message })
    }
  }
  return result
}

/** Second pass: who reports to whom, once everybody exists. Ids are already translated. */
export async function restoreManagers(store: PeopleStore, rows: Row[], mode: RestoreMode, adminId: string): Promise<BatchResult> {
  const result = empty()
  for (const row of rows) {
    const id = String(row.id)
    const login = await store.findLogin(id, '')
    if (!login || (!login.unfinished && (mode === 'missing' || id === adminId))) continue
    const [stored] = await store.find('profiles', ['id', 'manager_id'], [id])
    const manager = row.manager_id ?? null
    try {
      if (stored && !sameValue(stored.manager_id, manager)) await store.update('profiles', id, { manager_id: manager })
    } catch (error) {
      if (!isRowError(error)) throw error
      result.problems.push({ name: nameOf(row), reason: `${reasonOf(error)} (their manager)` })
    }
    if (login.unfinished) await store.finishLogin(id)
  }
  return result
}
