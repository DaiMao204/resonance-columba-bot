const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createStore, scanners, generated } = require('../tools/copy-editor/store.cjs')
const { start } = require('../tools/copy-editor/server.cjs')
const root = path.resolve(__dirname, '..')

// Start from real files, including the browser bundler. Never save to the checkout.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(root, '.copy-editor-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const local = file => path.join(dir, file)
  for (const file of ['src', 'tools/trade-profile', generated]) {
    fs.cpSync(path.join(root, file), local(file), { recursive: true })
  }
  const read = file => fs.readFileSync(local(file), 'utf8')
  const sources = () => [...Object.keys(scanners), generated].map(read)
  const store = createStore(dir, require(local('tools/trade-profile/build.cjs')).renderPage)
  return { dir, store, read, local, sources }
}

function estimate(entries) {
  return entries.find(row => row.title === '保存档案后试算' && row.locks.includes('{仓容}') && row.locks.includes('{路线}'))
}

test('多条修改同步到本地网页，关闭重开后可撤销，逐字恢复原文件', async t => {
  const { dir, store, read, sources } = fixture(t)
  const original = sources()
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const changes = [reply, entries.find(row => row.title === '页首 · 副标题'), entries.find(row => row.section === '跑商配置帮助' && row.text.length > 12)]
    .map(row => ({ id: row.id, text: row.text + '\n试改 & "引号" ' + "'" }))
  const saved = await store.write({ version, changes })
  for (const change of changes) assert.equal(saved.entries.find(row => row.id === change.id).text, change.text)
  assert.notEqual(saved.version, version)
  assert.ok(read(generated).includes('试改 &#38; &#34;引号&#34; &#39;'))
  assert.match(read(reply.file), /试改/)
  assert.ok(saved.previous)
  const reopened = createStore(dir)
  const restored = await reopened.write(reopened.list(), true)
  assert.equal(restored.previous, '')
  assert.equal(restored.version, version)
  sources().forEach((source, i) => assert.equal(source === original[i], true))
  await assert.rejects(reopened.write(restored, true), /备份/)
})

test('拒绝误删变量或指令、插入标签、指定文件路径和覆盖其他改动', async t => {
  const { store, local, read } = fixture(t)
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const command = entries.find(row => row.locks.some(lock => lock.startsWith('「跑商')))
  const edit = (row, text) => store.write({ version, changes: [{ id: row.id, text }] })
  await assert.rejects(edit(reply, reply.text.replace('{仓容}', '600')), /变量/)
  await assert.rejects(edit(command, command.text.replace(command.locks.find(l => l.startsWith('「跑商')), '')), /指令/)
  const ranking = entries.find(row => row.locks.includes('详细行情 {货币} 0'))
  await assert.rejects(edit(ranking, ranking.text.replace('{货币} 0', '{货币} 9')), /指令/)
  await assert.rejects(edit(reply, reply.text + '<script>'), /标签/)
  await assert.rejects(edit({ id: '../other' }, '无效修改'), /找不到/)
  assert.equal(store.list().version, version)
  await edit(reply, reply.text + '试改')
  await assert.rejects(edit(reply, reply.text + '旧草稿'), /文件已变化/)
  fs.appendFileSync(local(reply.file), '\n// 外部改动')
  await assert.rejects(store.write(store.list(), true), /停止撤销/)
  assert.match(read(reply.file), /外部改动$/)
})

test('配置页打包失败时回滚本次保存，不影响原有备份', async t => {
  const { dir, store, read } = fixture(t)
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const saved = await store.write({ version, changes: [{ id: reply.id, text: reply.text + '第一次' }] })
  const html = entries.find(row => row.title === '页首 · 副标题')
  let first = true
  const failing = createStore(dir, async () => {
    if (!first) throw Error('模拟构建失败')
    first = false
    return read(generated)
  })
  const changes = [reply, html].map(row => ({ id: row.id, text: row.text + '第二次' }))
  await assert.rejects(failing.write({ version: saved.version, changes }), /模拟构建失败/)
  assert.equal(store.list().version, saved.version)
  assert.equal(store.list().previous, saved.previous)
  assert.equal((await store.write(saved, true)).version, version)
})

async function serve(t, store) {
  const { server, url } = await start(store)
  t.after(() => { server.closeAllConnections(); server.close() })
  assert.equal(server.address().address, '127.0.0.1')
  return new URL(url)
}

test('本地接口需要本次启动的凭据，拒绝外站与无来源写入', async t => {
  const url = await serve(t, createStore())
  const headers = { 'X-Copy-Session': url.hash.slice(1), 'Content-Type': 'application/json' }
  const entries = new URL('/api/entries', url)
  assert.equal((await fetch(entries)).status, 403)
  assert.equal((await fetch(entries, { headers: { ...headers, Origin: 'https://example.org' } })).status, 403)
  assert.equal((await fetch(new URL('/api/save', url), { headers, method: 'POST', body: '{}' })).status, 403)
  assert.ok((await (await fetch(entries, { headers })).json()).entries.length > 100)
})

test('浏览器搜索、检查变量、切换草稿、预览、保存及撤销', { skip: !process.env.TRADE_EDITOR_BROWSER }, async t => {
  const { store } = fixture(t)
  const original = store.list()
  const reply = estimate(original.entries)
  const url = await serve(t, store)
  const browser = await require('puppeteer-core').launch({
    executablePath: process.env.TRADE_EDITOR_BROWSER, headless: true, args: ['--disable-background-networking'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(url.href)
  const fill = (selector, value) => page.$eval(selector, (node, value) => {
    node.value = value
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await page.waitForSelector('.entry')
  assert.equal(await page.$eval('#content', n => n.value), reply.text)
  assert.equal(await page.$eval('#incoming', n => n.textContent), '跑商设置 仓600')
  await fill('#search', reply.text.replace('{仓容}', '850').replace('{路线}', '七号自由港 ↔ 岚心城 1+2书'))
  assert.equal(await page.$eval('.entry.selected', n => n.id), 'item-' + reply.id)
  await fill('#search', reply.title + ' {路线}')
  assert.equal(await page.$eval('#content', n => n.value), reply.text)
  await fill('#content', reply.text.replace('{路线}', ''))
  assert.ok(await page.$eval('#save', n => n.disabled))
  assert.match(await page.$eval('#issue', n => n.textContent), /变量/)
  await fill('#search', '配置网页')
  await page.click('#locate')
  assert.match(await page.$eval('#issue', n => n.textContent), /变量/)
  await page.click('#changed')
  await fill('#content', reply.text + '本地试改')
  assert.match(await page.$eval('#bubble', n => n.textContent), /七号自由港.*本地试改/s)
  await fill('#search', '配置网页')
  assert.equal(await page.$eval('#type', n => n.textContent), '网页文字预览')
  await fill('#search', '')
  await page.click('#changed')
  assert.equal(await page.$$eval('.entry', nodes => nodes.length), 1)
  assert.equal(await page.$eval('#content', n => n.value), reply.text + '本地试改')
  await page.keyboard.down('Control')
  await page.keyboard.press('s')
  await page.keyboard.up('Control')
  await page.waitForSelector('#confirm[open]')
  assert.match(await page.$eval('#diff', n => n.textContent), /本地试改/)
  await page.click('#accept')
  await page.waitForFunction(() => !document.getElementById('undo').disabled)
  assert.equal(estimate(store.list().entries).text, reply.text + '本地试改')
  await page.reload()
  await page.waitForSelector('#undo:enabled')
  await page.click('#undo')
  await page.click('#accept')
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('已撤销'))
  assert.equal(store.list().version, original.version)
  assert.deepEqual(errors, [])
})
