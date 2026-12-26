import 'server-only'

// The database side of exports, backup and restore, with the service key. Row
// security does not apply here: only call these after requireAdminUser().

import { randomBytes } from 'node:crypto'
import type { TablePage } from '@/lib/export/backup'
import { StoreError, type Login, type PeopleStore } from '@/lib/export/restore'
import { TABLES, type Row, type TableName } from '@/lib/export/tables'
import { isMissingColumnError, isMissingRelationError } from '@/lib/server/context'
import type { requireAdminUser } from '@/lib/server/setup'

export type AdminDb = Awaited<ReturnType<typeof requireAdminUser>>['db']

/** PostgREST gives at most 1,000 rows at a time. */
const PAGE_ROWS = 1000
/** A Vercel response may be 4.5 MB; the text grows a little on its way. */
const PAGE_BYTES = 3_000_000
/** Marks a sign-in made by a restore until the person's profile is complete. */
const UNFINISHED = 'restore_unfinished'

/** One page of a table, after the given key, so rows added meanwhile are not skipped or repeated. */
export async function readTablePage(db: AdminDb, table: TableName, after: string | null): Promise<TablePage> {
  const { key, columns } = TABLES[table]
  // The count says whether more follows, even if the project gives fewer rows at a time.
  let query = db.from(table).select('*', { count: 'exact' }).order(key, { ascending: true }).limit(PAGE_ROWS)
  if (after !== null) query = query.gt(key, after)
  const { data, error, count } = await query
  if (error) {
    if (isMissingRelationError(error)) return { rows: '[]', next: null, missing: true, leftOut: [] }
    throw new Error(`${TABLES[table].label} could not be read: ${error.message}`)
  }

  const rows = (data ?? []) as Row[]
  const leftOut = Object.keys(rows[0] ?? {}).filter((column) => !columns.includes(column))
  const parts: string[] = []
  let size = 0
  for (const row of rows) {
    const text = JSON.stringify(Object.fromEntries(columns.filter((column) => column in row).map((column) => [column, row[column]])))
    const bytes = Buffer.byteLength(text)
    if (parts.length > 0 && size + bytes > PAGE_BYTES) break
    parts.push(text)
    size += bytes
  }
  const more = parts.length > 0 && parts.length < (count ?? 0)
  return { rows: `[${parts.join(',')}]`, next: more ? String(rows[parts.length - 1][key]) : null, missing: false, leftOut }
}

type DbError = { message: string; code?: string; details?: string | null }

function fail(error: DbError): never {
  throw new StoreError(error.message, error.code, error.details ?? '')
}

export function restoreStore(db: AdminDb): PeopleStore {
  const keyOf = (table: TableName) => TABLES[table].key
  let logins: Promise<Map<string, string>> | null = null

  /** Every sign-in by email, read once per request. */
  const loginsByEmail = () =>
    (logins ??= (async () => {
      const found = new Map<string, string>()
      for (let page = 1; ; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw new Error(`The sign-ins could not be read: ${error.message}`)
        for (const user of data.users) if (user.email) found.set(user.email.toLowerCase(), user.id)
        if (data.users.length < 1000) return found
      }
    })())

  const loginById = async (id: string): Promise<Login | null> => {
    const { data, error } = await db.auth.admin.getUserById(id)
    if (error) {
      if (error.status === 404) return null
      throw new Error(`The sign-ins could not be read: ${error.message}`)
    }
    return data.user ? { id: data.user.id, unfinished: data.user.app_metadata?.[UNFINISHED] === true } : null
  }

  return {
    async columns(table) {
      // Asks for all known columns and drops the ones the database says it does not have.
      const columns = [...TABLES[table].columns]
      while (columns.length > 0) {
        const { error } = await db.from(table).select(columns.join(',')).limit(1)
        if (!error) return columns
        const missing = isMissingColumnError(error) ? columns.findIndex((column) => new RegExp(`[."' ]${column}["' ]`).test(error.message)) : -1
        if (missing >= 0) columns.splice(missing, 1)
        else if (isMissingRelationError(error)) return null
        else fail(error)
      }
      return null
    },
    async find(table, columns, ids) {
      const { data, error } = await db.from(table).select(columns.join(',')).in(keyOf(table), ids)
      if (error) fail(error)
      return (data ?? []) as unknown as Row[]
    },
    async all(table, columns) {
      const { data, error } = await db.from(table).select(columns.join(','))
      if (error) fail(error)
      return (data ?? []) as unknown as Row[]
    },
    async add(table, rows) {
      const { data, error } = await db.from(table).upsert(rows, { onConflict: keyOf(table), ignoreDuplicates: true }).select()
      if (error) fail(error)
      return (data ?? []) as Row[]
    },
    async put(table, rows) {
      const { data, error } = await db.from(table).upsert(rows, { onConflict: keyOf(table) }).select()
      if (error) fail(error)
      return (data ?? []) as Row[]
    },
    async update(table, id, values) {
      const { error } = await db.from(table).update(values).eq(keyOf(table), id)
      if (error) fail(error)
    },
    async findLogin(id, email) {
      const login = await loginById(id)
      if (login || !email) return login
      const other = (await loginsByEmail()).get(email)
      return other ? loginById(other) : null
    },
    async createLogin(id, email, name) {
      const { data, error } = await db.auth.admin.createUser({
        id, email, email_confirm: true,
        password: randomBytes(32).toString('base64url'),
        user_metadata: { name },
        app_metadata: { [UNFINISHED]: true },
      })
      if (error || !data.user) throw new StoreError(`no sign-in could be made (${error?.message ?? 'unknown reason'})`, undefined)
      return { id: data.user.id, unfinished: true }
    },
    async finishLogin(id) {
      const { error } = await db.auth.admin.updateUserById(id, { app_metadata: { [UNFINISHED]: null } })
      if (error) throw new Error(`A sign-in could not be completed: ${error.message}`)
    },
  }
}
