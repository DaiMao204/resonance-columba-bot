const assert = require('node:assert/strict')
const test = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: `
      export * from './utils/personal-route'
      export * from './interfaces/trade-profile'
      export { calculateOneGraphBuyCombinations } from './utils/route-page-utils'
      export { BotConfig } from './interfaces/player-config'
      import { products_set_new } from './data/products'
      import { roleSkills_set } from './data/roleSkills'
      import { cicies_set } from './data/cicies'
      import { products_default, resonanceskills_default, cityattachlist_default } from './data/data'
      export function setPublicData(enabled) {
        products_set_new(enabled ? products_default : [])
        roleSkills_set(enabled ? resonanceskills_default : {})
        cicies_set(enabled ? cityattachlist_default : {})
      }
    `,
    resolveDir: path.resolve(__dirname, '../src'), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('module', 'require', source)(bundle, require)
const { planPersonalRoutes: plan, createTradeProfile, calculateOneGraphBuyCombinations,
  BotConfig, setPublicData } = bundle.exports

const city = '修格里城', port = '七号自由港'
const profile = (patch = {}) => ({
  ...createTradeProfile(), maxRestock: 0, bargainPercent: 0, raisePercent: 0, ...patch,
})
const offer = (from, to, buy, sell) => ({
  buy: { [from]: { price: buy } }, sell: { [to]: { price: sell } },
})
const market = {
  发动机: offer(city, port, 100, 2400),
  红茶: offer(city, port, 100, 125),
  斑节虾: offer(port, city, 100, 200),
}

test('主城声望、特税、双向减税和活动加购分别计入对应货品', () => {
  const prices = { 红茶: offer(city, port, 1000, 2000), 斑节虾: offer(port, city, 1000, 2000) }
  const p = profile({ prestige: { [city]: 20 }, redTea: true, roles: { 隼: 5, 朱利安: 5 } })
  const first = plan(prices, p, { from: city }).routes[0]
  // 修格里城声望 20 税 5%，隼减 1%，红茶再减 5%。七号自由港声望 10 税 4.5%。
  assert.equal(first.go.usedLot, 105)
  assert.equal(first.go.profit, 105 * 965)
  assert.equal(first.back.usedLot, 84)
  assert.equal(first.back.profit, 84 * 915)
  assert.equal(first.fatigue, 54)
  assert.equal(first.score, Math.round(first.profit / 54))
  assert.equal(plan(prices, profile({ roles: { 朱利安: 3 } }), { from: port }).routes[0].go.usedLot, 77)
  assert.equal(plan(prices, profile({ roles: { 朱利安: 0 } }), { from: port }).routes[0].go.usedLot, 70)
})

test('百分比和投资先取整再加固定量，实测直接覆盖，锁定优先', () => {
  const launch = '阿妮塔发射中心'
  const key = launch + '/航天半导体'
  const prices = { 航天半导体: offer(launch, port, 100, 500), 啤酒: offer(port, launch, 100, 220) }
  const p = profile({ globalBonus: 10, investments: { [key]: 8 }, roles: { 露比: 4 } })
  const run = patch => plan(prices, { ...p, ...patch }, { from: launch, ask: true })
  assert.equal(run({}).routes[0].go.usedLot, 9) // round(3 × (1 + 100% + 10% + 8 × 5%)) + 1
  const measured = run({ buyLots: { [key]: 2 } })
  assert.equal(measured.routes[0].go.usedLot, 2)
  assert.equal(measured.question, undefined)
  assert.deepEqual(run({ buyLots: { [key]: 2 }, allUnlocked: true, unlocked: { [key]: false } }).routes, [])
})

test('同名货物分站记录，附属站沿用主城声望，排除交易站和指定起点独立生效', () => {
  const outpost = '铁盟哨站'
  const prices = {
    弹丸加速装置: { buy: { [city]: { price: 20 }, [outpost]: { price: 20 } }, sell: { [port]: { price: 250 } } },
    啤酒: { buy: { [port]: { price: 10 } }, sell: { [city]: { price: 30 }, [outpost]: { price: 30 } } },
  }
  const p = profile({ prestige: { [city]: 20 }, unlocked: { '修格里城/弹丸加速装置': false } })
  const routes = plan(prices, p, { from: outpost }).routes
  assert.equal(routes.length, 1)
  assert.equal(routes[0].go.usedLot, 54)
  assert.deepEqual(plan(prices, p, { from: city }).routes, [])
  assert.deepEqual(plan(prices, { ...p, excluded: [outpost] }).routes, [])
  assert.deepEqual(plan(prices, { ...p, excluded: [port] }, { from: outpost }).routes, [])
})

test('进货书是上限，最佳解可以不用书，或优先分配单边，最多十本', () => {
  const cramped = plan(market, profile({ maxLot: 10, maxRestock: 10 }), { from: city }).routes[0]
  assert.equal(cramped.go.restock + cramped.back.restock, 0)
  assert.deepEqual(cramped.go.combinations, [{ name: '发动机', buyLot: 10, availableLot: 18, profit: 21890 }])
  const large = plan(market, profile({ maxLot: 9999, maxRestock: 50 }), { from: port }).routes[0]
  assert.deepEqual([large.go.restock, large.back.restock], [0, 10])
  assert.equal(large.score, Math.round(large.profit / (large.fatigue + 33 * 10)))
})

test('仅在未知货改变首选或分书时追问，替代结论等于按未解锁重新规划', () => {
  const p = profile({ maxRestock: 2 })
  const before = JSON.stringify([market, p])
  assert.equal(plan(market, p, { from: city }).question, undefined)
  const { routes, question } = plan(market, p, { from: city, ask: true })
  assert.deepEqual([routes[0].go.restock, routes[0].back.restock], [2, 0])
  assert.deepEqual([question.city, question.product], [city, '发动机'])
  assert.deepEqual([question.alternative.go.restock, question.alternative.back.restock], [0, 2])
  const blocked = { ...p, unlocked: { '修格里城/发动机': false } }
  assert.deepEqual(question.alternative, plan(market, blocked, { from: city }).routes[0])
  for (const patch of [{ maxRestock: 0 }, { allUnlocked: true }, { unlocked: { '修格里城/发动机': true } }]) {
    assert.equal(plan(market, { ...p, ...patch }, { from: city, ask: true }).question, undefined)
  }
  assert.equal(JSON.stringify([market, p]), before)
})

test('首选受锁定影响时切换城市，不重复列往返方向，排行只给前三', () => {
  const targets = [city, '曼德矿场', '淘金乐园', '铁盟哨站']
  const prices = {
    啤酒: { buy: { [port]: { price: 50 } }, sell: Object.fromEntries(targets.map(c => [c, { price: 75 }])) },
    发动机: market.发动机,
    铁矿石: { buy: { 曼德矿场: { price: 30 }, 淘金乐园: { price: 30 } }, sell: { [port]: { price: 80 } } },
    弹丸加速装置: offer('铁盟哨站', port, 100, 200),
  }
  const { routes, question } = plan(prices, profile(), { ask: true })
  assert.equal(routes.length, 3)
  assert.equal(new Set(routes.map(r => [r.from, r.to].sort().join('/'))).size, 3)
  assert.ok(routes[0].score > routes[1].score && routes[1].score >= routes[2].score)
  assert.equal(question.product, '发动机')
  assert.deepEqual(question.alternative, routes[1])
})

test('行情不全、亏损、异常数字及武林源都不产生普通往返路线', () => {
  for (const sell of [0, 1, Number.NaN, Infinity]) {
    assert.deepEqual(plan({ ...market, 斑节虾: offer(port, city, 100, sell) }, profile()).routes, [])
  }
  const prices = { 红茶: offer(city, '武林源', 100, 500), 家用机器人: offer('武林源', city, 100, 500) }
  assert.deepEqual(plan(prices, profile({ allUnlocked: true })).routes, [])
})

test('波克士任意已开档每段减一，满共振显式零覆盖，返回可不抬砍', () => {
  const p = { ...createTradeProfile(), maxRestock: 0 }
  for (const level of [1, 3, 5]) {
    const route = plan(market, { ...p, roles: { 波克士: level } }, { from: city }).routes[0]
    assert.equal(route.go.fatigue, 66)
    assert.equal(route.returnBargain, false)
    assert.equal(route.back.fatigue, 26)
  }
  const full = { ...p, maxRoles: true }
  assert.equal(plan(market, full).routes[0].go.fatigue, 66)
  assert.equal(plan(market, { ...full, roles: { 波克士: 0 } }).routes[0].go.fatigue, 67)
})

test('同一档案的装车、税后利润与公共算法一致，个人查询不依赖或改写公共计算状态', () => {
  const p = { ...createTradeProfile(), maxRoles: true, defaultPrestige: 20, maxLot: 1136,
    maxRestock: 2, roles: { 波克士: 0 } }
  const baseline = JSON.stringify(BotConfig)
  setPublicData(true)
  const publicLegs = disabled => calculateOneGraphBuyCombinations(market, BotConfig.maxLot,
    { ...BotConfig.bargain, disabled }, BotConfig.prestige, BotConfig.roles, BotConfig.productUnlockStatus,
    BotConfig.events, [city, port])
  const reference = publicLegs(false)
  const result = plan(market, p, { from: city })
  const first = result.routes[0]
  assert.deepEqual(first.go, reference[city][port][first.go.restock])
  assert.deepEqual(first.back, publicLegs(!first.returnBargain)[port][city][first.back.restock])
  assert.equal(Object.keys(reference[city][port]).length, 51)
  setPublicData(false)
  assert.deepEqual(plan(market, p, { from: city }), result)
  assert.equal(JSON.stringify(BotConfig), baseline)
})
