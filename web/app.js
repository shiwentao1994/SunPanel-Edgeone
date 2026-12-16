const $ = (id) => document.getElementById(id)
const state = { groups: [], user: null }
const api = async (path, body = {}) => {
  const response = await fetch(`/api${path}`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.code !== 0) throw new Error(payload.msg || `HTTP ${response.status}`)
  return payload.data
}
function toast(message) {
  const node = $('toast'); node.textContent = message; node.classList.add('show')
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('show'), 2400)
}
function showLogin() { $('login-view').classList.remove('hidden'); $('panel-view').classList.add('hidden'); $('logout').classList.add('hidden'); $('change-password').classList.add('hidden'); $('user-label').textContent = '' }
function showPanel() { $('login-view').classList.add('hidden'); $('panel-view').classList.remove('hidden'); $('logout').classList.remove('hidden'); $('change-password').classList.remove('hidden'); $('user-label').textContent = state.user?.name || '管理员' }
async function refresh() {
  const data = await api('/panel/itemIconGroup/getListWithItems')
  state.groups = data.list || []
  render()
}
function render() {
  const container = $('groups'); container.replaceChildren()
  if (!state.groups.length) { container.innerHTML = '<div class="empty">还没有分组，先创建一个分组吧。</div>'; return }
  for (const group of state.groups) {
    const section = document.createElement('section'); section.className = 'group'
    const head = document.createElement('div'); head.className = 'group-head'
    const title = document.createElement('div'); title.className = 'group-title'
    const symbol = document.createElement('span'); symbol.className = 'group-symbol'; symbol.textContent = (group.title || 'A').slice(0, 1)
    const titleWrap = document.createElement('div'); const h2 = document.createElement('h2'); h2.textContent = group.title
    const desc = document.createElement('div'); desc.className = 'group-desc'; desc.textContent = group.description || `${group.items?.length || 0} 个网站`
    titleWrap.append(h2, desc); title.append(symbol, titleWrap)
    const tools = document.createElement('div'); tools.className = 'group-tools'
    const add = document.createElement('button'); add.className = 'small-button'; add.textContent = '+ 网站'; add.onclick = () => openItemDialog(group.id)
    tools.append(add); head.append(title, tools); section.append(head)
    const items = document.createElement('div'); items.className = 'items'
    for (const item of group.items || []) items.append(makeItem(item))
    if (!group.items?.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = '这个分组还没有网站'; items.append(empty) }
    section.append(items); container.append(section)
  }
}
function makeItem(item) {
  const a = document.createElement('a'); a.className = 'item'; a.href = item.url || '#'; a.target = '_blank'; a.rel = 'noopener noreferrer'
  const icon = document.createElement('span'); icon.className = 'item-icon'
  let iconUrl = ''
  try { iconUrl = JSON.parse(item.iconJson || '{}').src || '' } catch {}
  if (iconUrl) { const img = document.createElement('img'); img.src = iconUrl.startsWith('uploads/') ? `/${iconUrl}` : iconUrl; img.alt = ''; img.onerror = () => { icon.textContent = (item.title || '?').slice(0, 1) }; icon.append(img) }
  else icon.textContent = (item.title || '?').slice(0, 1)
  const info = document.createElement('span'); info.className = 'item-info'
  const name = document.createElement('strong'); name.textContent = item.title
  const detail = document.createElement('small'); detail.textContent = item.description || item.url
  info.append(name, detail)
  const actions = document.createElement('span'); actions.className = 'item-actions'
  const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = '编辑'; edit.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openItemDialog(item.itemIconGroupId, item) }
  const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '删除'; remove.onclick = async (e) => { e.preventDefault(); e.stopPropagation(); if (confirm(`删除「${item.title}」？`)) { await api('/panel/itemIcon/deletes', { ids: [item.id] }); await refresh(); toast('已删除') } }
  actions.append(edit, remove); a.append(icon, info, actions); return a
}
function openItemDialog(groupId, item = null) {
  $('item-id').value = item?.id || ''
  $('item-dialog-title').textContent = item ? '编辑网站' : '添加网站'
  $('item-title').value = item?.title || ''
  $('item-url').value = item?.url || ''
  $('item-description').value = item?.description || ''
  $('item-icon').value = ''
  try { $('item-icon').value = JSON.parse(item?.iconJson || '{}').src || '' } catch {}
  $('item-group').replaceChildren(...state.groups.map(group => { const option = document.createElement('option'); option.value = group.id; option.textContent = group.title; return option }))
  $('item-group').value = String(item?.itemIconGroupId || groupId || state.groups[0]?.id || '')
  $('item-dialog').showModal()
}
$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault(); $('login-error').textContent = ''
  try {
    const data = await api('/login', { username: $('username').value.trim(), password: $('password').value })
    state.user = data.user; showPanel(); await refresh(); $('password').value = ''
  } catch (error) { $('login-error').textContent = error.message }
})
$('logout').onclick = async () => { try { await api('/logout') } catch {} state.user = null; state.groups = []; showLogin() }
$('change-password').onclick = () => {
  $('password-change-error').textContent = ''
  $('current-password').value = ''
  $('new-password').value = ''
  $('confirm-password').value = ''
  $('password-dialog').showModal()
}
$('change-password-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const currentPassword = $('current-password').value
  const newPassword = $('new-password').value
  const confirmPassword = $('confirm-password').value
  const errorNode = $('password-change-error')
  errorNode.textContent = ''
  if (newPassword.length < 8 || newPassword.length > 128) {
    errorNode.textContent = '新密码必须为 8–128 个字符'
    return
  }
  if (newPassword !== confirmPassword) {
    errorNode.textContent = '两次输入的新密码不一致'
    return
  }
  try {
    await api('/system/user/changePassword', { currentPassword, newPassword })
    const loginName = state.user?.username || $('username').value.trim() || 'admin'
    $('password-dialog').close()
    $('username').value = loginName
    $('password').value = ''
    state.user = null
    state.groups = []
    showLogin()
    toast('密码已修改，请使用新密码重新登录')
  } catch (error) {
    errorNode.textContent = error.message
  }
})
$('add-group').onclick = () => { $('group-title').value = ''; $('group-description').value = ''; $('group-dialog').showModal() }
$('add-item').onclick = () => openItemDialog(state.groups[0]?.id)
$('group-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  try { await api('/panel/itemIconGroup/edit', { title: $('group-title').value, description: $('group-description').value }); $('group-dialog').close(); await refresh(); toast('分组已创建') }
  catch (error) { toast(error.message) }
})
$('item-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const id = $('item-id').value
  const iconUrl = $('item-icon').value.trim()
  const body = { title: $('item-title').value, url: $('item-url').value, description: $('item-description').value, itemIconGroupId: Number($('item-group').value), iconJson: JSON.stringify(iconUrl ? { src: iconUrl } : {}) }
  if (id) body.id = Number(id)
  try { await api('/panel/itemIcon/edit', body); $('item-dialog').close(); await refresh(); toast(id ? '已保存修改' : '网站已添加') }
  catch (error) { toast(error.message) }
})
async function boot() {
  try { const info = await api('/system/user/getInfo'); state.user = info.user; showPanel(); await refresh() }
  catch { showLogin() }
}
boot()
