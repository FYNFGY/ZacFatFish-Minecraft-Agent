/** Root transaction/task tools. One file per tool, mirroring the game-tool layout. */
import { makeTool, compileParameters } from '../tool-def.mjs'

import * as waitEvent from './wait_event.mjs'
import * as taskList from './task_list.mjs'
import * as taskStatus from './task_status.mjs'
import * as taskCancel from './task_cancel.mjs'
import * as taskSuspend from './task_suspend.mjs'
import * as taskResume from './task_resume.mjs'
import * as runScript from './run_script.mjs'
import * as observe from './observe.mjs'
import * as memoryRead from './memory_read.mjs'
import * as memoryWrite from './memory_write.mjs'
import * as memoryList from './memory_list.mjs'

const DEFINITIONS = [
  waitEvent, taskList, taskStatus, taskCancel, taskSuspend, taskResume,
  runScript, observe, memoryRead, memoryWrite, memoryList,
]

export const ROOT_TOOL_NAMES = DEFINITIONS.map((d) => d.name)
export const ROOT_TOOL_SPECS = Object.fromEntries(DEFINITIONS.map((d) => [d.name, { description: d.description, parameters: compileParameters(d.parameters) }]))

export function createRootTools (deps) {
  const tools = {}
  for (const d of DEFINITIONS) {
    tools[d.name] = makeTool({
      name: d.name,
      description: d.description,
      parameters: d.parameters,
      execute: (args) => d.execute(deps, args || {}),
    })
  }
  return tools
}
