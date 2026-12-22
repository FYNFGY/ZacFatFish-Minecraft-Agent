#!/usr/bin/env node
/**
 * ZFF MC —— client bundle 冒烟测试（不需要浏览器、不需要重启 DSH）。
 *
 * 2026-11-01 真机事故：宿主把 `client.js` 执行了两次，第二次
 *   `__ModuleLoader__.load({id:'zff-mc'})` 抛
 *   `client-modules: duplicate factory registration for "zff-mc" (bundle executed twice without invalidate?)`
 * → web boot 失败 → DSH 弹「应用无法启动或已意外停止」。
 *
 * 这个测试用假 window + 假 ModuleLoader 复现那两种场景：
 *   ① 同一个页面执行两次 → 必须**只注册一次**、**不抛**；
 *   ② 宿主自己已经注册过（load 直接抛 duplicate）→ 也必须**不抛**（吞掉这一种错误）；
 *   ③ 正常一次执行 → 两个插槽（会话标题条 + 插件详情页）都注册上。
 *
 * 用法：node test/zff-client-bundle.mjs [--file D:\mc\ZFF MC Agent Development\development\src\src\plugin\zff-mc\client.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const args = process.argv.slice(2);
const getArg = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const FILE = getArg('--file', 'D:\\mc\\ZFF MC Agent Development\\development\\src\\src\\plugin\\zff-mc\\client.js');
const src = fs.readFileSync(FILE, 'utf8');

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
};

/** 极小的 React 桩：bundle 只在 render 时用这些，注册阶段不碰。 */
const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: Symbol('Fragment'),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useCallback: (f) => f,
  useMemo: (f) => (typeof f === 'function' ? f() : f),
  useRef: (v) => ({ current: v }),
};

function makeContext({ preRegistered = null, throwOnLoad = null } = {}) {
  const factories = new Map();
  const injected = [];
  const registered = [];
  if (preRegistered) factories.set(preRegistered, () => ({}));
  const ctx = vm.createContext({
    window: {},
    console: { warn() {}, error() {}, log() {} },
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}', json: async () => ({}) }),
  });
  ctx.window.__ModuleLoader__ = {
    load({ id, factory }) {
      if (throwOnLoad) throw throwOnLoad;
      if (factories.has(id)) {
        throw new Error(`client-modules: duplicate factory registration for "${id}" (bundle executed twice without invalidate?)`);
      }
      factories.set(id, factory);
      const mod = factory((name) => {
        if (name === 'react') return reactStub;
        return {}
      });
      if (mod && typeof mod.apply === 'function') {
        const slots = {
          inject: (name, fn) => { injected.push(name); fn() },
          register: (entry, Comp) => { registered.push({ name: entry?.name, id: entry?.id, order: entry?.order, Comp }) },
        };
        try { mod.apply({ slots }) } catch (e) { registered.push({ error: String(e && e.message) }) }
      }
    },
  };
  return { ctx, factories, injected, registered };
}

const run = (ctx) => { vm.runInContext(src, ctx, { filename: 'client.js' }); };

// ① 同一页面执行两次
{
  const { ctx, factories, injected, registered } = makeContext();
  let threw = null;
  try { run(ctx); run(ctx) } catch (e) { threw = e }
  check('同一页面执行两次不抛错', threw === null, threw && String(threw.message));
  check('只注册一个 factory', factories.size === 1, { size: factories.size });
  // 🔴 2026-11-01：id 必须 == **包名**（client-modules 用包名当 graph row id）。
  //    写成插件短名 'zff-mc' 时宿主 arrive() 找不到注册，报 "loaded without registering"，
  //    Electron 直接判 web boot 失败。这条断言就是为了别再手滑。
  const pkgName = JSON.parse(fs.readFileSync(path.join(path.dirname(FILE), 'package.json'), 'utf8')).name;
  check(`注册 id == 包名（${pkgName}）`, factories.has(pkgName), { registeredIds: [...factories.keys()], pkgName });
  check('三个插槽都注册（标题条 + 新会话页 + 插件详情页）',
    injected.includes('conversation.session.header.actions')
    && injected.includes('conversation.input.right')
    && injected.includes('plugins.detail.actions'),
    injected);
  check('注册项带 id/order', registered.length === 3 && registered.every((r) => r.id && r.order !== undefined),
    registered.map((r) => ({ name: r.name, id: r.id, order: r.order })));
}

// ② 宿主已经注册过 zff-mc（load 直接抛 duplicate）
{
  const dup = new Error('client-modules: duplicate factory registration for "zff-mc" (bundle executed twice without invalidate?)');
  const { ctx } = makeContext({ throwOnLoad: dup });
  let threw = null;
  try { run(ctx) } catch (e) { threw = e }
  check('宿主先注册过：duplicate 被吞掉、不炸首页', threw === null, threw && String(threw.message));
}

// ③ 其它错误必须照抛（不能把真 bug 也吞掉）
{
  const other = new Error('something else went wrong');
  const { ctx } = makeContext({ throwOnLoad: other });
  let threw = null;
  try { run(ctx) } catch (e) { threw = e }
  check('非 duplicate 的错误仍然抛出', !!threw && /something else/.test(String(threw.message)), threw && String(threw.message));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
