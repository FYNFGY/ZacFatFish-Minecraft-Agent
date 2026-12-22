/**
 * Plugin constants/defaults (split out of the entry module).
 * Keep this file free of host services: it only describes configuration and tool surfaces.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_BRAKES } from '../brakes.mjs'
import { DEFAULT_PAUSE_REGEX } from '../chat.mjs'

/** 插件名（宿主事件/日志里用它；`source.kind` 用 `plugin:zff-mc`） */
export const name = 'zff-mc'

/** 需要宿主就绪的服务：工具注册 + HTTP 路由（设置页的数据面） */
export const inject = ['tools', 'webServer']

/** `source.kind` 的 v4 规范值 —— 改这里必须同时改 selfcheck 的断言 */
export const SOURCE_KIND = 'plugin:zff-mc'

/** ZFF MC Mode 里**额外**允许的宿主工具（文件/待办；其余靠 `zff__*`） */
/**
 * ZFF MC Mode 里允许的**宿主工具**。
 * 2026-11-01（玩家决定 A）：加入子代理五件套 —— CR 必须能真的 spawn / 管理 SR / AR / ESRC，
 * 否则架构里的子代理只是纸上谈兵（团队面板永远只有 CR 和 ESRA 两行）。
 *   subagent / subagent_fork                     —— 派活（SR / AR / ESRC）
 *   list_agents / send_message / interrupt_agent —— 管理（CR 抢占 AR 用 interrupt_agent）
 */
export const ALLOWED_HOST_TOOLS = [
  'read', 'write', 'edit', 'glob', 'grep', 'read_image', 'todo_write',
  'subagent', 'subagent_fork', 'list_agents', 'send_message', 'interrupt_agent',
]

/**
 * Ph7.2：玩家按 ▶（= 结束游戏）之后，**只读**的游戏工具仍然放行 —— 这样玩家问
 * 「我在哪 / 现在几点 / 背包里有什么」时 AI 还能看；任何会改变世界的工具一律拒绝。
 * 名字都是 zff__ 后面的部分。
 */
export const READONLY_GAME_TOOLS = [
  // —— 读状态 ——
  'get_state', 'env_read', 'bridge_info', 'mc_instances',
  'block_query', 'entity_query', 'collision_query', 'scan_area', 'scan_connected', 'scan_surface',
  'light_map', 'inventory_slots', 'hotbar', 'item_info', 'read_book', 'read_sign',
  'container_read', 'villager_trades', 'jobs_list', 'job_status', 'path_status', 'tool_usage',
  'damage_log', 'ghosts', 'ore_log', 'recipe_lookup', 'zff_chat_stats', 'zff_status',
  'screenshot', 'screenshot_gui', 'query_event', 'wait_events',
  'query_env_info', 'query_layer', 'query_layer_foot', 'reachable_synthese', 'gui_describe',
  'combat_status',
  // —— 聊天与记账：**不改世界**，但"结束游戏"后仍必须可用 ——
  // 🔴 2026-11-01 P0-1：以前只放行"只读"，于是 ▶ 时连 chat_turn / store_set 都被拒：
  //    玩家按停后 agent 变哑巴、子代理收尾写不了 done（面板永远烂尾成 running）。
  'chat_turn', 'chat', 'chat_history',
  'store_get', 'store_set', 'store_list', 'store_delete',
  'memory_read', 'memory_write', 'memory_list',
]

/**
 * ZFF MC Mode 里**想隐藏**的宿主工具（只是可见性，安全靠 guard 兜底）。
 * 名字可能是"这个部署里不存在"的 —— 宿主 `restrict({deny})` 对不认识的工具名**会抛错**
 * （whale_craft/index.js:4321 的注释），所以 `applyToolPolicy()` 逐个试、失败就跳过。
 */
export const HIDE_HOST_TOOLS = [
  'pwsh', 'bash', 'subprocess', 'workflow',
  'present', 'web_fetch', 'web_search', 'skill', 'schedule_create', 'schedule_list',
  'schedule_delete', 'schedule_update',
]

/** 平台默认的 DSH 家目录（宿主 `ctx.get('dshHomePath')` 拿不到时兜底） */
export function defaultDshHome () {
  try { return join(homedir(), '.dsh') } catch { return '.dsh' }
}

/**
 * 读宿主的 DSH 家目录。
 *
 * 🔴 2026-11-01 真机事故：`ctx.get('dshHomePath')` 返回的是**函数**（不是字符串），直接丢给
 *    `join()` 就抛 `ERR_INVALID_ARG_TYPE: The "path" argument must be of type string.
 *    Received function dshHomePath`。这个异常发生在 `apply()` 里 → cordis 判定
 *    「entry did not activate」→ Electron 的 web boot 当成致命错误 → **DSH 启动失败**。
 *    所以：函数就调一次、只接受非空字符串，否则回落默认值。
 */
export function readDshHome (ctx) {
  try {
    let v = ctx?.get?.('dshHomePath')
    if (typeof v === 'function') {
      try { v = v() } catch { v = null }
    }
    if (typeof v === 'string' && v.trim()) return v.trim()
  } catch { /* 宿主没有这个服务：回落 */ }
  return defaultDshHome()
}

/** 默认配置（与 schemastery 的 Config 默认值一致；改一处要一起改） */
export const DEFAULT_CONFIG = {
  /** 哪些 preset 算 ZFF MC 模式（服务器陪玩 / 通关游戏） */
  modePresets: ['zff-mc', 'zff-mc-completion'],
  /** 第二套模式：通关游戏（独立 prompt 目录 + 自动启动关键词） */
  completionPreset: 'zff-mc-completion',
  /** 通关 prompt 目录；null = <promptDir>/completion */
  completionPromptDir: null,
  /** 管理员玩家名（游戏名，大小写不敏感）。空 = 谁都不能让 AI 下线 */
  adminPlayers: [],
  /** 总计开关：关掉后完全不注入（刹车 0） */
  enableResume: true,
  /** Ph7.2：必须由玩家点「开始游戏」（▶→⏸）才续跑；自检用 false 绕过 */
  requireRunSwitch: true,
  /** 从聊天里读"玩家叫停 / 再发言解除" */
  autoPauseFromChat: true,
  /** "叫停"正则 */
  pauseRegex: DEFAULT_PAUSE_REGEX,
  /** 轮询间隔（ms）：没有 turn-end 钩子，靠它看 agent.status */
  tickMs: 2000,
  /** 连续空转 N 轮 → 改注入"自主找任务" */
  idleStreakLimit: DEFAULT_BRAKES.idleStreakLimit,
  /** 连续自主 M 轮仍无进展 → 低耗待机 */
  selfStreakLimit: DEFAULT_BRAKES.selfStreakLimit,
  /** 低耗待机间隔（ms） */
  lowPowerIntervalMs: DEFAULT_BRAKES.lowPowerIntervalMs,
  /** 两次注入的最小间隔（ms） */
  minIntervalMs: DEFAULT_BRAKES.minIntervalMs,
  /** env_inbox.staleMs 超过它就算掉线（ms） */
  staleMaxMs: DEFAULT_BRAKES.staleMaxMs,
  /** 聊天复核窗口（ms） */
  chatWindowMs: 60_000,
  /** 工作区（不填就用会话 header.cwd） */
  workspaceDir: null,
  /** 提示词目录（不填就用 `$DSH_HOME/zff-mc/prompts`） */
  promptDir: null,
  /** 游戏工具名前缀（旧后台 注册出来就是 `zff__*`） */
  toolPrefix: 'zff__',
  /** 额外放行的宿主工具名 */
  allowOtherTools: [],
  /** 启动器默认值 */
  launcher: {
    versionDir: '',
    javaPath: 'java',
    playerName: 'DSHDeepSeek',
    server: '127.0.0.1:25565',
    memoryMb: 4096,
    jvmArgs: '',
  },
  /** 离线自检/无客户端测试时跳过环境探测。 */
  offlineEnv: false,
  /** 插件只做上下文/提示词/会话治理；游戏工具由独立 client 提供。 */
  clientOnly: true,
  /** 开启后隐藏/禁用 cli，改用 Harness 原生 zff__* 工具。 */
  forceHarnessTools: false,
  /** `zff-mc` CLI 覆盖项；默认用插件自带的 src/cli.mjs + 宿主 Node。 */
  cli: { path: null, nodePath: null, timeoutMs: 12_000 },
}

/** 规范化配置（深层默认值；用户传 null/undefined 都当没传） */
export function normalizeConfig (raw) {
  const c = raw && typeof raw === 'object' ? raw : {}
  const arr = (v, d) => (Array.isArray(v) ? v.map(String) : [...d])
  const numOr = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d)
  const strOr = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d)
  return {
    modePresets: arr(c.modePresets, DEFAULT_CONFIG.modePresets),
    completionPreset: strOr(c.completionPreset, DEFAULT_CONFIG.completionPreset),
    completionPromptDir: typeof c.completionPromptDir === 'string' && c.completionPromptDir.trim() ? c.completionPromptDir.trim() : null,
    adminPlayers: arr(c.adminPlayers, DEFAULT_CONFIG.adminPlayers),
    enableResume: c.enableResume !== false,
    requireRunSwitch: c.requireRunSwitch !== false,
    autoPauseFromChat: c.autoPauseFromChat !== false,
    pauseRegex: strOr(c.pauseRegex, DEFAULT_CONFIG.pauseRegex),
    tickMs: Math.max(500, numOr(c.tickMs, DEFAULT_CONFIG.tickMs)),
    idleStreakLimit: Math.max(1, Math.floor(numOr(c.idleStreakLimit, DEFAULT_CONFIG.idleStreakLimit))),
    selfStreakLimit: Math.max(1, Math.floor(numOr(c.selfStreakLimit, DEFAULT_CONFIG.selfStreakLimit))),
    lowPowerIntervalMs: numOr(c.lowPowerIntervalMs, DEFAULT_CONFIG.lowPowerIntervalMs),
    minIntervalMs: numOr(c.minIntervalMs, DEFAULT_CONFIG.minIntervalMs),
    staleMaxMs: numOr(c.staleMaxMs, DEFAULT_CONFIG.staleMaxMs),
    chatWindowMs: numOr(c.chatWindowMs, DEFAULT_CONFIG.chatWindowMs),
    workspaceDir: typeof c.workspaceDir === 'string' && c.workspaceDir.trim() ? c.workspaceDir.trim() : null,
    promptDir: typeof c.promptDir === 'string' && c.promptDir.trim() ? c.promptDir.trim() : null,
    toolPrefix: strOr(c.toolPrefix, DEFAULT_CONFIG.toolPrefix),
    allowOtherTools: arr(c.allowOtherTools, DEFAULT_CONFIG.allowOtherTools),
    launcher: { ...DEFAULT_CONFIG.launcher, ...(c.launcher && typeof c.launcher === 'object' ? c.launcher : {}) },
    offlineEnv: c.offlineEnv === true,
    clientOnly: c.clientOnly !== false,
    forceHarnessTools: c.forceHarnessTools === true,
    cli: { ...DEFAULT_CONFIG.cli, ...(c.cli && typeof c.cli === 'object' ? c.cli : {}) },
  }
}

/* ── Config（schemastery 可选：拿不到就不导出，cordis 容忍 undefined）────────────
 * 见 whale_craft/index.js:129-135：**绝不能**退化成一个普通对象，
 * cordis 会去调 `Config['~standard'].validate` 而当场炸。 */
let z = null
try { z = (await import('@deepseek-ai/schemastery')).default ?? null } catch { /* 宿主没喂 ⇒ 不要 Config */ }
export const Config = z
  ? z.object({
      modePresets: z.array(z.string()).default(DEFAULT_CONFIG.modePresets),
      completionPreset: z.string().default(DEFAULT_CONFIG.completionPreset),
      completionPromptDir: z.string(),
      adminPlayers: z.array(z.string()).default(DEFAULT_CONFIG.adminPlayers),
      enableResume: z.boolean().default(true),
      autoPauseFromChat: z.boolean().default(true),
      pauseRegex: z.string().default(DEFAULT_PAUSE_REGEX),
      tickMs: z.number().default(DEFAULT_CONFIG.tickMs),
      idleStreakLimit: z.number().default(DEFAULT_CONFIG.idleStreakLimit),
      selfStreakLimit: z.number().default(DEFAULT_CONFIG.selfStreakLimit),
      lowPowerIntervalMs: z.number().default(DEFAULT_CONFIG.lowPowerIntervalMs),
      minIntervalMs: z.number().default(DEFAULT_CONFIG.minIntervalMs),
      staleMaxMs: z.number().default(DEFAULT_CONFIG.staleMaxMs),
      chatWindowMs: z.number().default(DEFAULT_CONFIG.chatWindowMs),
      workspaceDir: z.string(),
      promptDir: z.string(),
      toolPrefix: z.string().default(DEFAULT_CONFIG.toolPrefix),
      forceHarnessTools: z.boolean().default(DEFAULT_CONFIG.forceHarnessTools),
      allowOtherTools: z.array(z.string()).default(DEFAULT_CONFIG.allowOtherTools),
      launcher: z.object({
        versionDir: z.string().default(''),
        javaPath: z.string().default('java'),
        playerName: z.string().default('DSHDeepSeek'),
        server: z.string().default('127.0.0.1:25565'),
        memoryMb: z.number().default(4096),
        jvmArgs: z.string().default(''),
      }),
    })
  : undefined

