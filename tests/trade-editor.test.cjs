const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { renderPage, outputPath } = require('../tools/trade-profile/build.cjs')

const moduleCode = buildSync({
  stdin: {
    contents: 'export * from "./src/utils/trade-code"; export * from "./tools/trade-profile/maa"; export * from "./tools/trade-profile/presets"; export { tradeUnlockGoods } from "./src/interfaces/trade-profile"',
    resolveDir: path.resolve(__dirname, '..'),
  },
  bundle: true, write: false, platform: 'node', format: 'cjs',
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'exports', 'require', moduleCode)(entry, entry.exports, require)
const { readMaaAccount, encodeTradeCode, decodeTradeCode, tradeProfileLink, tradePresets, tradeUnlockGoods } = entry.exports

function account() {
  return {
    version: 1, uid: 'private-identity-marker', planner: { max_goods_num: 1500 },
    trade: {
      cargo_capacity: 901,
      prestige_by_city: { '7号自由港': 15, 阿妮塔能源研究所: 4, 铁盟哨站: 12, 曼德矿场: 0, 淘金乐园: 5 },
      role_resonance: { 时萝: 4, 波克士: 0, 露比: 9, 未知: 1, 阿知波: 5 },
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
  assert.equal(p.maxRestock, 6)
  assert.equal(p.maxRoles, false)
  assert.equal(p.defaultPrestige, 0)
  assert.deepEqual(p.prestige, { 七号自由港: 15, 修格里城: 12, 曼德矿场: 0 })
  assert.deepEqual(p.roles, { 时萝: 4, 波克士: 0, 阿知波: 5 })
  assert.deepEqual(p.excluded, ['塔图站'])
  const manual = account()
  manual.planner.exclude_cities = ['武林源']
  assert.deepEqual(readMaaAccount(JSON.stringify(manual)).profile.excluded, ['塔图站', '武林源'])
  assert.deepEqual(p.unlocked, {
    '修格里城/弹丸加速装置': false, '铁盟哨站/弹丸加速装置': true,
  })
  assert.equal(data.missing, 0)
  assert.deepEqual(data.suggestions, { '修格里城/红茶': 121 })
  assert.deepEqual(p.buyLots, {})
  assert.deepEqual(decodeTradeCode(encodeTradeCode(p)), p)
})

test('Maa 的武林源扫描能回填声望、乘员和任务，库存仅供参考，未扫描不视为排除', () => {
  const trade = {
    unknown_cities: ['武林源'], prestige_by_city: { 武林源: 7 }, role_resonance: { 蓝鹊儿: 5 },
    product_status_by_city: { 武林源: { 龙井茶: 'normal', 明前龙井: 'locked', 家用机器人: 'locked' } },
    city_tax_rate_by_city: { 武林源: 0.09 }, product_buy_lot_by_city: { 武林源: { 龙井茶: 17 } },
  }
  const { profile, suggestions } = readMaaAccount(JSON.stringify({ version: 1, trade }))
  assert.deepEqual(profile.excluded, [])
  assert.deepEqual(profile.prestige, { 武林源: 7 })
  assert.deepEqual(profile.roles, { 蓝鹊儿: 5 })
  assert.deepEqual(profile.unlocked, { '武林源/龙井茶': true, '武林源/明前龙井': false })
  assert.deepEqual(profile.buyLots, {})
  assert.deepEqual(suggestions, { '武林源/龙井茶': 17 })
})

test('Maa 仅记录有门槛的商品解锁状态，常驻商品仍可提供参考货量', () => {
  const trade = {
    product_status_by_city: {
      修格里城: { 红茶: 'normal', 罐头: 'locked', 家电: 'missing' },
    },
    product_unlock_status_by_city: { 修格里城: { 纯棉布料: false, 沃德山泉: true } },
    city_tax_rate_by_city: { 修格里城: 0.04 },
    product_buy_lot_by_city: { 修格里城: { 红茶: 121, 沃德山泉: 20 } },
  }
  const read = () => readMaaAccount(JSON.stringify({ version: 1, trade }))
  const basic = read()
  assert.equal(basic.profile.maxLot, tradePresets.beginner.maxLot)
  assert.deepEqual(basic.profile.unlocked, {})
  assert.equal(basic.missing, 0)
  assert.deepEqual(basic.suggestions, { '修格里城/红茶': 121, '修格里城/沃德山泉': 20 })

  trade.product_status_by_city.修格里城.发动机 = 'missing'
  trade.product_status_by_city.塔图站 = { 石油: 'missing', 全合成基础油: 'missing' }
  trade.product_unlock_status_by_city.修格里城.汽配零件 = false
  trade.product_unlock_status_by_city.铁盟哨站 = { 精钢: true }
  const mixed = read()
  assert.deepEqual(mixed.profile.unlocked, {
    '修格里城/发动机': false, '修格里城/汽配零件': false, '铁盟哨站/精钢': true, '塔图站/全合成基础油': false,
  })
  assert.equal(mixed.missing, 2)
  assert.deepEqual(mixed.suggestions, basic.suggestions)
  assert.deepEqual(mixed.profile.buyLots, {})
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
  assert.match(page, /勾选后默认全解锁，单独设置优先，仍需满足声望要求/)
  assert.match(page, /跑商导出.*回复的整条指令/)
  assert.doesNotMatch(page, /公开设置|群友能看到|不会写进 QQ 指令|请勿发到群里|原文可能带有同步 ID/)
  assert.doesNotMatch(page, /跑商导出 确认/)
  assert.doesNotMatch(page, /还没买货、没用书时|沿用公共设置|沿用机器人的公共/)
})

// Optional integration run with a local Chromium executable and puppeteer-core.
// No network, browser login, QQ session or real player files are used.
const executablePath = process.env.TRADE_EDITOR_BROWSER
async function openImportDialog(page, button, dialog) {
  // A button near the viewport edge can sit behind the fixed mobile summary.
  await page.$eval(button, node => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.click(button)
  await page.waitForSelector(dialog + '[open]', { visible: true, timeout: 3000 })
}

if (executablePath) test('科伦巴导入仅主动下载时发送 ID，取消、失败和覆盖确认不丢原表单，离线可粘贴', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setViewport({ width: 320, height: 740, isMobile: true, hasTouch: true })
  const id = 'test-000000000000000_'
  const data = {
    nanoid: id, maxLot: 650, tradeLevel: 60, onegraph: { goAndReturn: true, maxRestock: 4 },
    bargain: { bargainPercent: 15.5, raisePercent: 17 }, roles: { 时萝: { resonance: 4 } },
    productUnlockStatus: { 弹丸加速装置: false }, productsBuyMorePercent: { 红茶: 25 },
  }
  const url = 'https://trade.example/cn/trade-profile.html'
  const requests = []
  let respond
  await page.setRequestInterception(true)
  const intercept = req => {
    if (req.url() === url) return req.respond({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(outputPath) })
    if (req.url().endsWith('/favicon.ico')) return req.abort()
    requests.push([req.method(), req.url(), req.postData(), req.headers().referer || undefined])
    return respond(req)
  }
  page.on('request', intercept)
  const set = (selector, value) => page.$eval(selector, (node, text) => {
    node.value = text
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  const value = selector => page.$eval(selector, node => node.value)
  const generate = async () => {
    await page.click('#generate')
    const command = await value('#code')
    assert.ok(!command.includes(id))
    await page.click('#close')
    return decodeTradeCode(command.split(' ')[1])
  }
  const fits = () => page.$eval('#columbaDialog', d => d.open && d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth)
  const openColumba = () => openImportDialog(page, '#columba', '#columbaDialog')
  const status = text => page.waitForFunction(s => document.querySelector('#columbaStatus').textContent.includes(s), {}, text)
  await page.goto(url)
  await set('#maxLot', '700')
  await openColumba()
  assert.ok(await fits())
  await set('#columbaId', id + '-extra')
  await page.click('#columbaImport')
  await status('21 位')
  assert.equal(requests.length, 0)
  respond = req => req.respond({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' })
  await set('#columbaId', id)
  await page.click('#columbaImport')
  await status('没找到')
  assert.deepEqual(requests, [['POST', 'https://trade.example/api/columba-profile', JSON.stringify({ id }), undefined]])
  assert.equal(await value('#maxLot'), '700')
  let release
  const waiting = new Promise(resolve => {
    respond = req => {
      release = () => req.respond({ contentType: 'application/json', body: JSON.stringify({ data }) }).catch(() => {})
      resolve()
    }
  })
  await page.click('#columbaImport')
  await waiting
  await page.click('#columbaClose')
  await release()
  await page.waitForFunction(() => !document.querySelector('#columbaId').value)
  assert.equal(await value('#maxLot'), '700')
  await openColumba()
  await set('#columbaId', id)
  respond = req => req.respond({ contentType: 'application/json', body: JSON.stringify({ data }) })
  page.once('dialog', dialog => dialog.dismiss())
  await page.click('#columbaImport')
  await page.waitForFunction(() => !document.querySelector('#columbaImport').disabled)
  assert.equal(await value('#maxLot'), '700')
  page.once('dialog', dialog => dialog.accept())
  await page.click('#columbaImport')
  await page.waitForFunction(() => !document.querySelector('#columbaDialog').open && !document.querySelector('#columbaId').value)
  assert.equal(await value('#maxLot'), '650')
  assert.equal(await value('#bargainPercent'), '15.5')
  assert.equal(page.url(), url)
  const imported = await generate()
  assert.equal(imported.unlocked['铁盟哨站/弹丸加速装置'], false)
  assert.equal(imported.investments['修格里城/红茶'], 5)
  assert.equal(imported.roles.时萝, 4)
  assert.equal(imported.maxRestock, 4)
  assert.equal(requests.length, 4)

  page.off('request', intercept)
  await page.setRequestInterception(false)
  await page.setOfflineMode(true)
  await page.goto(pathToFileURL(outputPath).href)
  await openColumba()
  assert.ok(await page.$('#byId:disabled'))
  assert.ok(await page.$('#fromLocal:not([hidden])'))
  assert.ok(await fits())
  await set('#columbaLocal', '{')
  await page.click('#columbaImport')
  await status('playerConfig')
  await set('#columbaLocal', JSON.stringify(data))
  await page.click('#columbaImport')
  await page.waitForFunction(() => !document.querySelector('#columbaLocal').value)
  assert.deepEqual(await generate(), imported)
})

if (executablePath) test('手机议价页按等级、共振和本站声望联动，目标到 20%，预览不修改站点和档案', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setOfflineMode(true)
  await page.setViewport({ width: 320, height: 760, isMobile: true, hasTouch: true })
  await page.goto(pathToFileURL(outputPath).href)
  await page.$eval('#tradeLevel', n => { n.closest('details').open = true })
  const text = id => page.$eval('#' + id, n => n.textContent)
  const change = (id, value) => page.$eval('#' + id, (n, v) => {
    n.value = v
    n.dispatchEvent(new Event('input', { bubbles: true }))
    return n.validity.valid
  }, value)
  assert.equal(await page.$('#bargainFatigue, #raiseFatigue'), null)
  assert.match(await text('buyEffect'), /3\.1%.*67%.*2 次/)
  assert.match(await text('sellEffect'), /2\.1%.*67%.*2 次/)
  assert.match(await text('costEffect'), /成功消耗 8.*失败消耗 8/)
  await page.click('[data-preset=graduate]')
  assert.match(await text('buyEffect'), /13%.*89%.*8 次/)
  assert.match(await text('sellEffect'), /11\.5%.*91%.*8 次/)
  assert.match(await text('costEffect'), /成功消耗 8.*失败消耗 5/)
  await page.select('#haggleStation', '塔图站')
  assert.match(await text('sellEffect'), /11\.5%.*81%.*5 次/)
  assert.equal(await page.$eval('#station', n => n.value), '修格里城')
  assert.ok(await page.$('[data-preset=graduate][aria-pressed=true]'))
  assert.equal(await change('tradeLevel', 81), false)
  assert.equal(await change('tradeLevel', 60), true)
  assert.match(await text('buyEffect'), /11%/)
  assert.equal(await change('bargainPercent', 20.1), false)
  assert.equal(await change('bargainPercent', 14.5), true)
  assert.equal(await change('raisePercent', 0), true)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.click('#generate')
  const p = decodeTradeCode(await page.$eval('#code', n => n.value.split(' ')[1]))
  assert.deepEqual(p, { ...tradePresets.graduate, tradeLevel: 60, bargainPercent: 14.5, raisePercent: 0 })
})

if (executablePath) test('商品只显示实际解锁状态，全选和取消还原跨站配置，旧档解锁例外可回读', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setOfflineMode(true)
  await page.setViewport({ width: 320, height: 760, isMobile: true, hasTouch: true })
  const base = pathToFileURL(outputPath).href
  const field = name => '[data-field="unlocked"][data-name="' + name + '"]'
  const exported = async () => {
    await page.click('#generate')
    const code = await page.$eval('#code', n => n.value.split(' ')[1])
    await page.click('#close')
    return decodeTradeCode(code)
  }
  await page.goto(base)
  await page.$eval('#station', n => { n.closest('details').open = true })
  assert.equal(await page.$eval('#countItems', n => n.textContent), '0 项')
  assert.equal(await page.$eval('#globalBonus', n => n.max), '56')
  assert.ok(await page.$$eval('#items .always-open', nodes => nodes.every(n => n.textContent === '已解锁' && !n.parentElement.querySelector('select'))))
  assert.ok(await page.$$eval('#items select', nodes => nodes.length === 56 && nodes.every(n =>
    n.value === '0' && Array.from(n.options, o => o.text).join('/') === '未解锁/已解锁')))
  assert.ok(await page.$$eval('#items input', nodes => nodes.every(n => n.placeholder !== '默认')))
  assert.deepEqual((await exported()).unlocked, {})
  const engine = '修格里城/发动机'
  const oil = '塔图站/全合成基础油'
  await page.select('#station', '修格里城')
  await page.select(field(engine), '1')
  await page.select('#station', '塔图站')
  await page.select(field(oil), '1')
  const individual = await exported()
  assert.deepEqual(individual.unlocked, { [engine]: true, [oil]: true })
  await page.click('#allUnlocked')
  assert.ok(await page.$$eval('#items select', nodes => nodes.every(n => n.value === '1')))
  assert.deepEqual(await exported(), { ...individual, allUnlocked: true, unlocked: {} })
  await page.click('#allUnlocked')
  assert.deepEqual(await exported(), individual)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.click('[data-preset=graduate]')
  await page.select(field(engine), '0')
  const withException = await exported()
  assert.deepEqual(withException, { ...tradePresets.graduate, unlocked: { [engine]: false } })
  await page.goto(tradeProfileLink(base + '?reload', { ...withException, globalBonus: 60 }))
  assert.match(await page.$eval('#notice', n => n.textContent), /56%/)
  assert.equal(await page.$eval(field(engine), n => n.value), '0')
  assert.equal(await page.$eval(field(oil), n => n.value), '1')
  assert.deepEqual(await exported(), { ...withException, globalBonus: 56 })
})

if (executablePath) test('乘员只展示本人的有效档位，原等级和未展示的旧记录可无损回读', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setOfflineMode(true)
  await page.setViewport({ width: 320, height: 760, isMobile: true, hasTouch: true })
  const roles = { 朱利安: 3, 雷火: 2, 波克士: 4, 伊卡菈: 5, 梅贝尔: 4, '多萝西·瑰晨': 5, 瑞秋: 4 }
  const original = { ...tradePresets.graduate, roles }
  await page.goto(tradeProfileLink(pathToFileURL(outputPath).href, original))
  await page.$eval('#roles', n => { n.closest('details').open = true })
  assert.equal(await page.$eval('#roleDefaults', n => n.textContent), '勾选后默认全5振（已拥有） 不勾选时默认0振（未拥有）')
  assert.ok(await page.$$eval('#roles option', options => options.every(o => o.text === (o.value ? o.value + '振' : '默认'))))
  const choices = await page.$$eval('#roles select', nodes => Object.fromEntries(nodes.map(n => [
    n.dataset.name, { value: n.value, options: Array.from(n.options, o => o.value) },
  ])))
  assert.equal(Object.keys(choices).length, 84)
  assert.deepEqual(choices.卡塔斯, { value: '', options: ['', '0', '1', '4', '5'] })
  assert.deepEqual(choices.奈弥, { value: '', options: ['', '0', '1', '4', '5'] })
  assert.deepEqual(choices.卡莲, { value: '', options: ['', '0', '1', '4'] })
  assert.deepEqual(choices.朱利安, { value: '1', options: ['', '0', '1', '4'] })
  assert.deepEqual(choices.雷火, { value: '0', options: ['', '0', '4'] })
  assert.deepEqual(choices.波克士, { value: '1', options: ['', '0', '1'] })
  assert.deepEqual(choices.伊卡菈, { value: '5', options: ['', '0', '1', '5'] })
  assert.deepEqual(choices.梅贝尔, { value: '1', options: ['', '0', '1', '5'] })
  assert.deepEqual(choices['多萝西·瑰晨'], { value: '4', options: ['', '0', '4'] })
  assert.deepEqual(choices.露比, { value: '', options: ['', '0', '1', '4', '5'] })
  assert.deepEqual(choices.美琪, { value: '', options: ['', '0', '4'] })
  assert.deepEqual(choices.蓝鹊儿, { value: '', options: ['', '0', '1', '4', '5'] })
  for (const name of ['瑞秋', '阿知波']) assert.ok(!choices[name])
  assert.equal(await page.$eval('#countRoles', n => n.textContent), '6 人')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const exported = async () => {
    await page.click('#generate')
    const code = await page.$eval('#code', n => n.value.split(' ')[1])
    await page.click('#close')
    return decodeTradeCode(code)
  }
  assert.deepEqual(await exported(), original)
  await page.select('[data-name="朱利安"]', '4')
  await page.select('[data-name="雷火"]', '')
  await page.select('[data-name="露比"]', '0')
  const updated = { ...roles, 朱利安: 4, 露比: 0 }
  delete updated.雷火
  assert.deepEqual((await exported()).roles, updated)
  await page.click('[data-preset=beginner]')
  assert.deepEqual((await exported()).roles, {})
  await page.click('#undoPreset')
  assert.deepEqual((await exported()).roles, updated)
  page.once('dialog', d => d.accept())
  await page.click('#clearRoles')
  assert.deepEqual((await exported()).roles, {})
})

if (executablePath) test('快速预设即点即用，支持切换、撤销、手动调整和导入链接回填', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  await page.setOfflineMode(true)
  const base = pathToFileURL(outputPath).href
  const original = {
    ...readMaaAccount(JSON.stringify(account())).profile, globalBonus: 25,
    investments: { '修格里城/红茶': 10 }, buyLots: { '修格里城/红茶': 222 },
  }
  const exported = async () => {
    await page.click('#generate')
    const command = await page.$eval('#code', node => node.value)
    await page.click('#close')
    assert.match(command, /^跑商导入 R1\./)
    return decodeTradeCode(command.split(' ')[1])
  }
  for (const width of [320, 1140]) {
    await page.setViewport({ width, height: 800, isMobile: width < 500, hasTouch: width < 500 })
    await page.goto(tradeProfileLink(base, original))
    const settings = await page.$$eval('#profile details:first-child .basic input', inputs => inputs.map(input => {
      const label = input.labels[0]
      const hint = document.getElementById(input.getAttribute('aria-describedby'))
      return [label.textContent, hint.textContent, label.nextElementSibling === hint && hint.nextElementSibling === input,
        parseFloat(getComputedStyle(hint).fontSize) < parseFloat(getComputedStyle(label).fontSize)]
    }))
    assert.deepEqual(settings, [
      ['货仓容量', '列车当前可装载的货物数量', true, true],
      ['往返用书上限', '来回最多使用的进货书数量', true, true],
      ['默认声望等级', '没有单独配置的城市的默认声望等级', true, true],
    ])
    assert.equal(await page.$('#profile details:first-child p'), null)
    assert.equal(await page.$eval('#globalBonus', node => node.value), '25')
    assert.ok(await page.$eval('#globalBonus', node => !!node.closest('details').querySelector('#station')))
    const middle = '[data-preset="regular"]'
    assert.equal(await page.$eval('[data-preset="beginner"] small', n => n.textContent), '300 仓\n8 个常驻站')
    assert.equal(await page.$eval(middle, n => n.querySelector('small').textContent), '600 仓\n10 个常驻站')
    assert.match(await page.$eval('#presets', n => n.textContent), /武林源.*跨币/)
    assert.equal(await page.$('#presets [aria-pressed=true]'), null)
    for (const [name, preset] of Object.entries(tradePresets)) {
      await page.click('[data-preset="' + name + '"]')
      assert.equal(await page.$eval('#presets [aria-pressed=true]', n => n.dataset.preset), name)
      assert.equal(await page.$eval('#presets p:not([hidden])', n => n.dataset.for), name)
      assert.equal(await page.$eval('#allUnlocked', n => n.checked), name !== 'beginner')
      assert.equal(await page.$eval('#redTea', n => n.checked), name !== 'beginner')
      assert.equal(await page.$eval('#books', n => n.textContent), preset.maxRestock + ' 本')
      assert.equal(await page.$eval('#countCities', n => n.textContent), (21 - preset.excluded.length) + ' / 21')
      assert.equal(await page.$eval('[data-city="武林源"]', n => n.checked), true)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(await exported(), preset)
    }
    await page.click('#undoPreset')
    assert.deepEqual(await exported(), original)
    await page.click(middle)
    assert.equal(await page.$eval('#tradeLevel', n => n.valueAsNumber), 50)
    assert.equal(await page.$eval('#maxRoles', n => n.checked), false)
    assert.equal(await page.$eval('#countRoles', n => n.textContent), '26 人')
    for (const [name, tier] of Object.entries({ 波克士: '1', 朱利安: '4', 菲妮娅: '5', 苍叶: '1', '菲妮娅·烁梦': '' })) {
      assert.equal(await page.$eval('[data-field="roles"][data-name="' + name + '"]', n => n.value), tier, name)
    }
    await page.$eval('#tradeLevel', n => {
      n.value = '44'
      n.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.deepEqual(await exported(), { ...tradePresets.regular, tradeLevel: 44 })
    await page.$eval('#redTea', n => n.click())
    assert.deepEqual(await exported(), { ...tradePresets.regular, tradeLevel: 44, redTea: false })
    await page.goto(tradeProfileLink(base + '?mid', original))
    assert.match(await page.$eval('#notice', n => n.textContent), /已载入/)
    assert.equal(await page.$('#presets [aria-pressed=true]'), null)
    await page.click('[data-preset=graduate]')
    assert.deepEqual(await exported(), tradePresets.graduate)
    assert.equal(await page.$eval('#countItems', node => node.textContent), '0 项')
    assert.equal(await page.$eval('#globalBonus', node => node.value), '0')
    await page.$eval('#station', node => { node.closest('details').open = true })
    await page.select('#station', '塔图站')
    assert.equal(await page.$eval('#tatuInvestment', node => node.hidden), false)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.select('#station', '修格里城')
    assert.equal(await page.$eval('#tatuInvestment', node => node.hidden), true)
  }
  await page.click('[data-preset=beginner]')
  const controls = await page.evaluate(() => ({
    keys: [...document.querySelectorAll('#items [data-field="unlocked"]')].map(n => n.dataset.name),
    permanent: document.querySelectorAll('#items .always-open').length,
    rows: document.querySelectorAll('#items .item').length,
  }))
  assert.deepEqual(controls.keys.sort(), [...tradeUnlockGoods].sort())
  assert.equal(controls.permanent, 130)
  assert.equal(controls.rows, 189)
  await page.$eval('#maxLot', node => {
    node.value = '275'
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.evaluate(() => {
    document.querySelector('[data-city="铁盟哨站"]').click()
    document.querySelector('[data-city="武林源"]').click()
    document.querySelector('[data-field="prestige"][data-name="武林源"]').value = '5'
    document.querySelector('[data-field="unlocked"][data-name="武林源/龙井茶"]').value = '1'
    document.querySelector('[data-field="buyLots"][data-name="武林源/龙井茶"]').value = '25'
    document.querySelector('#wu-tax').value = '7'
    document.querySelector('#wu-class3').value = '5'
    document.querySelector('#wu-mingqian').value = '4'
    document.querySelector('[data-field="unlocked"][data-name="修格里城/发动机"]').value = '1'
    document.querySelector('[data-field="investments"][data-name="修格里城/红茶"]').value = '4'
    document.querySelector('[data-field="buyLots"][data-name="修格里城/红茶"]').value = '128'
  })
  const changed = await exported()
  assert.equal(changed.maxLot, 275)
  assert.equal(changed.excluded.includes('铁盟哨站'), true)
  assert.equal(changed.excluded.includes('武林源'), true)
  assert.equal(changed.unlocked['武林源/龙井茶'], true)
  assert.equal(changed.buyLots['武林源/龙井茶'], 25)
  assert.deepEqual(changed.wulinyuan, { tax: 7, class3: 5, mingqian: 4 })
  assert.equal(changed.unlocked['修格里城/发动机'], true)
  assert.equal(changed.unlocked['铁盟哨站/精钢'], undefined)
  assert.equal(await page.$eval('[data-field="unlocked"][data-name="铁盟哨站/精钢"]', n => n.value), '0')
  assert.equal(changed.unlocked['修格里城/红茶'], undefined)
  assert.equal(changed.investments['修格里城/红茶'], 4)
  assert.equal(changed.buyLots['修格里城/红茶'], 128)
  await page.goto(tradeProfileLink(base + '?reload', changed))
  await page.select('#station', '武林源')
  assert.equal(await page.$eval('#wulinyuanHint', n => n.hidden), false)
  assert.equal(await page.$eval('#wu-tax', n => n.value), '7')
  assert.equal(await page.$eval('#wu-class3', n => n.value), '5')
  assert.equal(await page.$eval('#wu-mingqian', n => n.max), '6')
  assert.equal(await page.$eval('[data-city="武林源"]', n => n.checked), false)
  assert.equal(await page.$eval('[data-prestige="7"]', n => n.classList.contains('locked')), true)
  assert.deepEqual(await exported(), changed)
  await page.click('[data-preset=beginner]')
  assert.deepEqual(await exported(), tradePresets.beginner)
  assert.deepEqual(errors, [])
})

if (executablePath) test('手机打开个人链接自动填表，清除地址中的档案，损坏链接与取消载入不覆盖修改', async t => {
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setOfflineMode(true)
  await page.setViewport({ width: 360, height: 760, isMobile: true, hasTouch: true })
  const p = readMaaAccount(JSON.stringify(account())).profile
  Object.assign(p, {
    maxRestock: 0, maxRoles: true, allUnlocked: true, redTea: true, globalBonus: 12,
    bargainPercent: 9, raisePercent: 15, tradeLevel: 38,
    investments: { '修格里城/发动机': 0 }, buyLots: { '修格里城/红茶': 121 },
  })
  const base = pathToFileURL(outputPath).href + '?lang=zh#settings'
  const link = tradeProfileLink(base, p)
  await page.goto(link)
  assert.equal(page.url(), base)
  assert.equal(await page.$eval('#maxLot', n => n.value), '901')
  assert.equal(await page.$eval('#books', n => n.textContent), '0 本')
  assert.equal(await page.$eval('#tradeLevel', n => n.value), '38')
  assert.equal(await page.$eval('[data-field="prestige"][data-name="曼德矿场"]', n => n.value), '0')
  assert.equal(await page.$eval('[data-name="波克士"]', n => n.value), '0')
  assert.equal(await page.$eval('[data-city="塔图站"]', n => n.checked), false)
  assert.equal(await page.$eval('[data-city="武林源"]', n => n.checked), true)
  assert.match(await page.$eval('#notice', n => n.textContent), /已载入/)
  assert.equal(await page.$eval('#codeDialog', n => n.open), false)
  await page.click('#generate')
  const result = await page.$eval('#code', node => node.value)
  assert.deepEqual(decodeTradeCode(result.split(' ')[1]), p)
  assert.match(await page.$eval('#hint', n => n.textContent), /5 分钟内.*原聊天.*跑商导入 确认.*两次都要先 @ 同一玩家/)
  assert.doesNotMatch(await page.$eval('#status', n => n.textContent), /补上/)
  await page.click('#close')
  await page.$eval('#maxLot', node => {
    node.value = '857'
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
  page.once('dialog', d => d.dismiss())
  await page.goto(link)
  await page.waitForFunction(() => location.hash === '#settings')
  assert.equal(await page.$eval('#maxLot', n => n.value), '857')
  await page.goto(link.slice(0, -3))
  await page.waitForFunction(() => document.getElementById('notice').textContent.includes('没能载入'))
  assert.equal(await page.$eval('#maxLot', n => n.value), '857')
  await page.reload()
  assert.equal(await page.$eval('#maxLot', n => n.value), '300')
  await openImportDialog(page, '#paste', '#codeDialog')
  assert.match(await page.$eval('#hint', n => n.textContent), /跑商导出.*粘贴回复的整条指令/)
  await page.$eval('#code', (node, text) => { node.value = text }, tradeProfileLink('https://example.invalid/', p))
  await page.click('#act')
  assert.equal(await page.$eval('#maxLot', n => n.value), '901')
  await page.evaluate(() => {
    for (const [field,value] of [['investments',2],['buyLots',50]]) {
      for (const input of [...document.querySelectorAll('[data-field="' + field + '"]')].slice(0,75)) input.value = value
    }
    document.getElementById('generate').click()
  })
  assert.ok(await page.$eval('#code', n => n.value.length > 1000))
  assert.match(await page.$eval('#status', n => n.textContent), /城市声望、乘员共振.*导入后用指令补上/)
  assert.deepEqual(errors, [])
})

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
  assert.equal(await page.$eval('#maxLot', node => node.valueAsNumber), tradePresets.beginner.maxLot)
  assert.equal(await page.$eval('#maxRestock', node => node.value), '6')
  assert.equal(await page.$eval('#books', node => node.textContent), '6 本')
  assert.equal(await page.$eval('#defaultPrestige', node => node.value), '0')
  await page.evaluate(data => {
    const input = document.getElementById('file')
    const transfer = new DataTransfer()
    transfer.items.add(new File([JSON.stringify(data)], 'test.json'))
    input.files = transfer.files
    input.dispatchEvent(new Event('change'))
  }, account())
  await page.waitForFunction(() => document.getElementById('maxLot').value === '901', { timeout: 3000 })
  const status = name => page.$eval('[data-field="unlocked"][data-name="' + name + '"]', n => n.value)
  assert.equal(await status('修格里城/发动机'), '0')
  assert.equal(await status('修格里城/弹丸加速装置'), '0')
  assert.equal(await status('铁盟哨站/弹丸加速装置'), '1')
  assert.equal(await page.$eval('[data-name="时萝"]', node => node.value), '1')
  assert.match(await page.$eval('#notice', node => node.textContent), /2 名跑商乘员/)
  assert.equal(await page.$eval('#countRoles', node => node.textContent), '2 人')
  await page.click('[data-preset=graduate]')
  assert.equal(await page.$('.use'), null)
  await page.click('#undoPreset')
  assert.equal(await page.$eval('#maxLot', n => n.value), '901')
  assert.ok(await page.$('.use'))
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
  assert.equal(edited.roles.时萝, 4)
  assert.equal(edited.roles.阿知波, 5)
  assert.equal(edited.maxRestock, 0)
  await page.click('#close')
  await page.click('#reset')
  assert.equal(await page.$eval('#maxLot', node => node.value), '300')
  assert.equal(await page.$eval('#maxRestock', node => node.value), '6')
  assert.equal(await page.$eval('#defaultPrestige', node => node.value), '0')
  await openImportDialog(page, '#paste', '#codeDialog')
  await page.$eval('#code', (node, text) => { node.value = text }, command)
  await page.click('#act')
  await page.click('#generate')
  assert.equal(await page.$eval('#code', node => node.value), command)
  assert.deepEqual(errors, [])
})
