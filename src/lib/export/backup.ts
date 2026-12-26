// The backup file: a ZIP with one file per table (one record per line), the
// photos if wanted, and a manifest that says what should be in it. Both making
// and opening it run in the browser; `BackupSource` is the server behind it.

import { isPhotoBucket, isSafePhotoPath, sniffImage, type PhotoBucket } from './images'
import { inPool } from './pool'
import { isTableName, NOT_BACKED_UP, TABLES, TABLE_NAMES, type Row, type TableName } from './tables'
import { openZip, ZIP_PHOTO_LIMIT, ZipWriter, type Bytes } from './zip'

const FORMAT = 'jangid-crm-backup'
const VERSION = 1
const PHOTOS_AT_ONCE = 6

export interface TablePage {
  /** JSON list of rows. Text, so its size is known before it is sent. */
  rows: string
  /** Where the next page starts; null when this was the last one. */
  next: string | null
  /** The table is not in the database: its migration has not been run. */
  missing: boolean
  /** Columns the database has but this list does not know; they are not saved. */
  leftOut: string[]
}

export interface StoredPhoto {
  bucket: PhotoBucket
  path: string
}

export interface BackupSource {
  /** Address the public photo links start with. */
  photoBase: string
  readPage(table: TableName, after: string | null): Promise<TablePage>
  listPhotos(): Promise<StoredPhoto[]>
  /** The file's bytes, or null when it cannot be fetched. */
  fetchPhoto(photo: StoredPhoto): Promise<Bytes | null>
}

interface ManifestTable {
  name: TableName
  file: string
  rows: number
  sha256: string
}

interface ManifestPhoto extends StoredPhoto {
  file: string
  sha256: string
}

export interface Manifest {
  format: typeof FORMAT
  version: number
  createdAt: string
  photoBase: string
  tables: ManifestTable[]
  /** Tables this database does not have. */
  skipped: string[]
  notes: string[]
  photos: { files: ManifestPhoto[]; failed: string[] } | null
}

export interface Progress {
  label: string
  /** 0 to 1, or null when it cannot be known. */
  part: number | null
}

export async function sha256(bytes: Bytes): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** All rows of a table, page by page; null when the table does not exist. */
export async function readWholeTable(
  source: Pick<BackupSource, 'readPage'>,
  table: TableName,
  onRows?: (count: number) => void,
): Promise<{ rows: Row[]; leftOut: string[] } | null> {
  const rows: Row[] = []
  const leftOut = new Set<string>()
  let after: string | null = null
  do {
    const page: TablePage = await source.readPage(table, after)
    if (page.missing) return null
    for (const row of JSON.parse(page.rows) as Row[]) rows.push(row)
    page.leftOut.forEach((column) => leftOut.add(column))
    onRows?.(rows.length)
    // A cursor that does not move would loop for ever.
    if (page.next !== null && page.next === after) throw new Error(`${TABLES[table].label} could not be read. Please try again.`)
    after = page.next
  } while (after !== null)
  return { rows, leftOut: [...leftOut] }
}

export async function makeBackup(
  source: BackupSource,
  options: { photos: boolean; now?: Date; onProgress?: (progress: Progress) => void },
): Promise<{ zip: Blob; manifest: Manifest }> {
  const progress = options.onProgress ?? (() => {})
  const zip = new ZipWriter()
  const manifest: Manifest = {
    format: FORMAT, version: VERSION, createdAt: (options.now ?? new Date()).toISOString(), photoBase: source.photoBase,
    tables: [], skipped: [], photos: null,
    notes: [`Not in this backup: passwords, and ${NOT_BACKED_UP.join(' and ')} (a daily counter, and the devices that get notifications).`],
  }

  // Last table first: see tables.ts.
  const names = [...TABLE_NAMES].reverse()
  const share = options.photos ? 0.4 : 1
  for (const [index, name] of names.entries()) {
    const { label } = TABLES[name]
    const show = (count?: number) => progress({ label: `${label}${count ? ` (${count})` : ''}`, part: (index / names.length) * share })
    show()
    const table = await readWholeTable(source, name, show)
    if (!table) {
      manifest.skipped.push(name)
      continue
    }
    const bytes: Bytes = new TextEncoder().encode(table.rows.map((row) => `${JSON.stringify(row)}\n`).join(''))
    const file = `data/${name}.ndjson`
    zip.add(file, bytes)
    manifest.tables.unshift({ name, file, rows: table.rows.length, sha256: await sha256(bytes) })
    if (table.leftOut.length > 0) manifest.notes.push(`${label}: these columns are not known to the app and were not saved: ${table.leftOut.join(', ')}.`)
  }

  if (options.photos) {
    progress({ label: 'Looking for photos', part: share })
    const photos = await source.listPhotos()
    const saved: ManifestPhoto[] = []
    const failed: string[] = []
    let done = 0
    let full = false
    await inPool(photos, PHOTOS_AT_ONCE, async (photo) => {
      const file = `photos/${photo.bucket}/${photo.path}`
      const bytes = full || !isSafePhotoPath(photo.path) ? null : await source.fetchPhoto(photo).catch(() => null)
      if (bytes && zip.size + bytes.length > ZIP_PHOTO_LIMIT) full = true
      if (!bytes || full || !sniffImage(bytes)) {
        failed.push(`${photo.bucket}/${photo.path}`)
      } else {
        const hash = await sha256(bytes)
        zip.add(file, bytes, { photo: true })
        saved.push({ ...photo, file, sha256: hash })
      }
      done++
      progress({ label: `Photos ${done} of ${photos.length}`, part: share + (done / photos.length) * (1 - share) })
    })
    manifest.photos = { files: saved, failed }
    if (full) manifest.notes.push('The photos are too large for one ZIP file, so some were left out. They are listed in "photos not saved.txt".')
    if (failed.length > 0) zip.add('photos not saved.txt', failed.join('\r\n'))
  }

  zip.add('manifest.json', JSON.stringify(manifest, null, 2))
  zip.add('READ ME.txt', readMe(manifest))
  return { zip: zip.finish(), manifest }
}

function readMe(manifest: Manifest): string {
  return [
    'Backup of the Jangid Brothers CRM',
    '',
    'Keep this file in a safe place: it holds names, phone numbers and amounts of all customers.',
    'To put it back, open the CRM as admin: Admin > Data & Reports > Put a backup back. Do not change anything inside this ZIP.',
    '',
    `Made on: ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(manifest.createdAt))} (India time)`,
    ...manifest.tables.map((table) => `${TABLES[table.name].label}: ${table.rows}`),
    manifest.photos ? `Photos: ${manifest.photos.files.length}` : 'Photos: not included',
    '',
    ...(manifest.skipped.length > 0 ? [`Not set up in this CRM yet: ${manifest.skipped.join(', ')}.`] : []),
    ...manifest.notes,
  ].join('\r\n')
}

// ── Opening a backup ────────────────────────────────────────────────────────

export interface OpenBackup {
  manifest: Manifest
  /** Rows of a table; an empty list when the backup does not have it. */
  rows(table: TableName): Promise<Row[]>
  photo(photo: ManifestPhoto): Promise<Bytes>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [])

function readManifest(bytes: Bytes): Manifest {
  const broken = new Error('The list of contents in this backup cannot be read. Choose another copy of the backup.')
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw broken
  }
  if (!isObject(value) || value.format !== FORMAT) throw new Error('This ZIP is not a backup made by this CRM.')
  if (typeof value.version !== 'number' || value.version > VERSION) throw new Error('This backup was made by a newer version of the CRM. Update the CRM first.')
  if (!Array.isArray(value.tables) || typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) throw broken

  const notes = texts(value.notes)
  const tables: ManifestTable[] = []
  for (const entry of value.tables) {
    if (!isObject(entry) || typeof entry.rows !== 'number' || typeof entry.sha256 !== 'string') throw broken
    if (isTableName(entry.name)) tables.push({ name: entry.name, file: `data/${entry.name}.ndjson`, rows: entry.rows, sha256: entry.sha256 })
    else notes.push(`"${String(entry.name)}" is not known to this CRM and will not be put back.`)
  }
  const photos = isObject(value.photos) ? value.photos : null
  const files = (Array.isArray(photos?.files) ? photos.files : []).flatMap((entry: unknown): ManifestPhoto[] =>
    isObject(entry) && isPhotoBucket(entry.bucket) && isSafePhotoPath(entry.path) && typeof entry.sha256 === 'string'
      ? [{ bucket: entry.bucket, path: entry.path, file: `photos/${entry.bucket}/${entry.path}`, sha256: entry.sha256 }]
      : [],
  )
  return {
    format: FORMAT, version: value.version, createdAt: value.createdAt, photoBase: typeof value.photoBase === 'string' ? value.photoBase : '',
    tables, skipped: texts(value.skipped), notes, photos: photos ? { files, failed: texts(photos.failed) } : null,
  }
}

/** Opens a backup and checks every table in it. Photos are checked when they are used. */
export async function openBackup(file: Blob, onProgress?: (progress: Progress) => void): Promise<OpenBackup> {
  const zip = await openZip(file)
  const manifestBytes = await zip.read('manifest.json')
  if (!manifestBytes) throw new Error('This ZIP is not a backup made by this CRM.')
  const manifest = readManifest(manifestBytes)

  const load = async (table: ManifestTable): Promise<Row[]> => {
    const damaged = new Error(`${TABLES[table.name].label} in this backup are damaged or were changed. Nothing was put back. Choose another copy of the backup.`)
    const bytes = await zip.read(table.file)
    if (!bytes || (await sha256(bytes)) !== table.sha256) throw damaged
    const rows = new TextDecoder().decode(bytes).split('\n').filter(Boolean).map((line): unknown => JSON.parse(line))
    if (rows.length !== table.rows || !rows.every(isObject)) throw damaged
    return rows
  }
  for (const [index, table] of manifest.tables.entries()) {
    onProgress?.({ label: `Checking ${TABLES[table.name].label}`, part: index / manifest.tables.length })
    await load(table)
  }

  return {
    manifest,
    async rows(name) {
      const table = manifest.tables.find((entry) => entry.name === name)
      return table ? load(table) : []
    },
    async photo(photo) {
      const bytes = await zip.read(photo.file)
      if (!bytes || (await sha256(bytes)) !== photo.sha256) throw new Error('damaged in the backup')
      return bytes
    },
  }
}
