// Minimal NBT reader for Create schematics. We only need metadata (size / blocks / palette),
// not a full world serializer. Supports gzip-compressed and uncompressed NBT roots.
import fs from 'node:fs';
import zlib from 'node:zlib';

class Reader {
  constructor (buf) { this.b = buf; this.i = 0; }
  take (n) { const x = this.b.subarray(this.i, this.i + n); this.i += n; return x; }
  u1 () { return this.take(1)[0]; }
  i1 () { return this.take(1).readInt8(); }
  i2 () { return this.take(2).readInt16BE(); }
  u2 () { return this.take(2).readUInt16BE(); }
  i4 () { return this.take(4).readInt32BE(); }
  i8 () { return Number(this.take(8).readBigInt64BE()); }
  f4 () { return this.take(4).readFloatBE(); }
  f8 () { return this.take(8).readDoubleBE(); }
  str () { const n = this.u2(); return this.take(n).toString('utf8'); }
}

function payload (r, type) {
  switch (type) {
    case 1: return r.i1();
    case 2: return r.i2();
    case 3: return r.i4();
    case 4: return r.i8();
    case 5: return r.f4();
    case 6: return r.f8();
    case 7: return Buffer.from(r.take(r.i4()));
    case 8: return r.str();
    case 9: {
      const et = r.u1();
      const n = r.i4();
      const out = [];
      for (let i = 0; i < n; i++) out.push(payload(r, et));
      return out;
    }
    case 10: {
      const out = {};
      for (;;) {
        const t = r.u1();
        if (t === 0) return out;
        out[r.str()] = payload(r, t);
      }
    }
    case 11: {
      const n = r.i4(); const out = [];
      for (let i = 0; i < n; i++) out.push(r.i4());
      return out;
    }
    case 12: {
      const n = r.i4(); const out = [];
      for (let i = 0; i < n; i++) out.push(r.i8());
      return out;
    }
    default: throw new Error(`unsupported_nbt_tag_${type}`);
  }
}

export function parseNbt (buffer) {
  let b = buffer;
  if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b);
  const r = new Reader(b);
  const type = r.u1();
  if (type !== 10) throw new Error('nbt_root_not_compound');
  r.str();
  return payload(r, type);
}

export function readSchematic (file) {
  const raw = fs.readFileSync(file);
  const root = parseNbt(raw);
  const size = Array.isArray(root.size) ? root.size.map((n) => Number(n)) : null;
  const palette = Array.isArray(root.palette) ? root.palette : [];
  const blocks = Array.isArray(root.blocks) ? root.blocks : [];
  return {
    ok: true,
    file,
    bytes: raw.length,
    gzip: raw[0] === 0x1f && raw[1] === 0x8b,
    dataVersion: root.DataVersion ?? null,
    size,
    volume: size ? size[0] * size[1] * size[2] : null,
    palette: palette.length,
    blocks: blocks.length,
    blockIds: palette.slice(0, 80).map((p) => p?.Name).filter(Boolean),
    rootKeys: Object.keys(root).slice(0, 30),
  };
}
