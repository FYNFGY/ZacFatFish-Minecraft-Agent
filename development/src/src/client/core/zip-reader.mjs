/**
 * Minimal ZIP reader for .zpck packages. Supports stored/deflated entries and
 * rejects path traversal at the installer layer.
 */
import fs from 'node:fs'
import zlib from 'node:zlib'

function findEocd (buf) {
  const min = Math.max(0, buf.length - 22 - 0xFFFF)
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i
  }
  return -1
}

export function readZipEntries (file, { maxEntry = 16 * 1024 * 1024, maxTotal = 64 * 1024 * 1024 } = {}) {
  const buf = fs.readFileSync(file)
  const eocd = findEocd(buf)
  if (eocd < 0) throw new Error('invalid_zip: no EOCD')
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  const out = new Map()
  let total = 0
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('invalid_zip: central header')
    const method = buf.readUInt16LE(off + 10)
    const crc = buf.readUInt32LE(off + 16)
    const csize = buf.readUInt32LE(off + 20)
    const usize = buf.readUInt32LE(off + 24)
    const nlen = buf.readUInt16LE(off + 28)
    const xlen = buf.readUInt16LE(off + 30)
    const clen = buf.readUInt16LE(off + 32)
    const local = buf.readUInt32LE(off + 42)
    const name = buf.slice(off + 46, off + 46 + nlen).toString('utf8')
    off += 46 + nlen + xlen + clen
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`invalid_zip: local header ${name}`)
    const lnlen = buf.readUInt16LE(local + 26)
    const lxlen = buf.readUInt16LE(local + 28)
    const dataStart = local + 30 + lnlen + lxlen
    if (usize > maxEntry) throw new Error(`zip_entry_too_large: ${name}`)
    total += usize
    if (total > maxTotal) throw new Error('zip_uncompressed_too_large')
    const raw = buf.slice(dataStart, dataStart + csize)
    let data
    if (method === 0) data = raw
    else if (method === 8) data = zlib.inflateRawSync(raw)
    else throw new Error(`unsupported_zip_method: ${method}`)
    if (data.length !== usize) throw new Error(`zip_size_mismatch: ${name}`)
    out.set(name, { name, data, crc, method, size: usize })
  }
  return out
}

export function readZipText (file, name) {
  const e = readZipEntries(file).get(name)
  if (!e) throw new Error(`zip_missing: ${name}`)
  return e.data.toString('utf8')
}
