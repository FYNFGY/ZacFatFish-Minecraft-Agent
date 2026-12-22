#!/usr/bin/env node
/**
 * Launcher lifecycle tests. Uses the `exec` provider so no Minecraft install is
 * needed: one game per client, child stopped by client.close(), account modes,
 * and Java command construction.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { ZffClient } from '../src/client/core/client.mjs'
import { loadAccount, publicAccount } from '../src/client/core/accounts.mjs'
import { buildJavaCommand } from '../src/client/core/launcher-java.mjs'
import { HmcLauncher } from '../src/client/core/launcher-hmc.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-launch-'))
const workspace = path.join(tmp, 'workspace')
const home = path.join(tmp, 'home')
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(path.join(stateDir, 'instances'), { recursive: true })

function alive (pid) {
  try { process.kill(pid, 0); return true } catch (e) { return e?.code === 'EPERM' }
}

const client = new ZffClient({ workspace, home, stateDir, sessionId: 'launch' })
try {
  await client.init()
  const offline = loadAccount({ mode: 'offline', username: 'Tester' })
  assert.equal(offline.username, 'Tester')
  assert.equal(offline.mode, 'offline')
  assert.match(offline.uuid, /^[0-9a-f-]{36}$/)
  assert.deepEqual(publicAccount(offline), { mode: 'offline', username: 'Tester', uuid: offline.uuid })
  assert.throws(() => loadAccount({ mode: 'official' }), /official account needs/)
  const official = loadAccount({ mode: 'official', username: 'Real', uuid: '00000000-0000-0000-0000-000000000001', accessToken: 'secret' })
  assert.equal(official.mode, 'official')
  assert.equal(publicAccount(official).accessToken, undefined)

  // Build a Java command from a synthetic version JSON.
  const vdir = path.join(workspace, 'versions', '1.21.1')
  fs.mkdirSync(vdir, { recursive: true })
  fs.writeFileSync(path.join(vdir, '1.21.1.json'), JSON.stringify({
    id: '1.21.1', mainClass: 'net.minecraft.client.main.Main', assetIndex: { id: '17' }, assets: '17',
    libraries: [{ name: 'fake:lib:1.0', downloads: { artifact: { path: 'fake/lib/1.0/lib-1.0.jar' } } }],
    arguments: {
      jvm: ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'],
      game: ['--username', '${auth_player_name}', '--uuid', '${auth_uuid}', '--accessToken', '${auth_access_token}', '--gameDir', '${game_directory}', '--assetsDir', '${assets_root}', '--assetIndex', '${assets_index_name}'],
    },
  }))
  const built = buildJavaCommand({ gameDir: workspace, version: '1.21.1', account: official, memoryMb: 2048 })
  assert.equal(built.args.includes('--username'), true)
  assert.equal(built.args.includes('Real'), true)
  assert.equal(built.args.includes('--accessToken'), true)
  assert.equal(built.args.includes('secret'), true)
  assert.ok(built.args.includes('net.minecraft.client.main.Main'))

  // PCL-style duplicate libraries and custom natives directory.
  const libFile = path.join(workspace, 'libraries', 'fake', 'lib', '1.0', 'lib-1.0.jar')
  fs.mkdirSync(path.dirname(libFile), { recursive: true })
  fs.writeFileSync(libFile, 'x')
  fs.mkdirSync(path.join(vdir, '1.21.1-natives'), { recursive: true })
  const dup = JSON.parse(fs.readFileSync(path.join(vdir, '1.21.1.json'), 'utf8'))
  dup.libraries = [
    { name: 'fake:lib:1.0', downloads: { artifact: { path: 'fake/lib/1.0/lib-1.0.jar' } } },
    { name: 'fake:lib:1.0', downloads: { artifact: { path: 'fake/lib/1.0/lib-1.0.jar' } } },
  ]
  fs.writeFileSync(path.join(vdir, '1.21.1.json'), JSON.stringify(dup))
  const deduped = buildJavaCommand({ gameDir: workspace, version: '1.21.1', account: official })
  assert.match(deduped.nativesDir, /1\.21\.1-natives$/)
  const cpArg = deduped.args[deduped.args.indexOf('-cp') + 1]
  assert.equal(cpArg.split(path.delimiter).filter((p) => p.endsWith('lib-1.0.jar')).length, 1)

  const split = buildJavaCommand({ gameDir: vdir, baseDir: workspace, version: '1.21.1', account: official })
  assert.ok(split.args.includes(vdir), 'gameDir must be the instance dir')
  assert.ok(split.args.some((x) => x === path.join(workspace, 'assets')), 'assetsDir must come from baseDir')

  await assert.rejects(
    () => new HmcLauncher({ exe: process.execPath, home: tmp }).launch({ profile: 'x', account: { mode: 'offline', username: 'DeepSeekDSH' } }),
    (e) => e.code === 'hmc_username_unsupported',
  )

  // exec provider: one game, then stop kills the child.
  const first = await client.launchGame({
    provider: 'exec', connect: false, headless: true,
    command: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'],
  })
  assert.equal(first.running, true)
  const pid = first.game.pid
  assert.equal(alive(pid), true)
  await assert.rejects(() => client.launchGame({ provider: 'exec', connect: false, command: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'] }), (e) => e.code === 'game_already_running')
  await client.stopGame()
  await new Promise((r) => setTimeout(r, 250))
  assert.equal(alive(pid), false)

  // close() also stops the game.
  const second = await client.launchGame({ provider: 'exec', connect: false, command: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'] })
  const pid2 = second.game.pid
  await client.close()
  await new Promise((r) => setTimeout(r, 250))
  assert.equal(alive(pid2), false)

  console.log('launcher OK: account/java/one-game/stop/close')
} finally {
  try { await client.close() } catch { /* ignore */ }
  fs.rmSync(tmp, { recursive: true, force: true })
}
