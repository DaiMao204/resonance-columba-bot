const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

const script = buildSync({
  entryPoints: [path.resolve(__dirname, '../tools/trade-profile/columba-api.ts')],
  platform: 'node', format: 'cjs', bundle: true, write: false,
}).outputFiles[0].text
function relay(fetch) {
  const entry = { exports: {} }
  new Function('module', 'exports', 'fetch', script)(entry, entry.exports, fetch)
  return entry.exports.POST
}
const id = 'test-000000000000000_'
const origin = 'https://deck.example'
function request(body, headers) {
  return new Request(origin + '/api/columba-profile', {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('下载只接受本站 JSON 单个同步 ID，不接受写入、其他地址或过长输入', async () => {
  let count = 0
  const handle = relay(() => count++)
  for (const payload of [{ id: 1 }, {}, { id: id + 'a' }, { id: id.slice(1) }, { id: '/'.repeat(21) },
    { id, action: 'set' }, { id, url: origin }, 'not json', ' '.repeat(129) + JSON.stringify({ id })]) {
    assert.equal((await handle(request(payload))).status, 400)
  }
  assert.equal((await handle(request({ id }, { origin: 'https://other.example' }))).status, 403)
  assert.equal((await handle(request({ id }, { 'sec-fetch-site': 'cross-site' }))).status, 403)
  assert.equal((await handle(request({ id }, { 'content-type': 'text/plain' }))).status, 415)
  assert.equal(count, 0)
})

test('只请求科伦巴 get，隔离身份、Cookie、缓存和重定向', async () => {
  const config = { maxLot: 500, productUnlockStatus: {}, roles: {}, tradeLevel: 25 }
  const calls = []
  const handle = relay(async (url, options) => {
    calls.push({ url, options })
    return Response.json({ data: { ...config, nanoid: id, uid: 'secret', log: 'private' }, meta: id })
  })
  const result = await handle(request({ id }, { cookie: 'private', authorization: 'private' }))
  assert.equal(calls.length, 1)
  const { url, options } = calls[0]
  assert.equal(url, 'https://www.resonance-columba.com/api/sync-player-config')
  assert.deepEqual(JSON.parse(options.body), { action: 'get', id })
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.cache, 'no-store')
  assert.deepEqual(options.headers, { 'Content-Type': 'application/json' })
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(result.status, 200)
  assert.match(result.headers.get('cache-control'), /no-store/)
  assert.deepEqual(await result.json(), { data: config })
})

test('未找到、限流、异常和超大响应不会透传上游错误或身份信息', async () => {
  for (const [upstream, status] of [
    [Response.json({ data: null }), 404], [new Response(id, { status: 404 }), 404],
    [new Response(id, { status: 429 }), 429], [new Response(id, { status: 500 }), 502],
    [new Response(id), 502], [Response.json({ data: [] }), 502],
    [Response.json({ data: { text: id.repeat(13000) } }), 502], [null, 502],
  ]) {
    const handle = relay(async () => { if (!upstream) throw Error(id); return upstream })
    const result = await handle(request({ id }))
    assert.equal(result.status, status)
    assert.match(result.headers.get('cache-control'), /no-store/)
    assert.deepEqual(await result.json(), status === 404 ? { error: 'not_found' } : {})
  }
})
