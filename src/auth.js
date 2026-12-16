import { SignJWT, jwtVerify } from 'jose'
import md5 from 'blueimp-md5'
import { getDb, getSetting, query, setSetting } from './db.js'

const COOKIE_NAME = 'sunpanel_session'
const TOKEN_TTL_SECONDS = 72 * 60 * 60
const encoder = new TextEncoder()

export function tripleMd5(password) {
  return md5(md5(md5(String(password))))
}

function b64(bytes) {
  return Buffer.from(bytes).toString('base64')
}

function fromB64(value) {
  return new Uint8Array(Buffer.from(value, 'base64'))
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('')
}

async function derivePassword(password, pepper, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(`${pepper}${password}`), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256,
  ))
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function verifyPassword(password, stored, pepper = '') {
  if (/^[0-9a-f]{32}$/.test(stored || '')) {
    return { ok: safeEqual(tripleMd5(password), stored), legacy: true }
  }
  const m = /^pbkdf2\$sha256\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)\$([0-9a-f]{8})$/.exec(stored || '')
  if (!m) return { ok: false, legacy: false }
  if (!pepper) return { ok: false, error: 'PASSWORD_PEPPER_MISSING' }
  if ((await sha256Hex(pepper)).slice(0, 8) !== m[4]) return { ok: false, error: 'PASSWORD_PEPPER_MISMATCH' }
  const actual = await derivePassword(password, pepper, fromB64(m[2]), Number(m[1]))
  return { ok: safeEqual(b64(actual), m[3]), legacy: false }
}

export function resolvePasswordIterations(value) {
  const parsed = Number(value ?? 600000)
  if (!Number.isFinite(parsed) || parsed <= 0) return 600000
  return Math.min(1_000_000, Math.max(600_000, Math.floor(parsed)))
}

export async function hashPassword(password, pepper, iterations = 600000) {
  if (!pepper) return tripleMd5(password)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derivePassword(password, pepper, salt, iterations)
  return `pbkdf2$sha256$${iterations}$${b64(salt)}$${b64(hash)}$${(await sha256Hex(pepper)).slice(0, 8)}`
}

function cookieValue(header, name) {
  for (const part of (header || '').split(';')) {
    const idx = part.indexOf('=')
    if (idx > 0 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return null
}

export function setSessionCookie(headers, token, maxAge = TOKEN_TTL_SECONDS) {
  headers.append('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`)
}

export function clearSessionCookie(headers) {
  headers.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`)
}

export async function signSession(env, epoch = 1) {
  if (!env.JWT_SECRET || !env.JWT_SECRET.trim()) throw new Error('JWT_SECRET 未配置')
  return new SignJWT({ uid: 1, role: 1, epoch })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(encoder.encode(env.JWT_SECRET))
}

export async function readSession(request, env) {
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ')
    ? auth.slice(7)
    : request.headers.get('token') || cookieValue(request.headers.get('cookie'), COOKIE_NAME)
  if (!token || !env.JWT_SECRET) return null
  try {
    const { payload } = await jwtVerify(token, encoder.encode(env.JWT_SECRET))
    if (Number(payload.uid) !== 1 || typeof payload.epoch !== 'number') return null
    const db = getDb(env)
    const current = Number((await getSetting(db, 'auth_epoch')) || '1')
    if (payload.epoch !== current) return null
    return { id: 1, role: 1, epoch: current }
  } catch {
    return null
  }
}

export async function requireSession(c, next) {
  const session = await readSession(c.req.raw, c.env)
  if (!session) return c.json({ code: 1001, msg: '请先登录', data: null }, 401)
  c.set('session', session)
  await next()
}

export function csrfGuard(c) {
  const origin = c.req.header('origin')
  if (!origin) return true // CLI token clients may omit Origin; cookie-only browsers include it.
  try {
    return new URL(origin).host === new URL(c.req.url).host
  } catch {
    return false
  }
}

export async function loginWithPassword(env, username, password, ip) {
  const db = getDb(env)
  const { data: row, error } = await db.from('login_attempt').select('fail_count,window_start').eq('ip', ip).maybeSingle()
  if (error) throw new Error(`读取登录限流失败：${error.message}`)
  const now = Math.floor(Date.now() / 1000)
  if (row && row.window_start > now - 600 && row.fail_count >= 5) return { limited: true }

  const [storedUser, storedPassword] = await Promise.all([
    getSetting(db, 'admin_username'), getSetting(db, 'admin_password'),
  ])
  const validUser = (storedUser || 'admin') === username
  const check = await verifyPassword(password, storedPassword || '579646aad11fae4dd295812fb4526245', env.PASSWORD_PEPPER || '')
  if (!validUser || !check.ok) {
    const { error: rateError } = await db.rpc('sp_login_attempt_fail', {
      p_ip: ip, p_now: now, p_cutoff: now - 600,
    })
    if (rateError) throw new Error(`写入登录限流失败：${rateError.message}`)
    return { ok: false, passwordError: check.error || null }
  }

  await query(db.from('login_attempt').delete().eq('ip', ip), 'clear login rate limit')
  if (check.legacy && env.PASSWORD_PEPPER) {
    await setSetting(db, 'admin_password', await hashPassword(password, env.PASSWORD_PEPPER, resolvePasswordIterations(env.PASSWORD_PBKDF2_ITERATIONS)))
  }
  return { ok: true, db }
}

export async function changeAdminPassword(env, password) {
  const db = getDb(env)
  await setSetting(db, 'admin_password', await hashPassword(password, env.PASSWORD_PEPPER || '', resolvePasswordIterations(env.PASSWORD_PBKDF2_ITERATIONS)))
  const nextEpoch = Number((await getSetting(db, 'auth_epoch')) || '1') + 1
  await setSetting(db, 'auth_epoch', nextEpoch)
}
