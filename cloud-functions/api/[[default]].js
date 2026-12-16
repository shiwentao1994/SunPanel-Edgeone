import { app } from '../../src/app.js'

// Node.js Cloud Functions Handler mode. Hono's Fetch adapter keeps the API routes portable.
export default async function onRequest({ request, env, params }) {
  return app.fetch(request, { ...env, __routeParams: params })
}
