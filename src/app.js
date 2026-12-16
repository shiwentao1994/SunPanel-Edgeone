import { Hono } from 'hono'
import { getDb, getSetting, query, setSetting } from './db.js'
import { changeAdminPassword, clearSessionCookie, csrfGuard, loginWithPassword, readSession, requireSession, setSessionCookie, signSession, verifyPassword } from './auth.js'
import { completeUpload, createUploadUrl, deleteFiles, listFiles, uploadInline } from './files.js'

export const app = new Hono()
const DEFAULT_GROUP_ICON = 'material-symbols:ad-group-outline'

function success(c, data = null, msg = 'success') { return c.json({ code: 0, msg, data }) }
function error(c, code, msg, status = 400, data = null) { return c.json({ code, msg, data }, status) }
function bodyLimit(max = 1024 * 1024) {
  return async (c, next) => {
    const raw = c.req.raw
    const declared = c.req.header('content-length')
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > max))
      return error(c, 1400, '请求体超过限制', 413)
    if (raw.method !== 'GET' && raw.method !== 'HEAD') {
      const bytes = await raw.clone().arrayBuffer()
      if (bytes.byteLength > max) return error(c, 1400, '请求体超过限制', 413)
      const headers = new Headers(raw.headers)
      c.req.raw = new Request(raw.url, { method: raw.method, headers, body: bytes })
    }
    await next()
  }
}
async function guardWrite(c, next) {
  if (!csrfGuard(c)) return error(c, 1403, '跨站请求已拒绝', 403)
  await requireSession(c, next)
}
async function loadGroups(db) {
  let groups = await query(db.from('item_icon_group').select('*').is('deleted_at', null).order('sort').order('created_at'), 'load groups')
  if (!groups?.length) {
    const created = await query(db.from('item_icon_group').insert({ icon: DEFAULT_GROUP_ICON, title: 'APP', description: '', sort: 0 }).select('*').single(), 'create default group')
    groups = [created]
  }
  return groups || []
}
function mapItem(row) {
  return {
    id: Number(row.id), iconJson: row.icon_json || '', title: row.title || '', url: row.url || '', lanUrl: row.lan_url || '',
    description: row.description || '', openMethod: row.open_method || 0, sort: row.sort || 0,
    itemIconGroupId: Number(row.item_icon_group_id), onlyName: row.only_name || '',
    createTime: row.created_at, updateTime: row.updated_at,
  }
}
function mapGroup(row, items = []) {
  return {
    id: Number(row.id), icon: row.icon || DEFAULT_GROUP_ICON, title: row.title || '', description: row.description || '',
    sort: row.sort || 0, cardStyle: row.card_style ?? -1, textColor: row.text_color || '',
    hideDescription: row.hide_description || 0, onlyName: row.only_name || '',
    createTime: row.created_at, updateTime: row.updated_at, items,
  }
}

app.get('/api/health', c => success(c, { service: 'SunPanel-Edgeone', runtime: 'EdgeOne Makers Node.js Cloud Functions' }))

app.post('/api/login', bodyLimit(64 * 1024), async c => {
  const body = await c.req.json().catch(() => null)
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) return error(c, 1400, '请输入用户名和密码')
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'unknown'
  if (!c.env.JWT_SECRET?.trim()) return error(c, 1403, '服务端未配置 JWT_SECRET', 503)
  const result = await loginWithPassword(c.env, username, password, ip)
  if (result.limited) return error(c, 1002, '登录失败次数过多，请 10 分钟后再试', 429)
  if (!result.ok) {
    if (result.passwordError) return error(c, 1009, result.passwordError === 'PASSWORD_PEPPER_MISSING' ? '服务端缺少 PASSWORD_PEPPER' : 'PASSWORD_PEPPER 与当前密码哈希不匹配', 503)
    return error(c, 1001, '用户名或密码错误', 401)
  }
  const epoch = Number((await getSetting(result.db, 'auth_epoch')) || '1')
  const token = await signSession(c.env, epoch)
  const headers = new Headers()
  setSessionCookie(headers, token)
  return new Response(JSON.stringify({ code: 0, msg: 'success', data: { user: { id: 1, username, name: (await getSetting(result.db, 'admin_name')) || username, role: 1 } } }), { headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' } })
})

app.post('/api/logout', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  if (body?.allDevices) {
    const db = getDb(c.env)
    const epoch = Number((await getSetting(db, 'auth_epoch')) || '1') + 1
    await setSetting(db, 'auth_epoch', epoch)
  }
  const headers = new Headers()
  clearSessionCookie(headers)
  return new Response(JSON.stringify({ code: 0, msg: 'success', data: null }), { headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' } })
})

app.post('/api/panel/itemIconGroup/getList', guardWrite, async c => {
  const groups = await loadGroups(getDb(c.env))
  return success(c, { list: groups.map(x => mapGroup(x)), total: groups.length })
})

app.post('/api/panel/itemIconGroup/getListWithItems', guardWrite, async c => {
  const db = getDb(c.env)
  const [groups, items] = await Promise.all([
    loadGroups(db),
    query(db.from('item_icon').select('*').is('deleted_at', null).order('sort').order('created_at'), 'load panel items'),
  ])
  const byGroup = new Map()
  for (const item of items || []) {
    const key = Number(item.item_icon_group_id)
    if (!byGroup.has(key)) byGroup.set(key, [])
    byGroup.get(key).push(mapItem(item))
  }
  const list = groups.map(group => mapGroup(group, byGroup.get(Number(group.id)) || []))
  return success(c, { list, total: list.length })
})

app.post('/api/panel/itemIconGroup/edit', guardWrite, bodyLimit(64 * 1024), async c => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body.title !== 'string' || !body.title.trim()) return error(c, 1400, '分组名称不能为空')
  const db = getDb(c.env)
  const row = {
    icon: body.icon || DEFAULT_GROUP_ICON, title: body.title.trim().slice(0, 80), description: String(body.description || '').slice(0, 500),
    sort: Number.isFinite(Number(body.sort)) ? Number(body.sort) : 0,
    card_style: [-1, 0, 1].includes(Number(body.cardStyle)) ? Number(body.cardStyle) : -1,
    text_color: String(body.textColor || ''), hide_description: body.hideDescription === 1 ? 1 : 0,
    only_name: String(body.onlyName || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20),
  }
  const saved = body.id
    ? await query(db.from('item_icon_group').update(row).eq('id', Number(body.id)).is('deleted_at', null).select('*').single(), 'update group')
    : await query(db.from('item_icon_group').insert(row).select('*').single(), 'create group')
  return success(c, mapGroup(saved))
})

app.post('/api/panel/itemIconGroup/saveSort', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const rows = Array.isArray(body?.sortItems) ? body.sortItems : []
  if (!rows.length || rows.length > 1000) return error(c, 1400, '排序数据无效')
  const { error: dbError } = await getDb(c.env).rpc('sp_save_group_sort', { p_items: rows })
  if (dbError) throw new Error(dbError.message)
  return success(c)
})

app.post('/api/panel/itemIconGroup/deletes', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isSafeInteger).slice(0, 500) : []
  if (!ids.length) return error(c, 1400, '请选择要删除的分组')
  const db = getDb(c.env)
  const activeGroups = await query(db.from('item_icon_group').select('id').is('deleted_at', null), 'count groups')
  if (ids.length >= (activeGroups?.length || 0)) return error(c, 1201, '至少保留一个分组')
  const { error: dbError } = await db.rpc('sp_delete_groups', { p_ids: ids })
  if (dbError) throw new Error(dbError.message)
  return success(c)
})

app.post('/api/panel/itemIcon/getListByGroupId', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const groupId = Number(body?.itemIconGroupId ?? body?.groupId)
  if (!Number.isSafeInteger(groupId)) return error(c, 1400, '分组 ID 无效')
  const rows = await query(getDb(c.env).from('item_icon').select('*').eq('item_icon_group_id', groupId).is('deleted_at', null).order('sort').order('created_at'), 'load items')
  const list = (rows || []).map(mapItem)
  return success(c, { list, total: list.length })
})

app.post('/api/panel/itemIcon/edit', guardWrite, bodyLimit(64 * 1024), async c => {
  const body = await c.req.json().catch(() => null)
  if (!body || !String(body.title || '').trim()) return error(c, 1400, '项目名称不能为空')
  const row = {
    icon_json: typeof body.iconJson === 'string' ? body.iconJson : JSON.stringify(body.icon || {}),
    title: String(body.title).trim().slice(0, 120), url: String(body.url || '').slice(0, 2048),
    lan_url: String(body.lanUrl || '').slice(0, 2048), description: String(body.description || '').slice(0, 500),
    open_method: Number(body.openMethod) === 1 ? 1 : 0, item_icon_group_id: Number(body.itemIconGroupId || 0),
    only_name: String(body.onlyName || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40),
  }
  const db = getDb(c.env)
  const saved = body.id
    ? await query(db.from('item_icon').update(row).eq('id', Number(body.id)).is('deleted_at', null).select('*').single(), 'update item')
    : await query(db.from('item_icon').insert(row).select('*').single(), 'create item')
  return success(c, mapItem(saved))
})

app.post('/api/panel/itemIcon/addMultiple', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const input = Array.isArray(body?.list) ? body.list : []
  if (!input.length || input.length > 1000) return error(c, 1400, '批量数据无效')
  const rows = input.map(item => ({
    icon_json: typeof item.iconJson === 'string' ? item.iconJson : JSON.stringify(item.icon || {}),
    title: String(item.title || '').slice(0, 120), url: String(item.url || '').slice(0, 2048),
    lan_url: String(item.lanUrl || '').slice(0, 2048), description: String(item.description || '').slice(0, 500),
    open_method: Number(item.openMethod) === 1 ? 1 : 0, sort: Number(item.sort) || 9999,
    item_icon_group_id: Number(item.itemIconGroupId || 0), only_name: String(item.onlyName || '').slice(0, 40),
  }))
  await query(getDb(c.env).from('item_icon').insert(rows).select('id'), 'bulk insert items')
  return success(c, { count: rows.length })
})

app.post('/api/panel/itemIcon/saveSort', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const rows = Array.isArray(body?.sortItems) ? body.sortItems : []
  if (!rows.length || rows.length > 1000) return error(c, 1400, '排序数据无效')
  const { error: dbError } = await getDb(c.env).rpc('sp_save_item_sort', { p_items: rows, p_group_id: Number(body.groupId || body.itemIconGroupId || 0) })
  if (dbError) throw new Error(dbError.message)
  return success(c)
})

app.post('/api/panel/itemIcon/deletes', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isSafeInteger).slice(0, 500) : []
  if (!ids.length) return error(c, 1400, '请选择要删除的项目')
  const { error: dbError } = await getDb(c.env).from('item_icon').update({ deleted_at: new Date().toISOString() }).in('id', ids).is('deleted_at', null)
  if (dbError) throw new Error(dbError.message)
  return success(c)
})

app.post('/api/panel/userConfig/get', guardWrite, async c => {
  const row = await query(getDb(c.env).from('user_config').select('*').eq('id', 1).maybeSingle(), 'load user config')
  let panel = {}, searchEngine = {}
  try { panel = JSON.parse(row?.panel_json || '{}') } catch {}
  try { searchEngine = JSON.parse(row?.search_engine_json || '{}') } catch {}
  return success(c, { panel, searchEngine })
})
app.post('/api/panel/userConfig/set', guardWrite, bodyLimit(1024 * 1024), async c => {
  const body = await c.req.json().catch(() => null)
  if (!body || (!body.panel && !body.searchEngine)) return error(c, 1400, '配置为空')
  const db = getDb(c.env)
  const current = await query(db.from('user_config').select('panel_json,search_engine_json').eq('id', 1).maybeSingle(), 'read config')
  await query(db.from('user_config').upsert({ id: 1, panel_json: body.panel ? JSON.stringify(body.panel) : (current?.panel_json || '{}'), search_engine_json: body.searchEngine ? JSON.stringify(body.searchEngine) : (current?.search_engine_json || '{}'), updated_at: new Date().toISOString() }), 'save config')
  return success(c)
})

app.post('/api/system/user/getAuthInfo', guardWrite, async c => {
  const db = getDb(c.env)
  const [username, name, headImage] = await Promise.all([getSetting(db, 'admin_username'), getSetting(db, 'admin_name'), getSetting(db, 'admin_head_image')])
  const user = { id: 1, username: username || 'admin', name: name || 'admin', headImage: headImage || '', role: 1 }
  return success(c, { user, visitMode: 0 })
})

app.post('/api/system/user/getInfo', guardWrite, async c => {
  const db = getDb(c.env)
  const [name, headImage, username] = await Promise.all([getSetting(db, 'admin_name'), getSetting(db, 'admin_head_image'), getSetting(db, 'admin_username')])
  return success(c, { userId: 1, id: 1, user: { id: 1, username: username || 'admin', name: name || 'admin', headImage: headImage || '', role: 1 }, headImage: headImage || '', name: name || 'admin', role: 1 })
})
app.post('/api/system/user/changePassword', guardWrite, bodyLimit(64 * 1024), async c => {
  const body = await c.req.json().catch(() => null)
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : ''
  if (!currentPassword || currentPassword.length > 128 || newPassword.length < 8 || newPassword.length > 128)
    return error(c, 1400, '密码长度无效：新密码必须为 8–128 个字符')
  if (currentPassword === newPassword) return error(c, 1400, '新密码不能与当前密码相同')
  const pepper = c.env.PASSWORD_PEPPER?.trim()
  if (!pepper) return error(c, 1403, '服务端尚未配置 PASSWORD_PEPPER，请先在 EdgeOne 环境变量中配置', 503)
  const db = getDb(c.env)
  const storedPassword = (await getSetting(db, 'admin_password')) || '579646aad11fae4dd295812fb4526245'
  const check = await verifyPassword(currentPassword, storedPassword, pepper)
  if (!check.ok) return error(c, 1001, '当前密码不正确', 401)
  await changeAdminPassword(c.env, newPassword)
  const headers = new Headers()
  clearSessionCookie(headers)
  return new Response(JSON.stringify({ code: 0, msg: 'success', data: null }), { headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' } })
})

app.post('/api/system/user/setInfo', guardWrite, async c => {
  const body = await c.req.json().catch(() => null)
  if (!body) return error(c, 1400, '参数无效')
  const db = getDb(c.env)
  if (typeof body.name === 'string') await setSetting(db, 'admin_name', body.name.slice(0, 80))
  if (typeof body.headImage === 'string') await setSetting(db, 'admin_head_image', body.headImage.slice(0, 2048))
  return success(c)
})
app.post('/api/system/setting/getCustomCode', guardWrite, async c => {
  const db = getDb(c.env)
  const [customCss, customJs] = await Promise.all([getSetting(db, 'custom_css'), getSetting(db, 'custom_js')])
  return success(c, { customCss: customCss || '', customJs: customJs || '' })
})

app.post('/api/system/file/uploadImg', guardWrite, async c => uploadInline(c.req.raw, c.env, true))
app.post('/api/system/file/uploadFiles', guardWrite, async c => uploadInline(c.req.raw, c.env, false))
app.post('/api/system/file/getList', guardWrite, async c => listFiles(c.req.raw, c.env))
app.post('/api/system/file/deletes', guardWrite, async c => deleteFiles(c.req.raw, c.env))
app.post('/api/system/file/createUploadUrl', guardWrite, async c => createUploadUrl(c.req.raw, c.env))
app.post('/api/system/file/completeUpload', guardWrite, async c => completeUpload(c.req.raw, c.env))

app.notFound(c => c.req.path.startsWith('/api/') ? error(c, 404, 'API 不存在', 404) : c.text('Not Found', 404))
app.onError((err, c) => {
  console.error('[SunPanel-Edgeone]', err)
  return error(c, 1200, '服务器内部错误', 500)
})
