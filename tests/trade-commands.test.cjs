const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

// Load the actual parser and city/role/product tables without starting Koishi.
const source = buildSync({
  stdin: {
    contents: "export * from './utils/trade-commands'; export * from './interfaces/trade-profile'",
    resolveDir: path.resolve(__dirname, '../src'), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('module', 'require', source)(bundle, require)
const { parseTradeEdit: edit, parseTradeQuery: query, formatTradeList: list, createTradeProfile: fresh,
  tradeCityMaster, tradeRoles, tradeGoods } = bundle.exports

test('batch settings accept common QQ separators, aliases and traditional text', () => {
  const first = edit(fresh(), '跑商设置', '仓600 全城10 7港20 3书')
  assert.deepEqual(first.prestige, { 七号自由港: 20 })
  const second = edit(first, '跑商设置', '貨倉 ８００，铁盟声望18级、全局加购15%\n0书;红茶战争开')
  assert.equal(second.maxLot, 800)
  assert.equal(second.maxRestock, 0)
  assert.equal(second.globalBonus, 15)
  assert.equal(second.redTea, true)
  assert.deepEqual(second.prestige, { 七号自由港: 20, 修格里城: 18 })
  const third = edit(second, '跑商设置', '容量=301 全城12 荒原6 议价12% 抬价0 砍疲劳30 抬疲劳0 红茶关')
  assert.deepEqual(third.prestige, { 修格里城: 6 })
  assert.equal(third.defaultPrestige, 12)
  assert.equal(third.maxLot, 301)
  assert.equal(third.bargainPercent, 12)
  assert.equal(third.raisePercent, 0)
  assert.equal(third.bargainFatigue, 30)
  assert.equal(third.raiseFatigue, 0)
  assert.equal(third.redTea, false)
})

test('resonance edits preserve actual levels and explicit zero, support named exceptions', () => {
  const initial = edit(fresh(), '跑商共振', '满共振 无露比 朱利安3 波克士 5 无名2')
  assert.equal(initial.maxRoles, true)
  assert.deepEqual(initial.roles, { 露比: 0, 朱利安: 3, 波克士: 5, 无名: 2 })
  const next = edit(initial, '跑商设置', '零共振 多萝西瑰晨4')
  assert.equal(next.maxRoles, false)
  assert.deepEqual(next.roles, { '多萝西·瑰晨': 4 })
  assert.equal(initial.roles.朱利安, 3)
})

test('per-station overrides distinguish locked, zero, absent and measured quantity', () => {
  let p = edit(fresh(), '跑商解锁', '全商品解锁 修格里 -发动机 +红茶')
  assert.equal(p.allUnlocked, true)
  assert.deepEqual(p.unlocked, { '修格里城/发动机': false, '修格里城/红茶': true })
  p = edit(p, '跑商投资', '修格里/红茶0 发动机3 铁盟 弹丸加速装置20')
  assert.deepEqual(p.investments, { '修格里城/红茶': 0, '修格里城/发动机': 3, '铁盟哨站/弹丸加速装置': 20 })
  p = edit(p, '跑商货量', '修格里 红茶 120 铁盟 弹丸加速装置 30')
  p = edit(p, '跑商货量', '修格里 红茶默认')
  assert.deepEqual(p.buyLots, { '铁盟哨站/弹丸加速装置': 30 })
  assert.equal(p.investments['修格里城/红茶'], 0)
  p = edit(p, '跑商解锁', '默认商品')
  assert.deepEqual(p.unlocked, {})
  assert.equal(p.allUnlocked, false)
})

test('lists show only one station and unlock numbers follow that exact station order', () => {
  for (const command of ['跑商商品', '跑商乘员']) {
    const overview = list(fresh(), command, '')
    for (const city of Object.keys(tradeGoods)) assert.ok(overview.includes(city))
    assert.throws(() => list(fresh(), command, '7港 海角'))
    assert.throws(() => list(fresh(), command, '武林源'))
  }
  for (const [city, names] of Object.entries(tradeGoods)) {
    const shown = list(fresh(), '跑商商品', city)
    for (const [i, name] of names.entries()) {
      assert.ok(shown.includes((i + 1) + '. ' + name + ' · 估'), city + name)
      const changed = edit(fresh(), '跑商解锁', city + ' ' + (i + 1))
      assert.deepEqual(changed.unlocked, { [city + '/' + name]: true })
    }
  }
  let p = edit(fresh(), '跑商解锁', '7港 1 2 -3 修格里 -1 +红茶')
  assert.deepEqual(p.unlocked, {
    '七号自由港/啤酒': true, '七号自由港/坚果': true, '七号自由港/海盐': false,
    '修格里城/发动机': false, '修格里城/红茶': true,
  })
  p = edit(p, '跑商投资', '7港 坚果0')
  p = edit(p, '跑商货量', '7港 坚果234')
  const shown = list(p, '跑商商品', '7港')
  assert.match(shown, /2\. 坚果 · 开 · 投资0 · 实测234/)
  assert.match(shown, /3\. 海盐 · 锁/)
  assert.doesNotMatch(shown, /发动机/)
  const before = JSON.parse(JSON.stringify(p))
  for (const n of ['0', '11', '123', '-123', '9999999999999999']) {
    assert.throws(() => edit(p, '跑商解锁', '7港 -1 ' + n), /商品编号/)
    assert.deepEqual(p, before)
  }
  assert.equal(edit(p, '跑商解锁', '7港 3默认').unlocked['七号自由港/海盐'], undefined)
})

test('station members include local, flat, special, tax, global and fatigue skills at real profile levels', () => {
  const p = edit(fresh(), '跑商共振', '满共振 朱利安3 无伊利亚德 波克士4')
  const port = list(p, '跑商乘员', '7港')
  assert.match(port, /朱利安3 .*斑节虾.*特产/)
  assert.match(port, /伊利亚德0 .*减税/)
  assert.match(port, /伊卡菈5 .*全局加购/)
  assert.match(port, /波克士4 .*行车疲劳/)
  assert.doesNotMatch(port, /乌刹娜/)
  const launch = list(fresh(), '跑商乘员', '发射中心')
  assert.match(launch, /露比0 .*航天半导体/)
  assert.doesNotMatch(launch, /朱利安3/)
  for (const city of Object.keys(tradeGoods)) {
    assert.ok(list(p, '跑商乘员', city).length < 450, city)
    assert.ok(list(p, '跑商商品', city).length < 450, city)
  }
})

test('漏填站名时示例能直接执行，只有解锁可以填商品编号', () => {
  for (const [command, hint] of [['跑商解锁', '商品名或编号'], ['跑商投资', '商品名和投资等级'], ['跑商货量', '商品名和实测货量']]) {
    assert.throws(() => edit(fresh(), command, '7港'), new RegExp(hint))
    assert.throws(() => edit(fresh(), command, '未知'), error => {
      const example = error.message.match(/「([^」]+)」/)?.[1]
      assert.ok(example?.startsWith(command + ' '))
      assert.doesNotThrow(() => edit(fresh(), command, example.slice(command.length + 1)))
      return true
    })
  }
})

test('exclude and restore operate on stations and query overrides remain optional', () => {
  let p = edit(fresh(), '跑商设置', '排除海角城')
  p = edit(p, '跑商排除', '海角 汇流塔')
  assert.deepEqual(p.excluded, ['海角城', '汇流塔'])
  p = edit(p, '跑商排除', '恢复海角')
  assert.deepEqual(p.excluded, ['汇流塔'])
  assert.deepEqual(edit(p, '跑商排除', '清空').excluded, [])
  assert.deepEqual(query(''), {})
  assert.deepEqual(query('7港 3书'), { from: '七号自由港', maxRestock: 3 })
  assert.deepEqual(query('0书 从铁盟出发'), { from: '铁盟哨站', maxRestock: 0 })
  for (const args of ['7港 港', '1书 2书', '11书', '武林源', '不存在']) assert.throws(() => query(args))
})

test('all supported stations, goods and roles round-trip by their official names', () => {
  for (const [city, master] of Object.entries(tradeCityMaster)) {
    assert.equal(edit(fresh(), '跑商设置', city + '13').prestige[master], 13, city)
    for (const goods of tradeGoods[city]) {
      assert.equal(edit(fresh(), '跑商货量', city + ' ' + goods + '8').buyLots[city + '/' + goods], 8, city + goods)
    }
  }
  for (const name of tradeRoles) assert.equal(edit(fresh(), '跑商共振', name + '2').roles[name], 2, name)
})

test('unknown tokens, malformed values and range violations reject the entire edit', () => {
  const saved = edit(fresh(), '跑商设置', '全城17 海角13 排除铁盟 无露比')
  const before = JSON.parse(JSON.stringify(saved))
  for (const [command, cases] of Object.entries({
    跑商设置: ['仓0', '仓10000', '仓2.5', '仓600 7港0', '修格里1 全城21', '加购61', '议价101',
      '抬疲劳101', '20书', '满共振 随便', '恢复铁盟 __proto__3', '仓' + '0'.repeat(2001)],
    跑商共振: ['朱利安2 露比6', '仓600', '无不存在'],
    跑商排除: ['清空 不存在', '武林源'],
    跑商解锁: ['修格里 红茶 不存在', '全商品解锁 7港', '铁盟 修格里 红茶'],
    跑商货量: ['修格里 红茶0', '修格里 红茶10000', '铁盟 红茶120'],
    跑商投资: ['红茶5', '修格里 红茶21', '修格里 红茶-1'],
    无此指令: ['仓600'],
  })) {
    for (const args of cases) {
      assert.throws(() => edit(saved, command, args), Error, command + ' ' + args)
      assert.deepEqual(saved, before)
    }
  }
  assert.throws(() => edit(saved, '跑商设置', ''), /跑商帮助 2.*声望/)
})
