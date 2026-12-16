export function ok(data = null, msg = 'success', status = 200) {
  return Response.json({ code: 0, msg, data }, { status })
}

export function fail(code, msg, status = 400, data = null) {
  return Response.json({ code, msg, data }, { status })
}

export function throwIfError(result, operation = 'database operation') {
  if (result?.error) {
    const error = new Error(`${operation}: ${result.error.message || result.error.code || 'unknown error'}`)
    error.code = result.error.code
    throw error
  }
  return result?.data
}
