// Deck Builder 的 app/api/columba-profile/route.ts。只转发一次按 ID 下载的请求。
// 同步 ID 也能用于修改配置，不能放进 URL、日志、响应或缓存。
const endpoint = 'https://www.resonance-columba.com/api/sync-player-config'
const fields = [
  'maxLot', 'tradeLevel', 'prestige', 'roles', 'excludedCities', 'events',
  'allExchangesBuyMorePercent', 'productsBuyMorePercent', 'productUnlockStatus',
  'onegraph', 'bargain', 'returnBargain',
]

function reply(status: number, payload: unknown = {}) {
  return Response.json(payload, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

// 同时限制分块传输和解压后的响应。
async function readJson(message: Request | Response, limit: number) {
  if (!message.body || Number(message.headers.get('content-length')) > limit) throw new Error()
  const reader = message.body.getReader()
  const bytes = new Uint8Array(limit)
  let length = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value.length > limit - length) {
      await reader.cancel()
      throw new Error()
    }
    bytes.set(value, length)
    length += value.length
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
}

export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  const origin = request.headers.get('origin')
  const host = request.headers.get('host') || new URL(request.url).host
  if ((site && site !== 'same-origin') ||
      (origin && origin !== 'https://' + host && origin !== 'http://' + host)) return reply(403)
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply(415)
  const body = await readJson(request, 128).catch(() => null)
  if (typeof body?.id !== 'string' || !/^[A-Za-z0-9_-]{21}$/.test(body.id) ||
      Object.keys(body).length !== 1) return reply(400)

  const signal = AbortSignal.timeout(10000)
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get', id: body.id }),
      redirect: 'error', cache: 'no-store', credentials: 'omit', signal,
    })
    if (upstream.status === 404) return reply(404, { error: 'not_found' })
    if (upstream.status === 429) return reply(429)
    if (!upstream.ok) return reply(502)
    const data = (await readJson(upstream, 256 * 1024))?.data
    if (data === null) return reply(404, { error: 'not_found' })
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reply(502)
    return reply(200, { data: Object.fromEntries(fields.filter(key => Object.hasOwn(data, key)).map(key => [key, data[key]])) })
  } catch {
    return reply(signal.aborted ? 504 : 502)
  }
}
