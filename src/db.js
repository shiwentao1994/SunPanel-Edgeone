import { createClient } from '@edgeone/makers-pg'

export function getDb(env) {
  const url = env.MY_PG_URL
  const secret = env.MY_PG_SECRET_KEY
  if (!url || !secret) throw new Error('Makers PostgreSQL 未绑定：请配置 MY_PG_URL 和 MY_PG_SECRET_KEY')
  return createClient(url, secret)
}

export async function query(builder, operation = 'database query') {
  const { data, error } = await builder
  if (error) {
    const err = new Error(`${operation}: ${error.message || error.code || 'unknown error'}`)
    err.code = error.code
    throw err
  }
  return data
}

export async function getSetting(db, name) {
  const data = await query(
    db.from('system_setting').select('config_value').eq('config_name', name).maybeSingle(),
    `read setting ${name}`,
  )
  return data?.config_value ?? null
}

export async function setSetting(db, name, value) {
  await query(
    db.from('system_setting').upsert({ config_name: name, config_value: String(value ?? '') }),
    `write setting ${name}`,
  )
}
