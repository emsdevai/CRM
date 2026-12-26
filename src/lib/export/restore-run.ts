// The browser's side of a restore: goes through the backup table by table, sends
// small batches to the server and adds up what happened.

import type { OpenBackup, Progress } from './backup'
import { movePhotoLinks, sniffImage, type PhotoBucket } from './images'
import { inPool } from './pool'
import { hasValidKey, MAX_BATCH_ROWS, type BatchResult, type IdMap, type Problem, type RestoreMode } from './restore'
import { TABLES, TABLE_NAMES, type Row, type TableName } from './tables'
import type { Bytes } from './zip'

/** Well below the 1 MB a request may be, whatever the rows hold. */
const MAX_BATCH_BYTES = 400_000
/** Making a sign-in takes the server a moment, so people go in small groups. */
const PEOPLE_AT_ONCE = 10
const PHOTOS_PER_REQUEST = 50
const PHOTOS_AT_ONCE = 4

export type RestoreStep = 'people' | 'managers' | 'rows' | 'links'

export interface PhotoTicket {
  path: string
  /** Null when the photo is already there. */
  token: string | null
}

export interface RestoreTarget {
  /** Address the public photo links start with here. */
  photoBase: string
  send(step: RestoreStep, table: TableName, rows: Row[], mode: RestoreMode): Promise<BatchResult>
  photoTickets(bucket: PhotoBucket, paths: string[]): Promise<PhotoTicket[]>
  uploadPhoto(bucket: PhotoBucket, ticket: PhotoTicket & { token: string }, bytes: Bytes, mime: string): Promise<void>
}

export interface TableReport {
  table: TableName
  label: string
  added: number
  changed: number
  kept: number
  problems: Problem[]
}

export interface RestoreReport {
  tables: TableReport[]
  photos: { added: number; kept: number; problems: Problem[] }
  /** Roles, settings and lists of this system were kept instead of the backup's: it is probably a new one. */
  keptOwnSetup: boolean
}

/** Splits rows so that no request gets too large. */
export function batches(rows: Row[], maxRows = MAX_BATCH_ROWS, maxBytes = MAX_BATCH_BYTES): Row[][] {
  const result: Row[][] = []
  let batch: Row[] = []
  let size = 0
  const encoder = new TextEncoder()
  for (const row of rows) {
    const bytes = encoder.encode(JSON.stringify(row)).length
    if (batch.length > 0 && (batch.length >= maxRows || size + bytes > maxBytes)) {
      result.push(batch)
      batch = []
      size = 0
    }
    batch.push(row)
    size += bytes
  }
  if (batch.length > 0) result.push(batch)
  return result
}

/** Replaces the ids that are different here, also inside a settings value. */
export function translateIds(table: TableName, row: Row, ids: Partial<Record<TableName, IdMap>>): Row {
  const refs = TABLES[table].refs
  if (!refs) return row
  const out = { ...row }
  for (const [column, target] of Object.entries(refs)) {
    const map = ids[target]
    if (!map) continue
    const walk = (value: unknown): unknown => {
      if (typeof value === 'string') return Object.hasOwn(map, value) ? map[value] : value
      if (Array.isArray(value)) return value.map(walk)
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)]))
      return value
    }
    if (column in out) out[column] = walk(out[column])
  }
  return out
}

export async function runRestore(
  backup: OpenBackup,
  target: RestoreTarget,
  options: { mode: RestoreMode; photos: boolean; onProgress?: (progress: Progress) => void },
): Promise<RestoreReport> {
  const { mode } = options
  const photoFiles = options.photos ? (backup.manifest.photos?.files ?? []) : []
  const ids: Partial<Record<TableName, IdMap>> = {}
  const reports = new Map<TableName, TableReport>()
  const report = (table: TableName): TableReport => {
    const found = reports.get(table) ?? { table, label: TABLES[table].label, added: 0, changed: 0, kept: 0, problems: [] }
    reports.set(table, found)
    return found
  }
  const note = (table: TableName, result: BatchResult) => {
    const entry = report(table)
    entry.added += result.added
    entry.changed += result.changed
    entry.kept += result.kept
    entry.problems.push(...result.problems)
    ids[table] = { ...ids[table], ...result.ids }
  }

  const present = TABLE_NAMES.filter((name) => backup.manifest.tables.some((table) => table.name === name && table.rows > 0))
  const total = present.reduce((sum, name) => sum + backup.manifest.tables.find((table) => table.name === name)!.rows, 0) + photoFiles.length
  let done = 0
  const step = (label: string, count: number) => {
    done += count
    options.onProgress?.({ label, part: total > 0 ? Math.min(done / total, 1) : null })
  }
  // Photos first: a record never shows a photo that is not there yet.
  const photos = await restorePhotos(backup, target, photoFiles, (count) => step('Photos', count))
  // A photo that could not be put back keeps its old link.
  const lost = new Set(photos.problems.map((problem) => problem.name))
  const moved = new Set(photoFiles.filter((photo) => photo.bucket === 'product-images' && !lost.has(photo.path)).map((photo) => photo.path))

  const load = async (table: TableName): Promise<Row[]> =>
    (await backup.rows(table)).map((row) => movePhotoLinks(row, backup.manifest.photoBase, target.photoBase, moved))

  let customers: Row[] = []
  for (const table of present) {
    const { label } = TABLES[table]
    step(label, 0)
    const all = await load(table)
    const rows = all.filter((row) => hasValidKey(table, row))
    if (rows.length < all.length) report(table).problems.push({ name: `${all.length - rows.length} records`, reason: 'have no usable id' })

    if (table === 'profiles') {
      for (const batch of batches(rows.map((row) => ({ ...translateIds(table, row, ids), id: row.id })), PEOPLE_AT_ONCE)) {
        note(table, await target.send('people', table, batch, mode))
        step(label, batch.length)
      }
      for (const batch of batches(rows.map((row) => translateIds(table, row, ids)), PEOPLE_AT_ONCE)) {
        note(table, await target.send('managers', table, batch, mode))
      }
      continue
    }
    for (const batch of batches(rows.map((row) => translateIds(table, row, ids)))) {
      note(table, await target.send('rows', table, batch, mode))
      step(label, batch.length)
    }

    // Customers point at leads, which are added right after them.
    if (table === 'customers') customers = rows
    if (table === 'leads' || (table === 'customers' && !present.includes('leads'))) {
      const links = mode === 'missing' ? customers.filter((row) => row.lead_id) : customers
      for (const batch of batches(links.map(({ id, lead_id, name }) => ({ id, lead_id, name })))) {
        note('customers', await target.send('links', 'customers', batch, mode))
      }
    }
  }

  return {
    tables: [...reports.values()], photos,
    keptOwnSetup: mode === 'missing' && present.some((table) => TABLES[table].same && Object.keys(ids[table] ?? {}).length > 0),
  }
}

async function restorePhotos(
  backup: OpenBackup,
  target: RestoreTarget,
  files: NonNullable<OpenBackup['manifest']['photos']>['files'],
  step: (count: number) => void,
): Promise<RestoreReport['photos']> {
  const result: RestoreReport['photos'] = { added: 0, kept: 0, problems: [] }
  for (const bucket of ['product-images', 'order-photos'] as const) {
    const inBucket = files.filter((photo) => photo.bucket === bucket)
    for (let from = 0; from < inBucket.length; from += PHOTOS_PER_REQUEST) {
      const group = inBucket.slice(from, from + PHOTOS_PER_REQUEST)
      let tickets: PhotoTicket[]
      try {
        tickets = await target.photoTickets(bucket, group.map((photo) => photo.path))
      } catch (error) {
        // Photos must not stop the records from being put back.
        result.problems.push(...group.map((photo) => ({ name: photo.path, reason: error instanceof Error ? error.message : 'could not be saved' })))
        step(group.length)
        continue
      }
      const byPath = new Map(tickets.map((ticket) => [ticket.path, ticket]))
      await inPool(group, PHOTOS_AT_ONCE, async (photo) => {
        const ticket = byPath.get(photo.path)
        try {
          if (!ticket) throw new Error('could not be saved')
          if (ticket.token === null) result.kept++
          else {
            const bytes = await backup.photo(photo)
            const type = sniffImage(bytes)
            if (!type) throw new Error('is not a photo')
            await target.uploadPhoto(bucket, { path: ticket.path, token: ticket.token }, bytes, type.mime)
            result.added++
          }
        } catch (error) {
          result.problems.push({ name: photo.path, reason: error instanceof Error ? error.message : 'could not be saved' })
        }
        step(1)
      })
    }
  }
  return result
}
