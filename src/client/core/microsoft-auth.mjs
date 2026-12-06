/**
 * Microsoft/Xbox/Minecraft device-code login for official accounts.
 *
 * Interactive flow: beginDeviceCode() prints a URL/code, completeDeviceCode()
 * polls until the user signs in, then exchanges Xbox/XSTS for a Minecraft token.
 * Tokens are returned to the caller; this module never logs them.
 */
import fs from 'node:fs'
import path from 'node:path'

const CLIENT_ID = process.env.ZFF_MSA_CLIENT_ID || '00000000402b5328'
const SCOPE = 'XboxLive.signin offline_access'
const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'

async function postJson (fetchImpl, url, body, headers = {}) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* text */ }
  if (!res.ok) {
    const e = new Error(json?.error_description || json?.error || `http_${res.status}`)
    e.code = json?.error || `http_${res.status}`
    e.status = res.status
    e.body = json
    throw e
  }
  return json
}

export async function beginDeviceCode ({ fetchImpl = globalThis.fetch } = {}) {
  const json = await postJson(fetchImpl, DEVICE_CODE_URL, { client_id: CLIENT_ID, scope: SCOPE })
  return {
    deviceCode: json.device_code,
    userCode: json.user_code,
    verificationUri: json.verification_uri,
    expiresIn: json.expires_in,
    interval: json.interval || 5,
    message: json.message,
  }
}

export async function completeDeviceCode ({ deviceCode, interval = 5, expiresIn = 900, fetchImpl = globalThis.fetch, onTick = null } = {}) {
  const deadline = Date.now() + expiresIn * 1000
  let waitMs = Math.max(1, interval) * 1000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, waitMs))
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: deviceCode,
      }),
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* text */ }
    if (json?.error === 'authorization_pending') { onTick?.('pending'); continue }
    if (json?.error === 'slow_down') { waitMs += 5000; onTick?.('slow_down'); continue }
    if (!res.ok) {
      const e = new Error(json?.error_description || json?.error || `http_${res.status}`)
      e.code = json?.error || `http_${res.status}`
      throw e
    }
    onTick?.('token')
    return await exchangeMinecraft(json, fetchImpl)
  }
  const e = new Error('device_code_expired')
  e.code = 'device_code_expired'
  throw e
}

async function exchangeMinecraft (ms, fetchImpl) {
  const xbl = await postJson(fetchImpl, XBL_URL, {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${ms.access_token}` },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  })
  const xsts = await postJson(fetchImpl, XSTS_URL, {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT',
  })
  const identity = `XBL3.0 x=${xsts.DisplayClaims.xui[0].uhs};${xsts.Token}`
  const mc = await postJson(fetchImpl, MC_LOGIN_URL, { identityToken: identity })
  const profileRes = await fetchImpl(MC_PROFILE_URL, {
    headers: { authorization: `Bearer ${mc.access_token}`, accept: 'application/json' },
  })
  const profileText = await profileRes.text()
  let profile = null
  try { profile = profileText ? JSON.parse(profileText) : null } catch { /* text */ }
  if (!profileRes.ok || !profile?.id) {
    const e = new Error('minecraft_profile_unavailable')
    e.code = 'minecraft_profile_unavailable'
    throw e
  }
  return {
    mode: 'official',
    username: profile.name,
    uuid: profile.id,
    accessToken: mc.access_token,
    refreshToken: ms.refresh_token || null,
    expiresAt: Date.now() + (Number(mc.expires_in) || 0) * 1000,
  }
}

export function saveAccount (file, account) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let list = []
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* new */ }
  if (!Array.isArray(list)) list = []
  list = list.filter((a) => a.uuid !== account.uuid)
  list.push(account)
  fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  return { ok: true, accounts: list.map((a) => ({ username: a.username, uuid: a.uuid, mode: a.mode })) }
}

export function loadAccounts (file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) || [] } catch { return [] }
}
