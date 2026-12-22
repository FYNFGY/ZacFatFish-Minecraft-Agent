#!/usr/bin/env node
/**
 * ZFF MC —— 设置模块的单元测试（不需要 DSH、不需要浏览器）。
 * 覆盖：默认值合并 / 文件优先 / 只收认识的键 / 数值夹紧 / 拒绝空 modePresets / 原子写读回。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 插件在 D:\mc\ZFF MC Agent Development\development\src\src\plugin\zff-mc，测试在工作区；ESM 里绝对 Windows 路径必须转成 file:// URL。
const MOD = pathToFileURL(path.resolve('D:/mc/ZFF MC Agent Development/development/src/src/plugin/zff-mc/src/settings.mjs')).href;
const {
  applySettings, mergeSettings, readSettings, sanitizeSettingsPatch, settingsFile, settingsView, writeSettings,
} = await import(MOD);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-settings-'));

const baseCfg = () => ({
  modePresets: ['zff-mc'],
  adminPlayers: [],
  enableResume: true,
  autoPauseFromChat: true,
  idleStreakLimit: 20,
  selfStreakLimit: 5,
  lowPowerIntervalMs: 60000,
  minIntervalMs: 3000,
  staleMaxMs: 120000,
  tickMs: 2000,
  chatWindowMs: 60000,
  launcher: { versionDir: '', javaPath: 'java', memoryMb: 4096, server: '', playerName: 'DSHDeepSeek' },
});

// ① 没有文件时：不改变默认
{
  const cfg = applySettings(baseCfg(), readSettings(home));
  check('没有设置文件时不改变默认值', cfg.idleStreakLimit === 20 && cfg.launcher.javaPath === 'java');
  check('settingsFile 位置正确', settingsFile(home).endsWith(path.join('zff-mc', 'settings.json')), settingsFile(home));
}

// ② 写 + 读 + 合并：文件优先，且只覆盖出现的键
{
  const patch = sanitizeSettingsPatch({
    connection: { playerName: 'DSHDeepSeek', server: '127.0.0.1:25565', junk: 'nope' },
    resume: { idleStreakLimit: 7, enableResume: false, tickMs: 5 },
    adminPlayers: ['FYNyesterday', '  ', 'Owner'],
    modePresets: [],
  });
  check('sanitize 只收认识的键', !('junk' in (patch.connection ?? {})), patch);
  check('connection 只留下两个键', JSON.stringify(Object.keys(patch.connection ?? {}).sort()) === JSON.stringify(['playerName', 'server']), patch.connection);
  check('tickMs 被夹紧到下限 200', patch.tickMs === 200, patch.tickMs);
  check('adminPlayers 去空白', JSON.stringify(patch.adminPlayers) === JSON.stringify(['FYNyesterday', 'Owner']), patch.adminPlayers);
  check('空 modePresets 被拒绝', !('modePresets' in patch));

  const merged = mergeSettings(readSettings(home), patch);
  writeSettings(home, merged);
  const round = readSettings(home);
  check('写回后能读回', round.connection?.server === '127.0.0.1:25565', round.connection);

  const cfg = applySettings(baseCfg(), round);
  check('文件值覆盖默认值', cfg.idleStreakLimit === 7 && cfg.enableResume === false && cfg.tickMs === 200);
  check('connection 落到 cfg.launcher', cfg.launcher.server === '127.0.0.1:25565' && cfg.launcher.playerName === 'DSHDeepSeek', cfg.launcher);
  check('没写的键保持默认', cfg.selfStreakLimit === 5 && cfg.autoPauseFromChat === true);
  check('modePresets 未被清空', JSON.stringify(cfg.modePresets) === JSON.stringify(['zff-mc']), cfg.modePresets);

  const view = settingsView(cfg, home);
  check('settingsView 暴露生效值', view.resume.idleStreakLimit === 7 && view.connection.server === '127.0.0.1:25565' && view.file.startsWith(home));
}

// ③ 坏文件不炸
{
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-settings-bad-'));
  fs.mkdirSync(path.join(bad, 'zff-mc'), { recursive: true });
  fs.writeFileSync(path.join(bad, 'zff-mc', 'settings.json'), '\uFEFF{ this is not json', 'utf8');
  check('坏 JSON 返回空对象（不抛）', JSON.stringify(readSettings(bad)) === '{}');
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
