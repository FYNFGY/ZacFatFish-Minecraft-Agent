#!/usr/bin/env node
import { startDebugServer } from './server.mjs'
import { clientHome } from '../core/paths.mjs'

const argv = process.argv.slice(2)
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('zff-debug [--port N] [--home DIR] [--workspace DIR] [--no-open] [--no-auto-client]')
  process.exit(0)
}
const opt = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d }
const home = opt('--home', clientHome())
const workspace = opt('--workspace', process.cwd())
const port = Number(opt('--port', 0)) || 0
const autoStart = !argv.includes('--no-auto-client')
const open = !argv.includes('--no-open')

const srv = await startDebugServer({ home, workspace, port, autoStart, open })
console.log(JSON.stringify({ ok: true, url: srv.url, home, pid: process.pid }, null, 2))
const stop = async () => { await srv.close(); process.exit(0) }
process.on('SIGINT', () => { void stop() })
process.on('SIGTERM', () => { void stop() })
