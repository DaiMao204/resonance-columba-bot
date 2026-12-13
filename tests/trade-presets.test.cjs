const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: `
      export { tradePresets } from './tools/trade-profile/presets'
      export { encodeTradeCode, decodeTradeCode } from './src/utils/trade-code'
      export { planPersonalRoutes } from './src/utils/personal-route'
      export { BotConfig } from './src/interfaces/player-config'
      export { createTradeProfile, isTradeGoodUnlocked, tradeCities, tradeCityMaster, tradeGoods } from './src/interfaces/trade-profile'
      export { PRODUCT_UNLOCK_CONDITIONS } from './src/data/products'
      export { products_default } from './src/data/data'
    `,
    resolveDir: path.resolve(__dirname, '..'), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'exports', 'require', source)(entry, entry.exports, require)
const { createTradeProfile, isTradeGoodUnlocked, tradePresets, tradeCities, tradeCityMaster, tradeGoods, PRODUCT_UNLOCK_CONDITIONS, BotConfig,
  products_default, encodeTradeCode, decodeTradeCode, planPersonalRoutes } = entry.exports
const { beginner, regular, graduate } = tradePresets
const stations = p => tradeCities.filter(city => !p.excluded.includes(city))
const startingCities = ['修格里城', '七号自由港', '曼德矿场']

test('刚入坑按主线 1-10 后的三个交易站、初始四节车厢和贸易 1 级计算', () => {
  assert.deepEqual(stations(beginner), startingCities)
  assert.equal(beginner.maxLot, 225)
  assert.equal(beginner.maxRestock, 3)
  assert.equal(beginner.defaultPrestige, 0)
  assert.equal(beginner.maxRoles, false)
  assert.deepEqual(beginner.roles, {})
  assert.equal(beginner.tradeLevel, 1)
  assert.equal(beginner.bargainPercent, 20)
  assert.equal(beginner.raisePercent, 20)
})

test('毕业预设沿用国服当前行情，所有普通站点和商品都开放，不叠加投资、加购或实测量', () => {
  assert.equal(graduate.maxLot, BotConfig.maxLot)
  assert.equal(graduate.tradeLevel, BotConfig.tradeLevel)
  assert.equal(graduate.maxRestock, BotConfig.onegraph.maxRestock)
  assert.equal(graduate.redTea, BotConfig.events.红茶战争.activated)
  for (const key of ['bargainPercent', 'raisePercent']) {
    assert.equal(graduate[key], BotConfig.bargain[key])
    assert.equal(graduate[key], BotConfig.returnBargain[key])
  }
  assert.deepEqual(graduate.excluded, [])
  assert.equal(graduate.maxRoles, true)
  assert.deepEqual(graduate.roles, {})
  assert.deepEqual([graduate.maxLot, graduate.maxRestock, graduate.defaultPrestige], [1136, 6, 20])
  assert.deepEqual([graduate.bargainPercent, graduate.raisePercent, graduate.tradeLevel], [20, 20, 80])
  assert.equal(graduate.allUnlocked, true)
  assert.deepEqual(graduate.unlocked, {})
  for (const city of tradeCities) {
    assert.equal(graduate.defaultPrestige, BotConfig.prestige[tradeCityMaster[city]], city)
    for (const name of tradeGoods[city]) assert.notEqual(BotConfig.productUnlockStatus[name], false, name)
  }
})

test('玩了一段时间包含五座主城和所属站点，共振和解锁留给玩家补填', () => {
  assert.deepEqual([regular.maxLot, regular.tradeLevel, regular.defaultPrestige, regular.maxRestock], [600, 40, 10, 6])
  assert.deepEqual(stations(regular).sort(), [
    ...startingCities, '澄明数据中心', '阿妮塔发射中心', '铁盟哨站', '阿妮塔战备工厂',
    '阿妮塔能源研究所', '荒原站', '淘金乐园',
  ].sort())
  assert.equal(regular.maxRoles, false)
  assert.deepEqual(regular.roles, {})
  assert.deepEqual([regular.bargainPercent, regular.raisePercent], [20, 20])
})

test('三套预设均不虚增单品加购', () => {
  assert.deepEqual(Object.keys(tradePresets).sort(), ['beginner', 'graduate', 'regular'])
  for (const p of Object.values(tradePresets)) {
    assert.deepEqual(p.prestige, {})
    assert.deepEqual(p.investments, {})
    assert.deepEqual(p.buyLots, {})
    assert.equal(p.globalBonus, 0)
  }
})

// 国服 HomeStationFactory.sellList 对照 HomeGoodsQuotationFactory.needItemNum（万铁盟币）。
// 全服发展度 needDevelopNum 不计入个人投资。两个站的弹丸加速装置分别记录。
const thresholds = {
  修格里城: ['修格里城', { 弹丸加速装置: 30, 汽配零件: 10, 发动机: 80 }],
  铁盟哨站: ['修格里城', { 防弹背心: 210, 弹丸加速装置: 30, 精钢: 20 }],
  荒原站: ['修格里城', { 孔雀石: 50, 琥珀: 130 }],
  七号自由港: ['七号自由港', { 人工晶花: 10, 石墨烯: 140, 桦石发财树: 70 }],
  阿妮塔能源研究所: ['七号自由港', { 阿妮塔101民用无人机: 50, 石墨烯电池: 210, 阿妮塔小型桦树发电机: 280, 家用太阳能电池组: 30 }],
  曼德矿场: ['曼德矿场', { 钛矿石: 20, 铁轨用特种钢材: 10, 图形加速卡: 110 }],
  淘金乐园: ['曼德矿场', { 青金石: 70, 沙金: 40 }],
  贡露城: ['贡露城', { 鱼子酱: 180, 高端护肤品: 110, 轻奢女装: 40, 火腿: 20 }],
  远星大桥: ['贡露城', { 碳纤维索: 300, 复合钢索: 100, 玄武岩纤维: 200 }],
  维蒂林场: ['贡露城', { 胡桃木: 70, 高山云杉: 290, 黑胡桃木座钟: 470 }],
  海角城: ['海角城', { 蕾丝连衣裙: 160, 学会书籍: 20, 单晶硅: 80 }],
  汇流塔: ['海角城', { 芳纶纤维: 40, 鱼肝油: 240, 学会纪念品: 120 }],
  岚心城: ['岚心城', { 刀具: 90, 岚心锦服: 360, 黑毛牛排: 180, 随身听: 30 }],
  栖羽站: ['岚心城', { 碳钢匕首: 120, 鹅绒: 60 }],
  澄明数据中心: ['澄明数据中心', { 花呢上衣: 210, 银矿石: 30, 游戏机: 50, 游戏卡带: 10 }],
  阿妮塔战备工厂: ['澄明数据中心', { 火澄石: 180, 负片炮弹: 70, 抗污染防护服: 40 }],
  阿妮塔发射中心: ['阿妮塔发射中心', { 航天半导体: 320, 太阳电池阵: 160, 蜂窝防热烧蚀材料: 80, 高导热陶瓷: 40 }],
}

test('新档、刚入坑和中档只锁定 53 项个人投资商品和 1 项任务商品，毕业预设全开', () => {
  const locked = {}
  for (const [city, [master, goods]] of Object.entries(thresholds)) {
    assert.equal(tradeCityMaster[city], master, city)
    for (const [name, amount] of Object.entries(goods)) {
      const key = city + '/' + name
      assert.ok(tradeGoods[city].includes(name), key)
      assert.equal(PRODUCT_UNLOCK_CONDITIONS[master][name].invest, amount * 10000, key)
      locked[key] = false
    }
  }
  assert.equal(Object.keys(locked).length, 53)
  // HomeGoodsQuotationFactory 84707788 需要任务 81003448。石油的增产任务不限制购买。
  locked['塔图站/全合成基础油'] = false
  for (const p of [createTradeProfile(), beginner, regular, graduate]) {
    assert.equal(p.allUnlocked, p === graduate)
    assert.deepEqual(p.unlocked, {})
    for (const city of tradeCities) {
      for (const name of tradeGoods[city]) {
        const key = city + '/' + name
        assert.equal(isTradeGoodUnlocked(p, key), p === graduate || !Object.hasOwn(locked, key), key)
      }
    }
  }
})

test('三份预设都能通过 QQ 指令无损回读，按基础报价只从已开放的城市和商品中选货', () => {
  const quotes = values => Object.fromEntries(Object.entries(values || {}).filter(([, price]) => price > 0)
    .map(([city, price]) => [city, { price }]))
  const prices = Object.fromEntries(products_default.map(p => [p.name, { buy: quotes(p.buyPrices), sell: quotes(p.sellPrices) }]))
  for (const [name, profile] of Object.entries(tradePresets)) {
    const code = encodeTradeCode(profile)
    assert.ok(('跑商导入 ' + code).length < 1000, name)
    const p = decodeTradeCode(code)
    assert.deepEqual(p, profile)
    const { routes } = planPersonalRoutes(prices, p)
    assert.ok(routes.length > 0, name)
    for (const r of routes) {
      assert.ok(r.go.restock + r.back.restock <= p.maxRestock)
      for (const [city, leg] of [[r.from, r.go], [r.to, r.back]]) {
        assert.ok(stations(p).includes(city), city)
        assert.ok(leg.usedLot > 0 && leg.usedLot <= p.maxLot)
        for (const product of leg.combinations) assert.ok(isTradeGoodUnlocked(p, city + '/' + product.name))
      }
    }
    if (profile === beginner) {
      assert.deepEqual([routes[0].from, routes[0].to].sort(), ['七号自由港', '曼德矿场'])
      assert.ok(routes[0].go.combinations.concat(routes[0].back.combinations).some(item => item.name === '电子配件'))
    }
  }
})
