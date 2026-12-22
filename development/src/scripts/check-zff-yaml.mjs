#!/usr/bin/env node
/**
 * Ph6 tooling: validate every YAML file the ZFF MC plugin ships (and the preset it inserts).
 *
 * Why this exists: a broken `presets/*.patch.yml` or `cordis.patch.yml` does not fail loudly — DSH just
 * refuses to compose the profile (or worse, the session cannot start), and the only way to find out is a
 * restart. Parsing them before hand-off costs a second.
 *
 * Usage: node scripts/check-zff-yaml.mjs [--dir D:\mc\ZFF MC Agent Development\development\src\src\plugin\zff-mc]
 * Requires `js-yaml` (installed on demand under D:\mc\ZFF MC Agent Development\test\test_env\legacy\.yamlcheck by the caller, or anywhere on NODE_PATH).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const getArg = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const root = getArg('--dir', 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc');

function loadYaml() {
  const candidates = [
    'D:\\mc\\ZFF MC Agent Development\\test\\test_env\\legacy\\.yamlcheck\\node_modules\\js-yaml',
    path.join(root, 'node_modules', 'js-yaml'),
    'js-yaml',
  ];
  for (const c of candidates) {
    try { return require(c); } catch { /* try the next one */ }
  }
  throw new Error('js-yaml not found (run: npm install in development/src or test_env/legacy/.yamlcheck)');
}

const yaml = loadYaml();
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.yml') || e.name.endsWith('.yaml')) files.push(p);
  }
};
walk(root);

let bad = 0;
for (const f of files) {
  const rel = f.slice(root.length + 1);
  try {
    const doc = yaml.load(fs.readFileSync(f, 'utf8'));
    const shape = Array.isArray(doc) ? `array(${doc.length})` : typeof doc;
    console.log(`ok    ${rel}  (${shape})`);
    // Extra checks for the files that DSH actually consumes.
    if (rel.endsWith('.patch.yml')) {
      if (!Array.isArray(doc)) throw new Error('a *.patch.yml must be a top-level array of patch entries');
      for (const entry of doc) {
        if (!entry || typeof entry !== 'object') throw new Error('patch entry is not a mapping');
        if (!('insert' in entry) && !('id' in entry)) throw new Error('patch entry needs either `insert:` or an `id:` target');
        for (const ins of entry.insert ?? []) {
          if (!ins.id || !ins.name) throw new Error('insert entry needs id + name');
        }
      }
      // Both selectable presets are intentionally supported.
      if (rel.includes('presets')) {
        const preset = doc[0]?.insert?.[0]?.config;
        if (!preset || !['zff-mc', 'zff-mc-completion'].includes(preset.id)) {
          throw new Error('preset config.id must be zff-mc or zff-mc-completion')
        }
        const persona = (preset.plugins ?? []).find((p) => p.id === 'persona');
        if (!persona) throw new Error('the preset no longer mounts the persona plugin');
        const pre = String(persona.config?.prefix ?? '');
        if (pre.includes('{{cwd}}')) throw new Error('{{cwd}} is not a registered prompt variable any more');
        console.log(`      preset id=${preset.id} name=${preset.name} order=${preset.order} persona.prefix=${JSON.stringify(pre.slice(0, 60))}`);
      }
    }
  } catch (e) {
    bad++;
    console.log(`BAD   ${rel}: ${e.message}`);
  }
}

console.log(bad ? `\n${bad} file(s) failed` : `\nall ${files.length} yaml file(s) parsed`);
process.exit(bad ? 1 : 0);
