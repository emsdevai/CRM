'use client'

// What the browser does for exports: calls the server, fetches photos and saves files.

import { getPhotoBase, getPhotoLinks, listPhotoFolder, readExportPage } from '@/lib/actions/export'
import { getPhotoTickets, restoreBatch } from '@/lib/actions/backup'
import type { BackupSource, StoredPhoto } from '@/lib/export/backup'
import { PHOTO_BUCKETS } from '@/lib/export/images'
import type { RestoreMode } from '@/lib/export/restore'
import type { RestoreTarget } from '@/lib/export/restore-run'
import type { Bytes } from '@/lib/export/zip'
import { createClient } from '@/lib/supabase/client'

/** The message to show for something that went wrong. */
export const errorText = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.')

export function saveFile(content: Blob | string, name: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Later, because some browsers start reading the file only after this returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Asks the server, and asks again when the connection dropped. Everything sent
 * through here may be sent twice. An error the server answered with is final.
 */
async function ask<T>(call: () => Promise<{ data: T; error: null } | { data: null; error: string }>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let result
    try {
      result = await call()
    } catch {
      if (attempt === 3) throw new Error('The connection to the server was lost. Check the internet and try again.')
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500))
      continue
    }
    if (result.error !== null) throw new Error(result.error)
    return result.data
  }
}

/** The bytes of a photo; null when it cannot be fetched. */
export async function fetchBytes(url: string): Promise<Bytes | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      // no-store: a copy the page already shows was cached without permission to read it.
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      if (response.ok) return new Uint8Array(await response.arrayBuffer())
      if (response.status < 500) return null
    } catch {
      // try once more
    }
  }
  return null
}

const LINKS_AT_ONCE = 100

/** Gives links to private photos, asking for a hundred at a time and only when they are needed. */
export function privatePhotoLinks(paths: string[]): (path: string) => Promise<string | null> {
  const groups = new Map<number, Promise<Map<string, string>>>()
  const place = new Map(paths.map((path, index) => [path, Math.floor(index / LINKS_AT_ONCE)]))
  return async (path) => {
    const group = place.get(path)
    if (group === undefined) return null
    let links = groups.get(group)
    if (!links) {
      const wanted = paths.slice(group * LINKS_AT_ONCE, (group + 1) * LINKS_AT_ONCE)
      links = ask(() => getPhotoLinks('order-photos', wanted)).then((found) => new Map(found.map((entry) => [entry.path, entry.url])))
      groups.set(group, links)
    }
    return (await links).get(path) ?? null
  }
}

export const readPage: BackupSource['readPage'] = (table, after) => ask(() => readExportPage(table, after))

export async function backupSource(): Promise<BackupSource> {
  const photoBase = await ask(() => getPhotoBase())
  let privateLink: (path: string) => Promise<string | null> = async () => null
  return {
    photoBase,
    readPage,
    async listPhotos() {
      const found = new Map<string, StoredPhoto>()
      for (const bucket of PHOTO_BUCKETS) {
        const folders = ['']
        for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
          const current = folder
          let offset: number | null = 0
          while (offset !== null) {
            const from: number = offset
            const page = await ask(() => listPhotoFolder(bucket, current, from))
            page.photos.forEach((photo) => found.set(`${photo.bucket}/${photo.path}`, photo))
            folders.push(...page.folders)
            offset = page.next
          }
        }
      }
      const photos = [...found.values()]
      privateLink = privatePhotoLinks(photos.filter((photo) => photo.bucket === 'order-photos').map((photo) => photo.path))
      return photos
    },
    async fetchPhoto({ bucket, path }) {
      const url = bucket === 'product-images' ? photoBase + path.split('/').map(encodeURIComponent).join('/') : await privateLink(path)
      return url ? fetchBytes(url) : null
    },
  }
}

export async function restoreTarget(confirmed: string): Promise<RestoreTarget> {
  const photoBase = await ask(() => getPhotoBase())
  const storage = createClient().storage
  return {
    photoBase,
    send: (step, table, rows, mode: RestoreMode) => ask(() => restoreBatch(step, table, JSON.stringify(rows), mode, confirmed)),
    photoTickets: (bucket, paths) => ask(() => getPhotoTickets(bucket, paths)),
    async uploadPhoto(bucket, { path, token }, bytes, mime) {
      const { error } = await storage.from(bucket).uploadToSignedUrl(path, token, new Blob([bytes], { type: mime }), { contentType: mime, cacheControl: '31536000' })
      // Someone else put it there in the meantime: that is what we wanted.
      if (error && !/exist/i.test(error.message)) throw new Error(`could not be saved (${error.message})`)
    },
  }
}
