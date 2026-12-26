'use server'

// The server's side of putting a backup back. Every call checks for an admin,
// and accepts only the tables, columns and photo folders the app knows.

import { revalidatePath } from 'next/cache'
import { isPhotoBucket, isSafePhotoPath, type PhotoBucket } from '@/lib/export/images'
import { inPool } from '@/lib/export/pool'
import {
  hasValidKey, MAX_BATCH_ROWS, restoreLinks, restoreManagers, restorePeople, restoreRows, type BatchResult, type RestoreMode,
} from '@/lib/export/restore'
import type { PhotoTicket, RestoreStep } from '@/lib/export/restore-run'
import { isTableName, type Row, type TableName } from '@/lib/export/tables'
import { restoreStore } from '@/lib/server/export-store'
import { requireAdminUser } from '@/lib/server/setup'

type Answer<T> = { data: T; error: null } | { data: null; error: string }

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')
const MAX_REQUEST = 4_000_000

function readRows(table: TableName, json: string): Row[] {
  if (typeof json !== 'string' || json.length > MAX_REQUEST) throw new Error('This part of the backup is too large')
  const rows: unknown = JSON.parse(json)
  const isRow = (row: unknown): row is Row => typeof row === 'object' && row !== null && !Array.isArray(row)
  if (!Array.isArray(rows) || rows.length > MAX_BATCH_ROWS || !rows.every((row) => isRow(row) && hasValidKey(table, row))) {
    throw new Error('This part of the backup cannot be read')
  }
  return rows
}

/**
 * Puts one small batch back. `rowsJson` is a JSON list of rows. `confirmed` is
 * the word the admin typed; changing existing records needs it.
 */
export async function restoreBatch(
  step: RestoreStep, table: TableName, rowsJson: string, mode: RestoreMode, confirmed: string,
): Promise<Answer<BatchResult>> {
  try {
    const { db, user } = await requireAdminUser()
    if (!isTableName(table)) throw new Error('This table cannot be put back')
    if (mode !== 'missing' && mode !== 'replace') throw new Error('Choose how the backup is put back')
    if (mode === 'replace' && confirmed !== 'RESTORE') throw new Error('Type RESTORE to confirm')
    const rows = readRows(table, rowsJson)
    const store = restoreStore(db)

    if (table === 'profiles') {
      if (step === 'people') return { data: await restorePeople(store, rows, mode, user.id), error: null }
      if (step === 'managers') return { data: await restoreManagers(store, rows, mode, user.id), error: null }
    } else {
      if (step === 'rows') return { data: await restoreRows(store, table, rows, mode), error: null }
      if (step === 'links' && table === 'customers') return { data: await restoreLinks(store, table, rows, mode), error: null }
    }
    throw new Error('This step does not exist')
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

/** For each photo a permission to upload it once, or null when it is already there. */
export async function getPhotoTickets(bucket: PhotoBucket, paths: string[]): Promise<Answer<PhotoTicket[]>> {
  try {
    const { db } = await requireAdminUser()
    if (!isPhotoBucket(bucket) || !Array.isArray(paths) || paths.length > 50 || !paths.every(isSafePhotoPath)) throw new Error('These photos cannot be put back')

    // A new Supabase project does not have the photo folders yet.
    const { error: missing } = await db.storage.getBucket(bucket)
    if (missing) {
      if (!/not found/i.test(missing.message)) throw new Error(`The photo folder could not be opened: ${missing.message}`)
      const { error } = await db.storage.createBucket(bucket, { public: bucket === 'product-images' })
      if (error && !/exist/i.test(error.message)) throw new Error(`The photo folder could not be made: ${error.message}`)
    }

    const folder = db.storage.from(bucket)
    const tickets: PhotoTicket[] = []
    await inPool(paths, 10, async (path) => {
      const { data: exists } = await folder.exists(path)
      if (exists) {
        tickets.push({ path, token: null })
        return
      }
      const { data, error } = await folder.createSignedUploadUrl(path)
      // A photo without a ticket is reported by the browser.
      if (data) tickets.push({ path, token: data.token })
      else if (/exist/i.test(error?.message ?? '')) tickets.push({ path, token: null })
    })
    return { data: tickets, error: null }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

/** Shows the restored records on every screen. */
export async function finishRestore(): Promise<{ error: string | null }> {
  try {
    await requireAdminUser()
    revalidatePath('/', 'layout')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}
