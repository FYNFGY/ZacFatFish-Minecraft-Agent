#!/usr/bin/env node
/** Generate docs/TOOL-STATUS.md from the static manifest (MF-15/MF-11). */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const manifest = JSON.parse(fs.readFileSync('D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/tool-core/tools.manifest.json', 'utf8'))
const lines = [
  '# 工具实现状态（生成）',
  '',
  `> 由 \`tools.manifest.json\` 生成；**不要手改**。工具数：${manifest.toolCount}；运行时：\`${manifest.runtimeVersion}\`。`,
  '> `status=implemented` 表示 handler 已实现并通过 manifest/parity 检查；`async` 表示返回 jobId。',
  '',
  '| 工具 | 状态 | 层 | async | 别名/弃用 |',
  '|---|---|---|---|---|',
]
for (const t of manifest.tools) {
  const alias = t.aliases?.length ? t.aliases.join(', ') : ''
  const dep = t.deprecated ? `deprecated → ${t.deprecated.aliasOf}` : ''
  lines.push(`| \`${t.name}\` | ${t.status} | ${t.tier} | ${t.async ? 'yes' : ''} | ${[alias, dep].filter(Boolean).join(' / ')} |`)
}
lines.push('', '## 别名', '')
for (const [a, c] of Object.entries(manifest.aliases)) lines.push(`- \`${a}\` → \`${c}\``)
lines.push('', '## 生成', '', '```powershell\nnode scripts/gen-tool-status.mjs\n```', '')
const out = path.join(ROOT, 'docs', 'TOOL-STATUS.md')
fs.writeFileSync(out, lines.join('\n'), 'utf8')
console.log(`wrote ${out} (${manifest.toolCount} rows)`)
