// Writing and reading ZIP files without holding the whole file in memory: photos
// can add up to more than a phone or laptop has free. The parts are kept in a
// Blob, which the browser may move to disk, and a file is read only when needed.

import { deflateSync, inflateSync } from 'fflate'

const MAX_ZIP = 0xffff_ffff
/** Stop adding photos here: a plain ZIP cannot be larger than 4 GB. */
export const ZIP_PHOTO_LIMIT = 3_500_000_000
/** One file inside a ZIP we read; anything larger is not one of ours. */
const MAX_ENTRY = 400_000_000
const FOLD_AT = 32_000_000

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

export type Bytes = Uint8Array<ArrayBuffer>

export class ZipWriter {
  private blob = new Blob([])
  private waiting: Bytes[] = []
  private waitingSize = 0
  private directory: Bytes[] = []
  private names = new Set<string>()
  private stamp = dosTime(new Date())
  size = 0

  private push(bytes: Bytes) {
    this.waiting.push(bytes)
    this.waitingSize += bytes.length
    this.size += bytes.length
    if (this.waitingSize > FOLD_AT) this.fold()
  }

  private fold() {
    this.blob = new Blob([this.blob, ...this.waiting])
    this.waiting = []
    this.waitingSize = 0
  }

  /** Photos are already compressed, so they are stored as they are. */
  add(name: string, content: string | Bytes, options: { photo?: boolean } = {}) {
    if (this.names.has(name)) throw new Error(`${name} is in the ZIP twice`)
    this.names.add(name)
    const data: Bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    const stored: Bytes = options.photo ? data : (deflateSync(data) as Bytes)
    if (this.size + stored.length > MAX_ZIP - 50_000_000 || this.names.size > 65_000) throw new Error('This is too much for one ZIP file')

    const file = new TextEncoder().encode(name)
    const offset = this.size
    const fields = new Uint8Array(26)
    const view = new DataView(fields.buffer)
    view.setUint16(0, 20, true) // version needed
    view.setUint16(2, 0x0800, true) // names are UTF-8
    view.setUint16(4, options.photo ? 0 : 8, true)
    view.setUint16(6, this.stamp.time, true)
    view.setUint16(8, this.stamp.date, true)
    view.setUint32(10, crc32(data), true)
    view.setUint32(14, stored.length, true)
    view.setUint32(18, data.length, true)
    view.setUint16(22, file.length, true)

    this.push(new Uint8Array([0x50, 0x4b, 3, 4, ...fields, ...file]))
    this.push(stored)

    const tail = new Uint8Array(14)
    new DataView(tail.buffer).setUint32(10, offset, true)
    this.directory.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, ...fields, ...tail, ...file]))
  }

  finish(): Blob {
    const start = this.size
    for (const entry of this.directory) this.push(entry)
    const end = new Uint8Array(22)
    const view = new DataView(end.buffer)
    view.setUint32(0, 0x06054b50, true)
    view.setUint16(8, this.directory.length, true)
    view.setUint16(10, this.directory.length, true)
    view.setUint32(12, this.size - start, true)
    view.setUint32(16, start, true)
    this.push(end)
    this.fold()
    return new Blob([this.blob], { type: 'application/zip' })
  }
}

const NOT_A_ZIP = 'This file is not a complete ZIP file. Choose the backup ZIP exactly as it was downloaded.'

export interface ZipReader {
  names: string[]
  /** Null when the ZIP has no such file. Throws when the file inside is damaged. */
  read(name: string): Promise<Bytes | null>
}

export async function openZip(blob: Blob): Promise<ZipReader> {
  const bytesOf = async (from: number, to: number): Promise<Bytes> => new Uint8Array(await blob.slice(from, to).arrayBuffer())
  const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  // The list of files is at the end, followed by at most 64 KB of comment.
  const tail = await bytesOf(Math.max(0, blob.size - 65_557), blob.size)
  let at = tail.length - 22
  while (at >= 0 && viewOf(tail).getUint32(at, true) !== 0x06054b50) at--
  if (at < 0) throw new Error(NOT_A_ZIP)
  const count = viewOf(tail).getUint16(at + 10, true)
  const size = viewOf(tail).getUint32(at + 12, true)
  const start = viewOf(tail).getUint32(at + 16, true)
  if (start + size > blob.size) throw new Error(NOT_A_ZIP)

  const directory = await bytesOf(start, start + size)
  const view = viewOf(directory)
  const entries = new Map<string, { method: number; crc: number; packed: number; full: number; offset: number }>()
  let pos = 0
  for (let i = 0; i < count; i++) {
    if (pos + 46 > directory.length || view.getUint32(pos, true) !== 0x02014b50) throw new Error(NOT_A_ZIP)
    const nameLength = view.getUint16(pos + 28, true)
    entries.set(new TextDecoder().decode(directory.subarray(pos + 46, pos + 46 + nameLength)), {
      method: view.getUint16(pos + 10, true),
      crc: view.getUint32(pos + 16, true),
      packed: view.getUint32(pos + 20, true),
      full: view.getUint32(pos + 24, true),
      offset: view.getUint32(pos + 42, true),
    })
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }

  return {
    names: [...entries.keys()],
    async read(name) {
      const entry = entries.get(name)
      if (!entry) return null
      const damaged = () => new Error(`"${name}" inside the ZIP is damaged. Download the backup again, or use another copy.`)
      if (entry.full > MAX_ENTRY || entry.packed > MAX_ENTRY) throw damaged()
      const header = await bytesOf(entry.offset, entry.offset + 30)
      if (header.length < 30 || viewOf(header).getUint32(0, true) !== 0x04034b50) throw damaged()
      const from = entry.offset + 30 + viewOf(header).getUint16(26, true) + viewOf(header).getUint16(28, true)
      const packed = await bytesOf(from, from + entry.packed)
      let data: Bytes
      if (entry.method === 0) data = packed
      else if (entry.method === 8) {
        try {
          // A fixed target size: a file that unpacks to more than it says is refused.
          data = inflateSync(packed, { out: new Uint8Array(entry.full) }) as Bytes
        } catch {
          throw damaged()
        }
      } else throw damaged()
      if (data.length !== entry.full || crc32(data) !== entry.crc) throw damaged()
      return data
    },
  }
}
