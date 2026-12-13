const assert = require('node:assert/strict')
const test = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: `
      export * from './utils/personal-route'
      export { formatTradeList } from './utils/trade-commands'
      export * from './utils/trade-haggle'
      export * from './utils/mixed-route'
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
const { planPersonalRoutes: plan, formatTradeList, createTradeProfile, calculateOneGraphBuyCombinations,
  tradeRoleTiers, tradeRoleTier, BotConfig, setPublicData } = bundle.exports

const city = '修格里城', port = '七号自由港'
const profile = (patch = {}) => ({
  ...createTradeProfile(), defaultPrestige: 10, maxRestock: 0, bargainPercent: 0, raisePercent: 0, ...patch,
})
const offer = (from, to, buy, sell) => ({
  buy: { [from]: { price: buy } }, sell: { [to]: { price: sell } },
})
const market = {
  发动机: offer(city, port, 100, 2400),
  红茶: offer(city, port, 100, 125),
  斑节虾: offer(port, city, 100, 200),
}

// 这些单品路线不使用进货书，仓容足够装下一整批。
function checkListedLot(p, station, name, usedLot) {
  const line = formatTradeList(p, '跑商商品', station).split('\n').find(row => row.includes('. ' + name + ' ·'))
  assert.equal(Number(/ · (\d+)件(?:（实测）)?$/.exec(line)?.[1]), usedLot, station + line)
}

test('0 级声望没有加购，修格里城税率 10%、七号自由港税率 7%，单城 0 级覆盖默认值', () => {
  const prices = { 红茶: offer(city, port, 1000, 3000), 斑节虾: offer(port, city, 1000, 3000) }
  const zero = { ...createTradeProfile(), maxRestock: 0, bargainPercent: 0, raisePercent: 0 }
  const first = plan(prices, zero, { from: city }).routes[0]
  assert.deepEqual([first.go.usedLot, first.back.usedLot], [30, 35])
  assert.equal(first.go.profit, 30 * (2000 - 100 - 140))
  assert.equal(first.back.profit, 35 * (2000 - 70 - 200))
  const overrides = profile({ prestige: { [city]: 0, [port]: 0 } })
  assert.deepEqual(plan(prices, overrides, { from: city }).routes[0], first)
  const one = plan(prices, profile({ defaultPrestige: 1 }), { from: city }).routes[0]
  assert.equal(one.go.usedLot, 33)
})

test('去回程都允许不议价，单次增益抵不过疲劳时不强行抬砍', () => {
  const prices = { 红茶: offer(city, port, 100, 500), 斑节虾: offer(port, city, 100, 200) }
  const p = profile({ maxLot: 1, defaultPrestige: 0, bargainPercent: 3.1, raisePercent: 2.1 })
  const first = plan(prices, p, { from: city }).routes[0]
  assert.deepEqual(first, plan(prices, { ...p, bargainPercent: 0, raisePercent: 0 }, { from: city }).routes[0])
  assert.equal(first.go.profit, 362)
  assert.equal(first.go.fatigue, 27)
})

test('单程可只砍不抬，起点反转后砍价发生在回程，得分不变', () => {
  const prices = { 红茶: offer(city, port, 470, 500), 斑节虾: offer(port, city, 100, 200) }
  const p = { ...createTradeProfile(), maxLot: 1, maxRestock: 0 }
  const route = plan(prices, p, { from: city }).routes[0]
  assert.deepEqual([route.go.buyAttempts, route.go.sellAttempts, route.back.buyAttempts, route.back.sellAttempts], [2, 0, 0, 0])
  assert.equal(route.fatigue, 70)
  const reverse = plan(prices, p, { from: port }).routes[0]
  assert.deepEqual(reverse.back, route.go)
  assert.deepEqual(reverse.go, route.back)
  assert.equal(reverse.score, route.score)
})

test('塔图站声望不提高石油货量，也不减税', () => {
  const tatu = '塔图站'
  const prices = { 石油: offer(tatu, port, 1000, 3000), 斑节虾: offer(port, tatu, 1000, 3000) }
  const run = level => plan(prices, profile({ prestige: { [tatu]: level } }), { from: tatu }).routes[0]
  assert.ok(run(0).go.usedLot > 0)
  assert.deepEqual(run(20), run(0))
})

test('议价每个结果独立取整再计入期望，全部失败倒挂时没有负卖出税', () => {
  const prices = { 红茶: offer(city, port, 500, 490), 斑节虾: offer(port, city, 100, 125) }
  const p = { ...createTradeProfile(), tradeLevel: 80, maxRestock: 0, maxLot: 1 }
  const { go } = plan(prices, p, { from: city }).routes[0]
  assert.deepEqual([go.buyAttempts, go.sellAttempts], [2, 2])
  const chances = [0.1089, 0.5092, 0.3819]
  let expected = 0
  for (const [i, buy] of [500, 445, 400].entries()) {
    for (const [j, sell] of [490, 539, 588].entries()) {
      const spread = sell - buy
      expected += chances[i] * chances[j] * Math.round(spread - Math.max(0, spread) * 0.07 - buy * 0.10)
    }
  }
  assert.ok(Math.abs(go.profit - expected) < 1e-9)
  assert.equal(go.combinations[0].profit, go.profit)
})

test('直接用旧档案算路线时，常驻商品即使被误标为未解锁也能装车', () => {
  const prices = { 红茶: offer(city, port, 100, 500), 斑节虾: offer(port, city, 100, 200) }
  const p = profile({ buyLots: { '修格里城/红茶': 9 } })
  const expected = plan(prices, p, { from: city }).routes
  assert.equal(expected[0].go.usedLot, 9)
  const unlocked = { '修格里城/红茶': false, '七号自由港/斑节虾': false }
  assert.deepEqual(plan(prices, { ...p, unlocked }, { from: city }).routes, expected)
})

test('主城声望、特税、双向减税和活动加购分别计入对应货品', () => {
  const prices = { 红茶: offer(city, port, 1000, 2000), 斑节虾: offer(port, city, 1000, 2000) }
  const p = profile({ prestige: { [city]: 20 }, redTea: true, roles: { 隼: 5, 朱利安: 5 } })
  const first = plan(prices, p, { from: city }).routes[0]
  // 修格里城声望 20 税 5%，隼减 1%，红茶再减 5%。七号自由港声望 10 税 4.5%。
  assert.equal(first.go.usedLot, 105)
  checkListedLot(p, city, '红茶', first.go.usedLot)
  assert.equal(first.go.profit, 105 * 965)
  assert.equal(first.back.usedLot, 84)
  checkListedLot(p, port, '斑节虾', first.back.usedLot)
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
  const p = profile({ globalBonus: 10, unlocked: { [key]: true }, investments: { [key]: 8 }, roles: { 露比: 4 } })
  const run = patch => plan(prices, { ...p, ...patch }, { from: launch })
  const computed = run({}).routes[0].go.usedLot
  assert.equal(computed, 9) // round(3 × (1 + 100% + 10% + 8 × 5%)) + 1
  checkListedLot(p, launch, '航天半导体', computed)
  const buyLots = { [key]: 2 }
  const measured = run({ buyLots })
  assert.equal(measured.routes[0].go.usedLot, 2)
  checkListedLot({ ...p, buyLots }, launch, '航天半导体', measured.routes[0].go.usedLot)
  assert.deepEqual(run({ buyLots: { [key]: 2 }, allUnlocked: true, unlocked: { [key]: false } }).routes, [])
})

test('全交易所增益跨站生效，单品投资只影响本站指定商品，和全交易所增益相加', () => {
  const outpost = '铁盟哨站'
  const prices = {
    弹丸加速装置: { buy: { [city]: { price: 20 }, [outpost]: { price: 20 } }, sell: { [port]: { price: 250 } } },
    红茶: offer(city, port, 100, 150),
    啤酒: { buy: { [port]: { price: 10 } }, sell: { [city]: { price: 30 }, [outpost]: { price: 30 } } },
  }
  const settings = profile({ defaultPrestige: 0, allUnlocked: true, investments: { '修格里城/弹丸加速装置': 10 } })
  function lots(from, globalBonus) {
    const { go } = plan(prices, { ...settings, globalBonus }, { from }).routes[0]
    return Object.fromEntries(go.combinations.map(x => [x.name, x.buyLot]))
  }
  // 国服报价 84700010 和 84700994 的基础量都是 18，修格里城红茶基础量 30。
  assert.deepEqual(lots(city, 0), { 弹丸加速装置: 27, 红茶: 30 })
  assert.deepEqual(lots(outpost, 0), { 弹丸加速装置: 18 })
  assert.deepEqual(lots(city, 10), { 弹丸加速装置: 29, 红茶: 33 })
  assert.deepEqual(lots(outpost, 10), { 弹丸加速装置: 20 })
  assert.deepEqual(lots(city, 56), { 弹丸加速装置: 37, 红茶: 47 })
  assert.deepEqual(lots(city, 60), lots(city, 56))
  settings.investments['修格里城/弹丸加速装置'] = 20
  assert.deepEqual(lots(city, 0), { 弹丸加速装置: 36, 红茶: 30 })
})

test('同名货物分站记录，附属站沿用主城声望，排除交易站和指定起点独立生效', () => {
  const outpost = '铁盟哨站'
  const prices = {
    弹丸加速装置: { buy: { [city]: { price: 20 }, [outpost]: { price: 20 } }, sell: { [port]: { price: 250 } } },
    啤酒: { buy: { [port]: { price: 10 } }, sell: { [city]: { price: 30 }, [outpost]: { price: 30 } } },
  }
  const p = profile({ prestige: { [city]: 20 }, unlocked: { '铁盟哨站/弹丸加速装置': true } })
  const routes = plan(prices, p, { from: outpost }).routes
  assert.equal(routes.length, 1)
  assert.equal(routes[0].go.usedLot, 54)
  assert.deepEqual(plan(prices, p, { from: city }).routes, [])
  assert.deepEqual(plan(prices, { ...p, excluded: [outpost] }).routes, [])
  assert.deepEqual(plan(prices, { ...p, excluded: [port] }, { from: outpost }).routes, [])
})

test('进货书是上限，最佳解可以不用书，或优先分配单边，最多十本', () => {
  const cramped = plan(market, profile({ allUnlocked: true, maxLot: 10, maxRestock: 10 }), { from: city }).routes[0]
  assert.equal(cramped.go.restock + cramped.back.restock, 0)
  assert.deepEqual(cramped.go.combinations, [{ name: '发动机', buyLot: 10, availableLot: 18, profit: 21890 }])
  const large = plan(market, profile({ allUnlocked: true, maxLot: 9999, maxRestock: 50 }), { from: port }).routes[0]
  assert.deepEqual([large.go.restock, large.back.restock], [0, 10])
  assert.equal(large.score, Math.round(large.profit / (large.fatigue + 33 * 10)))
})

test('每档独立比较精确用书数，小货仓不用书最优也保留其余档位', () => {
  const p = profile({ maxLot: 10, maxRestock: 10 })
  const { routes, bestByRestock } = plan(market, p, { from: city })
  assert.equal(routes[0], bestByRestock[0])
  assert.equal(bestByRestock.length, 11)
  for (const [books, route] of bestByRestock.entries()) {
    assert.equal(route.from, city)
    assert.equal(route.go.restock + route.back.restock, books)
    assert.equal(route.profit, routes[0].profit)
    assert.equal(route.score, Math.round(route.profit / (route.fatigue + 33 * books)))
  }
  assert.deepEqual(plan(market, { ...p, excluded: [port] }).bestByRestock, [])
})

test('需要解锁的商品默认不装车，单独解锁或全开后重新分书，手动锁定优先', () => {
  const p = profile({ allUnlocked: true, maxRestock: 2 })
  const before = JSON.stringify([market, p])
  const { routes, bestByRestock } = plan(market, p, { from: city })
  assert.deepEqual(bestByRestock.map(r => [r.go.restock, r.back.restock]), [[0, 0], [1, 0], [2, 0]])
  assert.deepEqual([routes[0].go.restock, routes[0].back.restock], [2, 0])
  const locked = plan(market, { ...p, unlocked: { '修格里城/发动机': false } }, { from: city })
  assert.deepEqual(locked.bestByRestock.map(r => [r.go.restock, r.back.restock]), [[0, 0], [0, 1], [0, 2]])
  assert.equal(locked.routes[0], locked.bestByRestock[2])
  const fresh = { ...p, allUnlocked: false }
  assert.deepEqual(plan(market, fresh, { from: city }), locked)
  assert.deepEqual(plan(market, { ...fresh, investments: { '修格里城/发动机': 20 },
    buyLots: { '修格里城/发动机': 100 } }, { from: city }), locked)
  const unlocked = plan(market, { ...fresh, unlocked: { '修格里城/发动机': true } }, { from: city })
  assert.deepEqual(unlocked.routes, routes)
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
  const { routes } = plan(prices, profile({ allUnlocked: true }))
  assert.equal(routes.length, 3)
  assert.equal(new Set(routes.map(r => [r.from, r.to].sort().join('/'))).size, 3)
  assert.ok(routes[0].score > routes[1].score && routes[1].score >= routes[2].score)
  const locked = plan(prices, profile({ allUnlocked: true, unlocked: { '修格里城/发动机': false } }))
  assert.deepEqual(locked.routes[0], routes[1])
})

test('行情不全、亏损、异常数字及武林源都不产生普通往返路线', () => {
  for (const sell of [0, 1, Number.NaN, Infinity]) {
    assert.deepEqual(plan({ ...market, 斑节虾: offer(port, city, 100, sell) }, profile()).routes, [])
  }
  const prices = { 红茶: offer(city, '武林源', 100, 500), 家用机器人: offer('武林源', city, 100, 500) }
  assert.deepEqual(plan(prices, profile({ allUnlocked: true })).routes, [])
})

test('武林源按单价折算交子，整批税额取整，卖出只对正差价收税，反向出发不改变得分', () => {
  const prices = { 红茶: offer(city, '武林源', 101, 411), 杭白菊: offer('武林源', city, 109, 310) }
  const run = (patch, from = city) => plan(prices, profile({ defaultPrestige: 0, maxLot: 3, ...patch }), { from, crossPrices: prices }).routes[0]
  const r = run({})
  // 3 件红茶的成本 303 + 30，交子收入 21×3 - round((21-5)×3×15%)。
  assert.deepEqual([r.go.cost, r.go.income], [333, 56])
  // 杭白菊按 5 交子买入，卖回修格里城的成本基准仍为 109 铁盟币。
  assert.deepEqual([r.back.cost, r.back.income], [17, 870])
  assert.deepEqual(r.mixed, { jiaozi: 39, tiemeng: 537, jiaoziScore: 7, tiemengScore: 4 })
  assert.equal(r.profit, 39 * 20 + 537)
  assert.equal(r.fatigue, 120)
  assert.equal(r.score, 11)
  const reverse = run({}, '武林源')
  assert.deepEqual([reverse.go, reverse.back, reverse.mixed], [r.back, r.go, r.mixed])
  assert.equal(run({ roles: { 波克士: 1 } }).fatigue, 118)
  assert.equal(run({ redTea: true }).go.cost, 333)
  assert.equal(run({ excluded: ['武林源'] }), undefined)
  assert.equal(run({ excluded: [city] }, '武林源'), undefined)
})

test('单程可以折亏，整趟必须两种货币都严格盈利，交子取整后持平也剔除', () => {
  const run = sell => {
    const prices = { 红茶: offer(city, '武林源', 500, sell), 杭白菊: offer('武林源', city, 200, 1100) }
    return plan(prices, profile({ maxLot: 1, defaultPrestige: 0 }), { crossPrices: prices }).routes[0]
  }
  const r = run(410)
  assert.ok(r.go.profit < 0)
  assert.deepEqual([r.go.income, r.back.cost, r.mixed.jiaozi, r.mixed.tiemeng], [21, 12, 9, 460])
  assert.equal(run(249), undefined)
})

test('武林源声望只增加议价次数与商品解锁，买量、税率和成功率不随等级增加', () => {
  const { haggleRules } = bundle.exports
  const prices = { 红茶: offer(city, '武林源', 100, 3000), 杭白菊: offer('武林源', city, 400, 2000) }
  const run = patch => plan(prices, profile({ defaultPrestige: 0, ...patch }), { crossPrices: prices }).routes[0]
  const high = { prestige: { 武林源: 20 } }
  assert.deepEqual(run(high), run({}))
  for (const side of ['buy', 'sell']) {
    assert.equal(haggleRules(profile(high), '武林源')[side].attempts, 5)
    const low = haggleRules(profile({ defaultPrestige: 0 }), '武林源')[side]
    assert.equal(low.attempts, 2)
    assert.equal(haggleRules(profile(high), '武林源')[side].rateBonus, low.rateBonus)
  }
  const base = run({}).back
  assert.equal(base.usedLot, 45)
  assert.equal(run({ globalBonus: 56 }).back.usedLot, 45)
  assert.equal(run({ roles: { 蓝鹊儿: 1 } }).back.usedLot, 54)
  assert.equal(run({ roles: { 蓝鹊儿: 5 } }).back.usedLot, 59)
  assert.equal(run({ wulinyuan: { tax: 20 } }).back.cost, 945)
  assert.equal(run({ wulinyuan: { bonus: 8, class3: 10, class2: 20 } }).back.usedLot, 94)
  assert.equal(run({ wulinyuan: { bonus: 8, class3: 10 }, buyLots: { '武林源/杭白菊': 15 } }).back.usedLot, 15)
})

test('两种龙井先叠加当地基础量再算任务分类与单品投资，声望和任务任一不足不进货', () => {
  for (const [name, amount] of [['龙井茶', 45], ['明前龙井', 23]]) {
    const key = '武林源/' + name
    const prices = { 红茶: offer(city, '武林源', 100, 3000), [name]: offer('武林源', city, 400, 2000) }
    const p = profile({
      unlocked: { [key]: true }, investments: { [key]: 10 }, wulinyuan: { longjing: 9, mingqian: 6, class3: 10 },
      globalBonus: 56,
    })
    const run = patch => plan(prices, { ...p, ...patch }, { crossPrices: prices }).routes[0]
    const usedLot = run({}).back.usedLot
    assert.equal(usedLot, amount)
    checkListedLot({ ...p, excluded: ['武林源'] }, '武林源', name, usedLot)
    assert.equal(run({ unlocked: {} }), undefined)
    if (name === '龙井茶') assert.equal(run({ prestige: { 武林源: 6 } }), undefined)
  }
})

test('国服 84 名乘员按实际跑商效果分档，原始等级向下匹配', () => {
  // 以图鉴 80900001 的 UnitFactory.homeSkillList 和 21 个交易站的在售品交叉核对。
  const groups = [
    [[0, 1], '星花 斯洛卡伊 陈书闲 波克士 苍叶 那由他 宵月'],
    [[0, 4], '雷火 艾略特 静流 多萝西·瑰晨 山岚 海因里希 伊索斯 帕拉笛 金子小姐 莱卡吉亚 朵拉弥丝 伊洛娜·暮光 阿尔喀娜 跳鼠 美琪'],
    [[0, 1, 4], '朱利安 狮鬃 卡莲'],
    [[0, 1, 5], '魇 伊尔 夏尔 静流·逐夏 佩罗塔 无名 涟 克洛伊 伊卡菈 梅贝尔 海伦娜 切茜娅 时萝 拉妲 夏娜 迪妮莎 菲妮娅·烁梦 朱月 爱丽丝 索玛 冯·里奈 薇尔岚'],
    [[0, 4, 5], '塞西尔 多萝西 菲妮娅 瓦伦汀 甘雅 妮蔻拉 卡洛琳 罗洁尔·定格 爱弥儿 夏洛蒂 瑞瓦'],
    [[0, 1, 4, 5], '叶珏 隼 雅莱 罗洁尔 马吉拉·星仪 真咲 伊利亚德 沃斯托克 露比 婕丝&西蒙 黛丝莉 闻笙 奈弥 苔妮 乌刹娜 安菲娅 嘉尔 卡塔斯 约书亚 马吉拉 莉薇娅 霖 伊洛娜 赫卡蒂 蒂丝塔尔 蓝鹊儿'],
  ]
  const expected = Object.fromEntries(groups.flatMap(([tiers, names]) => names.split(' ').map(name => [name, tiers])))
  assert.deepEqual(tradeRoleTiers, expected)
  for (const [role, tiers] of Object.entries(expected)) {
    for (let level = 0; level <= 5; level++) {
      assert.equal(tradeRoleTier(role, level), Math.max(...tiers.filter(n => n <= level)), role + level)
    }
  }
})

test('梅贝尔和伊卡菈的全商品加购按各自最高已达档位相加，仓容由玩家实填', () => {
  const prices = { 红茶: offer(city, port, 100, 500), 斑节虾: offer(port, city, 100, 200) }
  const run = roles => plan(prices, profile({ defaultPrestige: 0, roles }), { from: city }).routes[0]
  assert.equal(run({ 梅贝尔: 1 }).go.usedLot, 33)
  assert.deepEqual(run({ 梅贝尔: 4 }), run({ 梅贝尔: 1 }))
  assert.equal(run({ 梅贝尔: 5 }).go.usedLot, 35)
  assert.equal(run({ 梅贝尔: 5, 伊卡菈: 5 }).go.usedLot, 39)
  assert.deepEqual(BotConfig.roles.梅贝尔, { resonance: 5 })
})

test('波克士任意已开档每段减一，满共振显式零覆盖，返回可不抬砍', () => {
  const p = { ...createTradeProfile(), allUnlocked: true, maxRestock: 0 }
  for (const level of [1, 3, 5]) {
    const route = plan(market, { ...p, roles: { 波克士: level } }, { from: city }).routes[0]
    assert.equal(route.go.fatigue, 26)
    assert.equal(route.back.buyAttempts + route.back.sellAttempts, 0)
    assert.equal(route.back.fatigue, 26)
  }
  const full = { ...p, maxRoles: true }
  assert.equal(plan(market, full).routes[0].go.fatigue, 26)
  assert.equal(plan(market, { ...full, roles: { 波克士: 0 } }).routes[0].go.fatigue, 27)
})

test('同一档案的装车、税后利润与公共算法一致，个人查询不依赖或改写公共计算状态', () => {
  const p = { ...createTradeProfile(), maxRoles: true, allUnlocked: true, defaultPrestige: 20, maxLot: 1136,
    maxRestock: 2, roles: { 波克士: 0 }, bargainPercent: 0, raisePercent: 0, redTea: BotConfig.events.红茶战争.activated }
  const baseline = JSON.stringify(BotConfig)
  setPublicData(true)
  const publicLegs = disabled => calculateOneGraphBuyCombinations(market, BotConfig.maxLot,
    { ...BotConfig.bargain, disabled }, BotConfig.prestige, BotConfig.roles, BotConfig.productUnlockStatus,
    BotConfig.events, [city, port])
  const reference = publicLegs(true)
  const result = plan(market, p, { from: city })
  const first = result.routes[0]
  assert.deepEqual(first.go, { ...reference[city][port][first.go.restock], buyAttempts: 0, sellAttempts: 0 })
  assert.deepEqual(first.back, { ...reference[port][city][first.back.restock], buyAttempts: 0, sellAttempts: 0 })
  assert.equal(Object.keys(reference[city][port]).length, 51)
  setPublicData(false)
  assert.deepEqual(plan(market, p, { from: city }), result)
  assert.equal(JSON.stringify(BotConfig), baseline)
})
