const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { renderPage, outputPath } = require('../tools/trade-profile/build.cjs')

const moduleCode = buildSync({
  stdin: {
    contents: 'export * from "./src/utils/trade-code"; export * from "./tools/trade-profile/maa"',
    resolveDir: path.resolve(__dirname, '..'),
  },
  bundle: true, write: false, platform: 'node', format: 'cjs',
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'exports', 'require', moduleCode)(entry, entry.exports, require)
const { readMaaAccount, encodeTradeCode, decodeTradeCode } = entry.exports

function account() {
  return {
    version: 1, uid: 'private-identity-marker', planner: { max_goods_num: 1500 },
    trade: {
      cargo_capacity: 901,
      prestige_by_city: { '7号自由港': 15, 阿妮塔能源研究所: 4, 铁盟哨站: 12 },
      role_resonance: { 时萝: 4, 波克士: 0, 露比: 9, 未知: 1 },
      unavailable_cities: ['塔图站', '武林源'], unknown_cities: ['海角城'],
      product_status_by_city: {
        修格里城: { 红茶: 'normal', 弹丸加速装置: 'locked', 家电: 'missing', 发动机: 'never_scanned' },
        铁盟哨站: { 弹丸加速装置: 'normal', 炮弹: 'normal' },
      },
      city_tax_rate_by_city: { 修格里城: 0.04, 铁盟哨站: 0.05 },
      city_trade_read: { 修格里城: { tax_rate_read: true, product_buy_lot_count: 1 } },
      product_buy_lot_by_city: { 修格里城: { 红茶: 121, 家电: 3 }, 铁盟哨站: { 炮弹: 60 } },
      city_unlock_probe: { raw: 'private-probe-marker' },
    },
  }
}

test('Maa imports only recognized account fields and never applies remaining inventory', () => {
  const data = readMaaAccount(JSON.stringify(account()))
  assert.doesNotMatch(JSON.stringify(data), /private-/)
  const p = data.profile
  assert.equal(p.maxLot, 901)
  assert.equal(p.maxRoles, false)
  assert.equal(p.defaultPrestige, 1)
  assert.deepEqual(p.prestige, { 七号自由港: 15, 修格里城: 12 })
  assert.deepEqual(p.roles, { 时萝: 4, 波克士: 0 })
  assert.deepEqual(p.excluded, ['塔图站'])
  assert.deepEqual(p.unlocked, {
    '修格里城/红茶': true, '修格里城/弹丸加速装置': false, '修格里城/家电': false,
    '铁盟哨站/弹丸加速装置': true, '铁盟哨站/炮弹': true,
  })
  assert.equal(data.missing, 1)
  assert.deepEqual(data.suggestions, { '修格里城/红茶': 121 })
  assert.deepEqual(p.buyLots, {})
  assert.deepEqual(decodeTradeCode(encodeTradeCode(p)), p)
})

test('Maa does not suggest incomplete station scans or accept unrelated files', () => {
  const payload = account()
  payload.trade.city_trade_read.修格里城.tax_rate_read = false
  assert.deepEqual(readMaaAccount(JSON.stringify(payload)).suggestions, {})
  delete payload.trade.city_trade_read
  delete payload.trade.city_tax_rate_by_city
  assert.deepEqual(readMaaAccount(JSON.stringify(payload)).suggestions, {})
  for (const invalid of ['{', '{}', '{"uid":"untrusted","version":1,"trade":{}}']) {
    assert.throws(() => readMaaAccount(invalid), /MaaResonance/)
  }
})

test('offline page embeds only current editor data and scripts', async () => {
  const page = fs.readFileSync(outputPath, 'utf8')
  assert.ok(page === await renderPage(), 'Run node tools/trade-profile/build.cjs to refresh the offline page')
  assert.match(page, /default-src 'none'/)
  assert.doesNotMatch(page, /<script src|https?:\/\/|sellPrices|buyPrices/)
})

// Optional integration run with a local Chromium executable and puppeteer-core.
// No network, browser login, QQ session or real player files are used.
const executablePath = process.env.TRADE_EDITOR_BROWSER
if (executablePath) test('offline editor imports, edits and restores a QQ command at mobile width', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', dialog => dialog.accept())
  await page.setOfflineMode(true)
  await page.setViewport({ width: 360, height: 760, isMobile: true, hasTouch: true })
  await page.goto(pathToFileURL(outputPath).href)
  await page.evaluate(data => {
    const input = document.getElementById('file')
    const transfer = new DataTransfer()
    transfer.items.add(new File([JSON.stringify(data)], 'test.json'))
    input.files = transfer.files
    input.dispatchEvent(new Event('change'))
  }, account())
  await page.waitForFunction(() => document.getElementById('maxLot').value === '901', { timeout: 3000 })
  assert.equal(await page.evaluate(() => {
    document.querySelectorAll('details').forEach(node => { node.open = true })
    return document.documentElement.scrollWidth <= innerWidth
  }), true)
  await page.evaluate(() => {
    document.querySelector('.use').click()
    document.querySelector('[data-field="investments"][data-name="修格里城/发动机"]').value = 3
    document.getElementById('maxRestock').value = 0
    document.getElementById('redTea').checked = true
    document.getElementById('generate').click()
  })
  const command = await page.$eval('#code', node => node.value)
  assert.match(command, /^跑商导入 R1\./)
  const edited = decodeTradeCode(command.split(' ')[1])
  assert.equal(edited.buyLots['修格里城/红茶'], 121)
  assert.equal(edited.investments['修格里城/发动机'], 3)
  assert.equal(edited.redTea, true)
  assert.equal(edited.maxRestock, 0)
  await page.click('#close')
  await page.click('#reset')
  await page.click('#paste')
  await page.$eval('#code', (node, text) => { node.value = text }, command)
  await page.click('#act')
  await page.click('#generate')
  assert.equal(await page.$eval('#code', node => node.value), command)
  assert.deepEqual(errors, [])
})
