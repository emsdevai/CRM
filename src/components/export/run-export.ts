'use client'

// Builds the files behind the Export buttons and downloads them.

import { readWholeTable, type Progress } from '@/lib/export/backup'
import { toCsv, type Cell } from '@/lib/export/csv'
import { DATASETS, isPhotoCell, readableText, type DatasetKey, type PhotoRef, type Sheet, type SheetCell } from '@/lib/export/datasets'
import { sniffImage, uniqueNames } from '@/lib/export/images'
import { inPool } from '@/lib/export/pool'
import type { DateRange } from '@/lib/export/sales'
import { TABLES, type TableName, type TableRows } from '@/lib/export/tables'
import { buildTally, gstRegister, TALLY_HELP } from '@/lib/export/tally'
import { ZIP_PHOTO_LIMIT, ZipWriter } from '@/lib/export/zip'
import { formatDay12, todayIST } from '@/lib/utils/dates'
import { fetchBytes, privatePhotoLinks, readPage, saveFile } from './browser'

const PHOTOS_AT_ONCE = 6

/** What was made, in a sentence, and what needs attention, if anything. */
export interface ExportResult {
  message: string
  warning: string | null
}

type OnProgress = (progress: Progress) => void

async function loadTables(names: readonly TableName[], onProgress: OnProgress, share: number): Promise<TableRows> {
  const tables: TableRows = {}
  for (const [index, name] of names.entries()) {
    const { label } = TABLES[name]
    const show = (count?: number) => onProgress({ label: `Reading ${label.toLowerCase()}${count ? ` (${count})` : ''}`, part: (index / names.length) * share })
    show()
    const table = await readWholeTable({ readPage }, name, show)
    if (!table && index === 0) throw new Error(`${label} are not set up in this CRM yet, so there is nothing to export.`)
    tables[name] = table?.rows ?? []
  }
  return tables
}

const fileDate = (range: DateRange): string => (range.from || range.to ? `${range.from || 'start'}-to-${range.to || todayIST()}` : todayIST())

const periodText = (range: DateRange): string =>
  range.from || range.to
    ? `Period: ${range.from ? formatDay12(range.from) : 'from the start'} to ${range.to ? formatDay12(range.to) : formatDay12(todayIST())}`
    : 'Period: everything'

const count = (n: number, one: string): string => `${n.toLocaleString('en-IN')} ${n === 1 ? one : `${one}s`}`

/** In a plain CSV a photo is shown as its link; private photos have none. */
const linkCell = (cell: SheetCell): Cell => {
  if (!isPhotoCell(cell)) return cell
  const privateOnes = cell.photos.filter((photo) => photo.bucket).length
  return privateOnes > 0 ? `${count(privateOnes, 'photo')} (choose ZIP to get them)` : cell.photos.map((photo) => photo.source).join(' ')
}

export async function exportCsv(key: DatasetKey, sheetName: string, range: DateRange, onProgress: OnProgress): Promise<ExportResult> {
  const dataset = DATASETS[key]
  const tables = await loadTables(dataset.tables, onProgress, 1)
  const sheet = dataset.build(tables, range).find((entry) => entry.name === sheetName)
  if (!sheet) throw new Error('This list cannot be exported')
  saveFile(toCsv(sheet.headings, sheet.rows.map((row) => row.map(linkCell))), `${sheet.name}-${fileDate(range)}.csv`)
  return { message: `${sheet.label}: ${count(sheet.rows.length, 'row')} downloaded`, warning: null }
}

export async function exportZip(key: DatasetKey, range: DateRange, onProgress: OnProgress): Promise<ExportResult> {
  const dataset = DATASETS[key]
  const share = dataset.hasPhotos ? 0.3 : 1
  const tables = await loadTables(dataset.tables, onProgress, share)
  const sheets = dataset.build(tables, range)
  const zip = new ZipWriter()

  const wanted = new Map<string, PhotoRef>()
  for (const cell of sheets.flatMap((sheet) => sheet.rows.flat())) {
    if (isPhotoCell(cell)) for (const photo of cell.photos) if (!wanted.has(photo.source)) wanted.set(photo.source, photo)
  }
  const { files, failed } = await addPhotos(zip, [...wanted.values()], (part, label) => onProgress({ label, part: share + part * (1 - share) }))

  const named = sheets.map((sheet: Sheet) => ({
    ...sheet,
    rows: sheet.rows.map((row) => row.map((cell): Cell =>
      isPhotoCell(cell) ? cell.photos.map((photo) => files.get(photo.source) ?? 'photo not found').join('; ') : cell)),
  }))
  for (const sheet of named) zip.add(`${sheet.name}.csv`, toCsv(sheet.headings, sheet.rows))
  zip.add('details.txt', readableText(`Jangid Brothers CRM: ${dataset.label}`, [
    `Made on: ${formatDay12(todayIST())}`,
    ...(dataset.dates ? [periodText(range)] : []),
    ...named.map((sheet) => `${sheet.label}: ${sheet.rows.length} (file ${sheet.name}.csv)`),
    ...(dataset.hasPhotos ? [`Photos: ${files.size} in the folder "images"`] : []),
  ], named))
  if (failed.length > 0) zip.add('photos not downloaded.txt', failed.map((photo) => `${photo.name}: ${photo.source}`).join('\r\n'))

  saveFile(zip.finish(), `${key}-${fileDate(range)}.zip`)
  return {
    message: `${dataset.label}: ZIP downloaded${files.size > 0 ? ` with ${count(files.size, 'photo')}` : ''}`,
    warning: failed.length > 0 ? `${count(failed.length, 'photo')} could not be downloaded. They are listed in the ZIP.` : null,
  }
}

async function addPhotos(zip: ZipWriter, photos: PhotoRef[], onProgress: (part: number, label: string) => void) {
  const files = new Map<string, string>()
  const failed: PhotoRef[] = []
  const nameFor = uniqueNames()
  const privateLink = privatePhotoLinks(photos.filter((photo) => photo.bucket).map((photo) => photo.source))
  let done = 0
  await inPool(photos, PHOTOS_AT_ONCE, async (photo) => {
    const url = photo.bucket ? await privateLink(photo.source).catch(() => null) : photo.source
    const bytes = url ? await fetchBytes(url) : null
    const type = bytes && sniffImage(bytes)
    if (!bytes || !type || zip.size + bytes.length > ZIP_PHOTO_LIMIT) failed.push(photo)
    else {
      const file = `images/${nameFor(photo.name, type.ext)}`
      zip.add(file, bytes, { photo: true })
      files.set(photo.source, file)
    }
    done++
    onProgress(done / photos.length, `Photos ${done} of ${photos.length}`)
  })
  return { files, failed }
}

const SALES_TABLES = ['invoices', 'invoice_items', 'customers', 'leads'] as const

/** Ledgers, sales vouchers and the GST register for a period, in one ZIP. */
export async function exportTally(range: DateRange, onProgress: OnProgress): Promise<ExportResult> {
  const tables = await loadTables(SALES_TABLES, onProgress, 1)
  const tally = buildTally(tables, range)
  if (tally.invoices === 0) throw new Error('There are no invoices between these dates')
  const zip = new ZipWriter()
  zip.add('1-ledgers.xml', tally.ledgersXml)
  zip.add('2-sales.xml', tally.vouchersXml)
  for (const sheet of gstRegister(tables, range)) zip.add(`${sheet.name}.csv`, toCsv(sheet.headings, sheet.rows.map((row) => row.map(linkCell))))
  zip.add('how to import.txt', `${periodText(range)}\r\n${count(tally.invoices, 'invoice')}\r\n\r\n${TALLY_HELP}`)
  if (tally.checks.length > 0) zip.add('please check.txt', tally.checks.join('\r\n'))
  saveFile(zip.finish(), `tally-sales-${fileDate(range)}.zip`)
  return {
    message: `Tally file with ${count(tally.invoices, 'invoice')} downloaded`,
    warning: tally.checks.length > 0 ? `${count(tally.checks.length, 'thing')} to look at. See "please check.txt" in the ZIP.` : null,
  }
}

export async function exportGstRegister(range: DateRange, onProgress: OnProgress): Promise<ExportResult> {
  const sheet = gstRegister(await loadTables(SALES_TABLES, onProgress, 1), range)[0]
  if (sheet.rows.length === 0) throw new Error('There are no invoices between these dates')
  saveFile(toCsv(sheet.headings, sheet.rows.map((row) => row.map(linkCell))), `${sheet.name}-${fileDate(range)}.csv`)
  return { message: `GST sales register: ${count(sheet.rows.length, 'invoice')} downloaded`, warning: null }
}
