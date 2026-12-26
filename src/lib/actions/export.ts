'use server'

// Hands the admin's browser the data for exports and backups, a page at a time.
// The browser builds the files, so nothing is limited by the server's response size.

import type { StoredPhoto, TablePage } from '@/lib/export/backup'
import { isPhotoBucket, isSafePhotoPath, publicPhotoBase, type PhotoBucket } from '@/lib/export/images'
import { isTableName, type TableName } from '@/lib/export/tables'
import { readTablePage, type AdminDb } from '@/lib/server/export-store'
import { requireAdminUser } from '@/lib/server/setup'

type Answer<T> = { data: T; error: null } | { data: null; error: string }

async function answer<T>(work: (db: AdminDb) => Promise<T>): Promise<Answer<T>> {
  try {
    const { db } = await requireAdminUser()
    return { data: await work(db), error: null }
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : 'Something went wrong. Please try again.' }
  }
}

export async function readExportPage(table: TableName, after: string | null): Promise<Answer<TablePage>> {
  return answer(async (db) => {
    if (!isTableName(table) || (after !== null && (typeof after !== 'string' || after.length > 100))) throw new Error('This cannot be exported')
    return readTablePage(db, table, after)
  })
}

/** Address the links of public photos start with in this Supabase project. */
export async function getPhotoBase(): Promise<Answer<string>> {
  return answer(async () => publicPhotoBase(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''))
}

const FOLDER_PAGE = 1000

/** One page of a photo folder. The browser goes through the sub-folders. */
export async function listPhotoFolder(
  bucket: PhotoBucket, folder: string, offset: number,
): Promise<Answer<{ photos: StoredPhoto[]; folders: string[]; next: number | null }>> {
  return answer(async (db) => {
    if (!isPhotoBucket(bucket) || (folder !== '' && !isSafePhotoPath(folder)) || !Number.isInteger(offset) || offset < 0) throw new Error('This folder cannot be read')
    const { data, error } = await db.storage.from(bucket).list(folder, { limit: FOLDER_PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) {
      // The folder for order photos is only there once database file 0026 has been run.
      if (/not found/i.test(error.message)) return { photos: [], folders: [], next: null }
      throw new Error(`The photos could not be listed: ${error.message}`)
    }
    const path = (name: string) => (folder ? `${folder}/${name}` : name)
    // Only files have an id; Supabase keeps an invisible file in empty folders.
    const files = data.filter((entry) => entry.id && !entry.name.startsWith('.'))
    return {
      photos: files.map((entry) => ({ bucket, path: path(entry.name) })),
      folders: data.filter((entry) => !entry.id).map((entry) => path(entry.name)),
      next: data.length === FOLDER_PAGE ? offset + FOLDER_PAGE : null,
    }
  })
}

const MAX_LINKS = 100

/** Links to private photos, good for an hour. */
export async function getPhotoLinks(bucket: PhotoBucket, paths: string[]): Promise<Answer<{ path: string; url: string }[]>> {
  return answer(async (db) => {
    if (!isPhotoBucket(bucket) || !Array.isArray(paths) || paths.length > MAX_LINKS || !paths.every(isSafePhotoPath)) throw new Error('These photos cannot be read')
    if (paths.length === 0) return []
    const { data, error } = await db.storage.from(bucket).createSignedUrls(paths, 60 * 60)
    if (error) throw new Error(`The photos could not be opened: ${error.message}`)
    return data.flatMap((entry) => (entry.signedUrl && entry.path ? [{ path: entry.path, url: entry.signedUrl }] : []))
  })
}
