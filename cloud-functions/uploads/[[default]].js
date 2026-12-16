import { handleUploadRequest } from '../../src/files.js'

export default async function onRequest({ request, env }) {
  return handleUploadRequest(request, env)
}
