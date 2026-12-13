const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: `
      export { readColumbaConfig } from './tools/trade-profile/columba'
      export { encodeTradeCode, decodeTradeCode } from './src/utils/trade-code'
      export { createTradeProfile, isTradeGoodUnlocked } from './src/interfaces/trade-profile'
    `,
    resolveDir: path.resolve(__dirname, '..'),
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'exports', 'require', source)(entry, entry.exports, require)
const { readColumbaConfig, encodeTradeCode, decodeTradeCode, createTradeProfile, isTradeGoodUnlocked } = entry.exports

function config() {
  return {
    maxLot: 905, tradeLevel: 72,
    bargain: { bargainPercent: 17.2, raisePercent: 19.9, bargainFatigue: 38, raiseFatigue: 12, disabled: false },
    returnBargain: { disabled: true },
    onegraph: { maxRestock: 4, goAndReturn: true, enableMultiConfig: false },
    prestige: { '7号自由港': 18, 阿妮塔能源研究所: 10, 铁盟哨站: 12, 曼德矿场: 0, 淘金乐园: 5 },
    roles: { 朱利安: { resonance: 4 }, 波克士: { resonance: 0 } },
    excludedCities: ['塔图站', '武林源', '7号自由港', '七号自由港'],
    events: { 红茶战争: { activated: true } },
    productUnlockStatus: { 弹丸加速装置: false, 红茶: false, 发动机: true },
    productsBuyMorePercent: { 弹丸加速装置: 35, 红茶: 100, 发动机: 0 },
    allExchangesBuyMorePercent: 12,
  }
}

test('科伦巴本地配置和同步下载结果均可生成同一份 R1 档案', () => {
  const data = config()
  const original = structuredClone(data)
  const read = readColumbaConfig(data)
  assert.deepEqual(data, original)
  assert.deepEqual(readColumbaConfig({ data }), read)
  assert.deepEqual(read.notes, [])
  const p = read.profile
  assert.deepEqual([p.maxLot, p.tradeLevel, p.maxRestock, p.bargainPercent, p.raisePercent], [905, 72, 4, 17.2, 19.9])
  assert.deepEqual(p.prestige, { 七号自由港: 18, 修格里城: 12, 曼德矿场: 0 })
  assert.deepEqual(p.roles, { 朱利安: 4, 波克士: 0 })
  assert.equal(p.maxRoles, false)
  assert.deepEqual(p.excluded, ['七号自由港', '塔图站', '武林源'])
  assert.equal(p.redTea, true)
  assert.equal(p.globalBonus, 12)
  assert.equal(p.allUnlocked, true)
  assert.deepEqual(p.unlocked, { '修格里城/弹丸加速装置': false, '铁盟哨站/弹丸加速装置': false })
  assert.equal(isTradeGoodUnlocked(p, '修格里城/红茶'), true)
  assert.equal(isTradeGoodUnlocked(p, '修格里城/汽配零件'), true)
  assert.deepEqual(p.investments, { '修格里城/弹丸加速装置': 7, '铁盟哨站/弹丸加速装置': 7, '修格里城/红茶': 20 })
  assert.deepEqual(p.buyLots, {})
  assert.deepEqual(decodeTradeCode(encodeTradeCode(p)), p)
})

test('科伦巴跨币站带入声望、乘员、任务、投资，未排除时保留武林源', () => {
  const data = config()
  data.excludedCities = []
  data.prestige.武林源 = 8
  data.productUnlockStatus.明前龙井 = false
  data.productsBuyMorePercent.龙井茶 = 25
  data.roles.蓝鹊儿 = { resonance: 4 }
  const { profile } = readColumbaConfig({ data })
  assert.deepEqual(profile.excluded, [])
  assert.equal(profile.prestige.武林源, 8)
  assert.equal(profile.roles.蓝鹊儿, 4)
  assert.equal(profile.investments['武林源/龙井茶'], 5)
  assert.equal(isTradeGoodUnlocked(profile, '武林源/龙井茶'), true)
  assert.equal(isTradeGoodUnlocked(profile, '武林源/明前龙井'), false)
  assert.equal(isTradeGoodUnlocked(profile, '武林源/家用机器人'), false)
  assert.deepEqual(decodeTradeCode(encodeTradeCode(profile)), profile)
})

test('科伦巴单程不套用往返书数，缺省值按原站配置读取，禁用议价时目标归零', () => {
  const { profile, notes } = readColumbaConfig({ maxLot: 500, onegraph: { maxRestock: 3, goAndReturn: false } })
  assert.deepEqual([profile.maxRestock, profile.tradeLevel, profile.defaultPrestige], [6, 20, 1])
  assert.deepEqual([profile.bargainPercent, profile.raisePercent, profile.allUnlocked], [0, 0, true])
  assert.match(notes.join(''), /单程.*6 本/)
  const data = config()
  data.onegraph.maxRestock = 0
  data.onegraph.enableMultiConfig = true
  const read = readColumbaConfig(data)
  assert.deepEqual([read.profile.maxRestock, read.profile.bargainPercent, read.profile.raisePercent], [0, 17.2, 19.9])
  assert.match(read.notes.join(''), /去程/)
  data.bargain.disabled = true
  const off = readColumbaConfig(data)
  assert.deepEqual([off.profile.bargainPercent, off.profile.raisePercent], [0, 0])
  assert.deepEqual(off.notes, [])
})

test('科伦巴高于本地上限的设置会调整并提示，投资按原站百分比换算', () => {
  const data = config()
  data.tradeLevel = 99
  data.maxLot = 10000
  data.onegraph.maxRestock = 50
  data.bargain.raisePercent = 22
  data.prestige.修格里城 = 30
  data.roles.朱利安.resonance = 6
  data.allExchangesBuyMorePercent = 60
  data.productsBuyMorePercent = { 红茶: 105, 弹丸加速装置: 13 }
  const { profile: p, notes } = readColumbaConfig(data)
  assert.deepEqual([p.maxLot, p.tradeLevel, p.maxRestock, p.raisePercent, p.globalBonus], [9999, 80, 10, 20, 56])
  assert.deepEqual([p.prestige.修格里城, p.roles.朱利安], [20, 5])
  assert.deepEqual([p.investments['修格里城/红茶'], p.investments['修格里城/弹丸加速装置']], [20, 3])
  for (const label of ['货仓', '贸易等级', '用书', '议价', '声望', '共振', '进货量', '投资']) {
    assert.ok(notes.some(note => note.includes(label)), label)
  }
  assert.deepEqual(decodeTradeCode(encodeTradeCode(p)), p)
})

test('科伦巴同步 ID、身份、非目录字段和原始疲劳不进入档案、档案码或提示', () => {
  const plain = readColumbaConfig(config())
  const data = config()
  data.nanoid = 'private-marker-123456'
  data.uid = 'private-marker-uid'
  data.roles['private-marker'] = { resonance: 1 }
  data.prestige['private-marker'] = 20
  data.productsBuyMorePercent['private-marker'] = 45
  data.productUnlockStatus['private-marker'] = false
  data.excludedCities.push('private-marker')
  data.bargain.raiseFatigue = 46
  const payload = JSON.parse(JSON.stringify({ data, uid: 'private-marker' }))
  payload.data.roles = JSON.parse('{"__proto__":{"private-marker":42},"constructor":{},"朱利安":{"resonance":4},"波克士":{"resonance":0}}')
  const read = readColumbaConfig(payload)
  assert.deepEqual(read, plain)
  assert.equal(encodeTradeCode(read.profile), encodeTradeCode(plain.profile))
  assert.equal({}['private-marker'], undefined)
})

test('科伦巴拒绝空配置、本项目档案、错误类型和只有 ID 的内容，不回显输入', () => {
  for (const bad of [
    null, false, [], {}, 'private-marker', { data: null }, { data: { nanoid: 'private-marker' } },
    { maxLot: 500 }, { maxLot: 500, tradeLevel: 20, roles: {} }, createTradeProfile(),
    { maxLot: '500', bargain: {} }, { bargain: { raisePercent: 10 } },
    ...[
      { onegraph: 'private-marker' }, { bargain: [] }, { roles: { 朱利安: 4 } }, { excludedCities: [1] },
      { productsBuyMorePercent: { 红茶: 'private-marker' } }, { productUnlockStatus: { 弹丸加速装置: 'false' } },
      { events: { 红茶战争: { activated: 1 } } }, { tradeLevel: null }, { maxLot: Infinity },
    ].map(fields => ({ ...config(), ...fields })),
  ]) {
    assert.throws(() => readColumbaConfig(bad), error => /科伦巴/.test(error.message) && !/private-marker/.test(error.message))
  }
})
