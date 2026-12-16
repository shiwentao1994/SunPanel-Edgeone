import { getStore } from '@edgeone/pages-blob'
import md5 from 'blueimp-md5'
import { getDb, query } from './db.js'
import { readSession } from './auth.js'

const STORE_NAME = 'sunpanel-uploads'
const MAX_INLINE_UPLOAD = 5 * 1024 * 1024 // stay below the documented 6 MB Cloud Functions request/response ceiling
const EXT_TO_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain', '.pdf': 'application/pdf', '.zip': 'application/zip', '.json': 'application/json',
}
const ALLOWED_EXT = new Set(Object.keys(EXT_TO_MIME))

export function getBlobStore() {
  return getStore({ name: STORE_NAME, consistency: 'strong' })
}

export function mimeFromKey(key) {
  const ext = key.slice(key.lastIndexOf('.')).toLowerCase()
  return EXT_TO_MIME[ext] || 'application/octet-stream'
}

function validateKey(key) {
  return /^(?:\d{4}\/\d{1,2}\/\d{1,2}\/[0-9a-f]{32}\.[a-z0-9]{1,10}|icons\/[0-9a-f]{32}\.[a-z0-9]{1,10})$/.test(key)
}

function makeKey(name, ext) {
  const now = new Date()
  const digest = md5(`${name}${Date.now()}${crypto.randomUUID()}`)
  return `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}/${digest}${ext}`
}

function json(data, status = 200) {
  return Response.json(data, { status })
}

async function requireUser(request, env) {
  return await readSession(request, env)
}

export async function handleUploadRequest(request, env) {
  const key = decodeURIComponent(new URL(request.url).pathname.replace(/^\/uploads\//, ''))
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 })
  if (!key || !validateKey(key)) return new Response('Not Found', { status: 404 })
  const data = await getBlobStore().get(key, { type: 'stream', consistency: 'strong' })
  if (data == null) return new Response('Not Found', { status: 404 })
  const headers = new Headers({
    'Content-Type': mimeFromKey(key),
    'Cache-Control': key.startsWith('icons/') ? 'public, max-age=86400' : 'public, max-age=86400, immutable',
    'X-Content-Type-Options': 'nosniff',
  })
  if (!mimeFromKey(key).startsWith('image/')) headers.set('Content-Disposition', 'attachment')
  if (mimeFromKey(key) === 'image/svg+xml') headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
  return new Response(request.method === 'HEAD' ? null : data, { headers })
}

export async function uploadInline(request, env, expectedImage = false) {
  const user = await requireUser(request, env)
  if (!user) return json({ code: 1001, msg: '请先登录', data: null }, 401)
  const form = await request.formData()
  const candidates = expectedImage ? [form.get('imgfile')].filter(Boolean) : form.getAll('files[]').filter(Boolean)
  if (!candidates.length) return json({ code: 1300, msg: '没有选择文件', data: null }, 400)
  const db = getDb(env)
  const store = getBlobStore()
  const succMap = {}
  const errFiles = []
  const output = []
  for (const file of candidates) {
    if (!(file instanceof File)) continue
    const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : ''
    if (!ALLOWED_EXT.has(ext) || (expectedImage && !ext.startsWith('.')) || (expectedImage && !mimeFromKey(`x${ext}`).startsWith('image/'))) {
      errFiles.push(file.name); continue
    }
    if (file.size > MAX_INLINE_UPLOAD) {
      errFiles.push(`${file.name}（超过 5 MiB，请使用直传）`); continue
    }
    const key = makeKey(file.name, ext)
    try {
      await store.set(key, await file.arrayBuffer())
      const src = `./uploads/${key}`
      const { error } = await db.from('file').insert({ src, file_name: file.name, method: 0, ext })
      if (error) throw new Error(error.message)
      const url = `uploads/${key}`
      succMap[file.name] = url
      output.push({ imageUrl: url, etag: null })
    } catch (error) {
      console.error('[file-upload]', error)
      errFiles.push(file.name)
    }
  }
  if (expectedImage) {
    const item = output[0]
    return item ? json({ code: 0, msg: 'success', data: item }) : json({ code: 1300, msg: errFiles[0] || '上传失败', data: null }, 400)
  }
  return json({ code: 0, msg: 'success', data: { succMap, errFiles } })
}

export async function createUploadUrl(request, env) {
  if (!await requireUser(request, env)) return json({ code: 1001, msg: '请先登录', data: null }, 401)
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.slice(0, 180) : ''
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : ''
  if (!name || !ALLOWED_EXT.has(ext)) return json({ code: 1301, msg: '不支持的文件类型', data: null }, 400)
  const key = makeKey(name, ext)
  const contentType = EXT_TO_MIME[ext]
  const { url, expiresAt } = await getBlobStore().createUploadUrl(key, { expireSeconds: 600, contentType })
  return json({ code: 0, msg: 'success', data: { uploadUrl: url, key, imageUrl: `uploads/${key}`, contentType, expiresAt } })
}

export async function completeUpload(request, env) {
  if (!await requireUser(request, env)) return json({ code: 1001, msg: '请先登录', data: null }, 401)
  const body = await request.json().catch(() => null)
  const key = typeof body?.key === 'string' ? body.key : ''
  const name = typeof body?.name === 'string' ? body.name.slice(0, 180) : key.split('/').pop() || 'upload'
  if (!validateKey(key)) return json({ code: 1300, msg: '非法文件 Key', data: null }, 400)
  const store = getBlobStore()
  const blob = await store.get(key, { type: 'stream', consistency: 'strong' })
  if (blob == null) return json({ code: 1300, msg: '文件尚未上传成功', data: null }, 400)
  const ext = key.slice(key.lastIndexOf('.')).toLowerCase()
  const db = getDb(env)
  const { error } = await db.from('file').upsert({ src: `./uploads/${key}`, file_name: name, method: 0, ext }, { onConflict: 'src' })
  if (error) throw new Error(`保存文件记录失败：${error.message}`)
  return json({ code: 0, msg: 'success', data: { imageUrl: `uploads/${key}` } })
}

export async function listFiles(request, env) {
  if (!await requireUser(request, env)) return json({ code: 1001, msg: '请先登录', data: null }, 401)
  const { data, error } = await getDb(env).from('file').select('id,src,file_name,ext,created_at,updated_at').is('deleted_at', null).order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return json({ code: 0, msg: 'success', data: { list: (data || []).map(row => ({ id: Number(row.id), src: row.src.replace(/^\.\//, ''), path: row.src, fileName: row.file_name, ext: row.ext, createTime: row.created_at, updateTime: row.updated_at })), total: data?.length || 0 } })
}

export async function deleteFiles(request, env) {
  if (!await requireUser(request, env)) return json({ code: 1001, msg: '请先登录', data: null }, 401)
  const body = await request.json().catch(() => null)
  const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isSafeInteger).slice(0, 100) : []
  if (!ids.length) return json({ code: 1400, msg: '缺少有效文件 ID', data: null }, 400)
  const db = getDb(env)
  const { data, error } = await db.from('file').select('id,src').in('id', ids).is('deleted_at', null)
  if (error) throw new Error(error.message)
  for (const row of data || []) {
    const key = row.src.replace(/^\.\/(uploads\/)?/, '')
    if (validateKey(key)) await getBlobStore().delete(key)
  }
  const { error: updateError } = await db.from('file').update({ deleted_at: new Date().toISOString() }).in('id', ids).is('deleted_at', null)
  if (updateError) throw new Error(updateError.message)
  return json({ code: 0, msg: 'success', data: null })
}
