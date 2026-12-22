#!/usr/bin/env node
/** Microsoft/Xbox/Minecraft device-code exchange with a mocked network. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { beginDeviceCode, completeDeviceCode, saveAccount, loadAccounts } from '../src/client/core/microsoft-auth.mjs'

let mode = 'begin'
let calls = 0
const fakeFetch = async (url, opts = {}) => {
  calls++
  const body = opts.body ? String(opts.body) : ''
  if (mode === 'begin') {
    return { ok: true, text: async () => JSON.stringify({ device_code: 'dc', user_code: 'CODE', verification_uri: 'https://example.test', expires_in: 30, interval: 1 }) }
  }
  if (url.includes('/devicecode')) {
    return { ok: true, text: async () => JSON.stringify({ device_code: 'dc', user_code: 'CODE', verification_uri: 'https://example.test', expires_in: 30, interval: 1 }) }
  }
  if (url.includes('/token')) {
    if (calls < 3) return { ok: false, text: async () => JSON.stringify({ error: 'authorization_pending' }) }
    return { ok: true, text: async () => JSON.stringify({ access_token: 'msa', refresh_token: 'refresh' }) }
  }
  if (url.includes('user.auth.xboxlive.com')) return { ok: true, text: async () => JSON.stringify({ Token: 'xbl' }) }
  if (url.includes('xsts.auth.xboxlive.com')) return { ok: true, text: async () => JSON.stringify({ Token: 'xsts', DisplayClaims: { xui: [{ uhs: 'uhs' }] } }) }
  if (url.includes('login_with_xbox')) return { ok: true, text: async () => JSON.stringify({ access_token: 'mc', expires_in: 3600 }) }
  if (url.includes('/minecraft/profile')) return { ok: true, text: async () => JSON.stringify({ id: 'uuid-1', name: 'RealPlayer' }) }
  throw new Error('unexpected url ' + url + ' ' + body)
}

const begin = await beginDeviceCode({ fetchImpl: fakeFetch })
assert.equal(begin.userCode, 'CODE')
mode = 'flow'
const account = await completeDeviceCode({ deviceCode: 'dc', interval: 0.01, expiresIn: 10, fetchImpl: fakeFetch })
assert.equal(account.mode, 'official')
assert.equal(account.username, 'RealPlayer')
assert.equal(account.uuid, 'uuid-1')
assert.equal(account.accessToken, 'mc')
assert.equal(account.refreshToken, 'refresh')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zff-auth-'))
const file = path.join(tmp, 'accounts.json')
saveAccount(file, account)
const loaded = loadAccounts(file)
assert.equal(loaded.length, 1)
assert.equal(loaded[0].username, 'RealPlayer')
if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
fs.rmSync(tmp, { recursive: true, force: true })
console.log('official auth OK: device-code/xbox/xsts/minecraft/profile/storage')
