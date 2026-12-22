/**
 * ZFF MC / tool-core/tools.mjs — thin registry aggregator.
 *
 * Every tool lives in its own file under ./tools/. Layout:
 *   tools/standalone/              no dependency on other tool helpers
 *   tools/dependent/               uses shared helpers or multi-step logic
 *   tools/mods/<mod>/standalone/   mod-specific, no helper dependency
 *   tools/mods/<mod>/dependent/    mod-specific, helper dependency
 */
import { createContext } from './tools/_context.mjs'
import definitions from './tools/index.mjs'

export const TOOL_COUNT = 129

export function registerTools (reg, deps) {
  const ctx = createContext(deps)
  for (const register of definitions) register(reg, ctx)
}
