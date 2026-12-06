#!/usr/bin/env node
/**
 * 极简 ZIP 打包器（**无依赖**，只用 node:zlib）—— 为什么不用 Compress-Archive：
 * PowerShell 5.1 的 `Compress-Archive` 会把条目名写成反斜杠（`node_modules\@hono\…`），
 * 这在 zip 规范里是非法的；Windows 工具能忍，但 Linux/macOS 的 unzip 会把它们当成奇怪的
 * 单文件名。开源发布必须用标准 `/` 分隔符，所以这里自己做。
 *
 *   import { zipDirSync } from './zip.mjs'
 *   zipDirSync(stageDir, outZip)
 *
 * 特性：deflate 压缩、目录条目、UTF-8 标志位、DOS 时间戳、中央目录 + EOCD。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** CRC32（zip 用的标准多项式） */
function crc32 (buf) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

/** JS Date → DOS 时间/日期 */
function dosTime (date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(0)
  const year = Math.max(1980, d.getFullYear())
  const time = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | ((d.getSeconds() / 2) & 0x1F)
  const day = (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F)
  return { time, day }
}

/** 递归收集文件（返回相对路径，统一用 `/`） */
function walk (root) {
  const out = []
  const visit = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) { out.push({ full, rel: path.relative(root, full).split(path.sep).join('/') + '/', dir: true }); visit(full) }
      else if (ent.isFile()) out.push({ full, rel: path.relative(root, full).split(path.sep).join('/'), dir: false })
    }
  }
  visit(root)
  return out
}

/**
 * 把一个目录打成 zip。
 * @param {string} srcDir 源目录（其**内容**会成为 zip 根）
 * @param {string} outZip 输出文件
 * @param {{level?:number, onProgress?:(done:number,total:number)=>void}} [opts]
 * @returns {{files:number, bytes:number}}
 */
export function zipDirSync (srcDir, outZip, opts = {}) {
  const level = Number.isFinite(opts.level) ? opts.level : 9
  const entries = walk(srcDir).sort((a, b) => a.rel.localeCompare(b.rel))
  const chunks = []
  const central = []
  let offset = 0
  const fd = fs.openSync(outZip, 'w')
  try {
    let done = 0
    for (const ent of entries) {
      const isDir = ent.dir
      const nameBuf = Buffer.from(ent.rel, 'utf8')
      // Reproducible builds: never embed the checkout's mtimes.
      const time = 0
      const day = 0x21                    // 1980-01-01
      let data = Buffer.alloc(0)
      let method = 0
      let crc = 0
      if (!isDir) {
        const raw = fs.readFileSync(ent.full)
        crc = crc32(raw)
        const deflated = zlib.deflateRawSync(raw, { level })
        if (deflated.length < raw.length) { data = deflated; method = 8 } else { data = raw; method = 0 }
      }
      const flags = 0x0800                       // bit 11: 文件名为 UTF-8
      const extAttr = isDir ? 0x10 : 0
      // 本地文件头
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(flags, 6)
      local.writeUInt16LE(method, 8)
      local.writeUInt16LE(time, 10)
      local.writeUInt16LE(day, 12)
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(data.length, 18)
      local.writeUInt32LE(isDir ? 0 : fs.statSync(ent.full).size, 22)
      local.writeUInt16LE(nameBuf.length, 26)
      local.writeUInt16LE(0, 28)
      fs.writeSync(fd, local)
      fs.writeSync(fd, nameBuf)
      if (!isDir && data.length) fs.writeSync(fd, data)
      // 中央目录项
      const cd = Buffer.alloc(46)
      cd.writeUInt32LE(0x02014b50, 0)
      cd.writeUInt16LE(20, 4)
      cd.writeUInt16LE(20, 6)
      cd.writeUInt16LE(flags, 8)
      cd.writeUInt16LE(method, 10)
      cd.writeUInt16LE(time, 12)
      cd.writeUInt16LE(day, 14)
      cd.writeUInt32LE(crc, 16)
      cd.writeUInt32LE(data.length, 20)
      cd.writeUInt32LE(isDir ? 0 : fs.statSync(ent.full).size, 24)
      cd.writeUInt16LE(nameBuf.length, 28)
      cd.writeUInt16LE(0, 30)
      cd.writeUInt16LE(0, 32)
      cd.writeUInt16LE(0, 34)
      cd.writeUInt16LE(0, 36)
      cd.writeUInt32LE(extAttr, 38)
      cd.writeUInt32LE(offset, 42)
      central.push(Buffer.concat([cd, nameBuf]))
      offset += 30 + nameBuf.length + data.length
      done++
      if (opts.onProgress && done % 200 === 0) opts.onProgress(done, entries.length)
    }
    const cdStart = offset
    for (const c of central) { fs.writeSync(fd, c); offset += c.length }
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(0, 4)
    eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(entries.length, 8)
    eocd.writeUInt16LE(entries.length, 10)
    eocd.writeUInt32LE(offset - cdStart, 12)
    eocd.writeUInt32LE(cdStart, 16)
    eocd.writeUInt16LE(0, 20)
    fs.writeSync(fd, eocd)
  } finally {
    fs.closeSync(fd)
  }
  return { files: entries.filter((e) => !e.dir).length, bytes: fs.statSync(outZip).size }
}

// 直接跑： node scripts/zip.mjs <srcDir> <outZip>
if (process.argv[1] && process.argv[1].endsWith('zip.mjs')) {
  const [, , src, out] = process.argv
  if (!src || !out) { console.error('usage: node scripts/zip.mjs <srcDir> <outZip>'); process.exit(2) }
  const r = zipDirSync(src, out)
  console.log(`zip ${out}: ${r.files} files, ${(r.bytes / 1024 / 1024).toFixed(1)} MB`)
}
