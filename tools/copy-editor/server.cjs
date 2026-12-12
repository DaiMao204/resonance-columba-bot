// Local only. The browser sends entry IDs and plain text, never paths or commands.
const { createServer } = require('node:http')
const { randomBytes } = require('node:crypto')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createStore } = require('./store.cjs')

async function start(store = createStore()) {
  const secret = randomBytes(24).toString('base64url')
  const assets = new Map([
    ['/rules.js', ['rules.js', 'text/javascript']],
    ['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']], ['/style.css', ['style.css', 'text/css']],
  ])
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    try {
      const host = '127.0.0.1:' + server.address().port
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) {
        return reply(403, { error: '只能从本机编辑器访问。' })
      }
      if (req.method === 'GET' && assets.has(req.url)) {
        const [name, type] = assets.get(req.url)
        const data = readFileSync(path.join(__dirname, name))
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        return res.end(data)
      }
      if (req.headers['x-copy-session'] !== secret) return reply(403, { error: '请从启动窗口重新打开文案编辑器。' })
      if (req.method === 'GET' && req.url === '/api/entries') return reply(200, store.list())
      if (req.method !== 'POST' || !['/api/save', '/api/undo'].includes(req.url)) return reply(404, { error: '未找到操作。' })
      if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') {
        return reply(403, { error: '只接受本机编辑器的修改。' })
      }
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        body += part
        if (body.length > 1_000_000) return reply(413, { error: '改动太多，请分批保存。' })
      }
      reply(200, await store.write(JSON.parse(body), req.url === '/api/undo'))
    } catch (error) {
      reply(400, { error: error.message })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/#' + secret }
}

if (require.main === module) {
  start().then(({ url }) => {
    console.log('跑商文案编辑器已打开。关闭此窗口或按 Ctrl+C 即可退出。')
    console.log('浏览器没打开时，请把下方本机地址完整复制到浏览器。')
    console.log(url)
    if (process.argv.includes('--open')) {
      const opener = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
        : process.platform === 'darwin' ? ['open'] : ['xdg-open']
      const child = spawn(opener[0], [...opener.slice(1), url], { stdio: 'ignore', windowsHide: true })
      child.on('error', () => console.warn('请手动打开上面的地址。'))
      child.unref()
    }
  }).catch(err => { console.error(err.message); process.exitCode = 1 })
}
module.exports = { start }
