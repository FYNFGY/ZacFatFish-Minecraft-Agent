import fs from 'node:fs';
const ROOT='D:/mc/ZFF MC Agent Development/development/src';
const c=JSON.parse(fs.readFileSync(`${ROOT}/src/plugin/zff-mc/src/tool-core/tools/catalog.json`,'utf8'));
const groups={}; for(const t of c.tools){(groups[t.category]??=[]).push(t.name)}
let out='# 工具目录\n\n> 来源：`src/plugin/zff-mc/src/tool-core/tools/catalog.json`。游戏原语 129 个；另有 11 个 root 工具。\n\n';
for(const [cat,names] of Object.entries(groups).sort()){out+=`## ${cat} (${names.length})\n\n`+names.map(n=>`- \`${n}\``).join('\n')+'\n\n'}
out+='## root transaction / task\n\n- `wait_event`\n- `task_list`\n- `task_status`\n- `task_cancel`\n- `task_suspend`\n- `task_resume`\n- `run_script`\n- `observe`\n- `memory_read`\n- `memory_write`\n- `memory_list`\n';
fs.mkdirSync(`${ROOT}/skills/zff-client/references`,{recursive:true}); fs.writeFileSync(`${ROOT}/skills/zff-client/references/TOOL-CATALOG.md`,out);
console.log('catalog written',c.count);
