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
  tradeCityMaster, tradeRoles, tradeRoleTiers, tradeGoods, needsTradeUnlock } = bundle.exports

test('batch settings accept common QQ separators, aliases and traditional text', () => {
  const first = edit(fresh(), '跑商设置', '仓600 全城10 7港20 3书')
  assert.deepEqual(first.prestige, { 七号自由港: 20 })
  const second = edit(first, '跑商设置', '貨倉 ８００，铁盟声望18级、全局加购15%\n0书;红茶战争开')
  assert.equal(second.maxLot, 800)
  assert.equal(second.maxRestock, 0)
  assert.equal(second.globalBonus, 15)
  assert.equal(second.redTea, true)
  assert.deepEqual(second.prestige, { 七号自由港: 20, 修格里城: 18 })
  const third = edit(second, '跑商设置', '容量=301 全城12 荒原6 议价12% 抬价0 贸易等级 30级 红茶关')
  assert.deepEqual(third.prestige, { 修格里城: 6 })
  assert.equal(third.defaultPrestige, 12)
  assert.equal(third.maxLot, 301)
  assert.equal(third.bargainPercent, 12)
  assert.equal(third.raisePercent, 0)
  assert.equal(third.tradeLevel, 30)
  assert.equal(third.redTea, false)
})

test('砍价、抬价和议价支持一位小数，可省略百分号并分开填写', () => {
  const p = edit(fresh(), '跑商设置', '砍3.1% 抬 2.1 贸易80')
  assert.equal(p.bargainPercent, 3.1)
  assert.equal(p.raisePercent, 2.1)
  assert.equal(p.tradeLevel, 80)
  const next = edit(p, '跑商设置', '砍价 ０．１％ 抬价19.9')
  assert.equal(next.bargainPercent, 0.1)
  assert.equal(next.raisePercent, 19.9)
  for (const [text, value] of [['议价 3.1%', 3.1], ['议价2.1', 2.1], ['议价 20.0', 20], ['议价0.0%', 0]]) {
    assert.deepEqual(edit(next, '跑商设置', text), { ...next, bargainPercent: value, raisePercent: value })
  }
  for (const input of ['砍20.1', '抬21', '议价100', '贸易0', '贸易81', '贸易1.5']) {
    assert.throws(() => edit(p, '跑商设置', input), /目标|贸易等级/)
  }
  assert.throws(() => edit(p, '跑商设置', '贸易10 砍疲劳8'), /自动计算/)
  assert.equal(p.tradeLevel, 80)
  const names = list(edit(p, '跑商共振', '卡塔斯4 莉薇娅4 霖5'), '跑商乘员', '议价')
  assert.match(names, /砍价次数.*卡塔斯4/)
  assert.match(names, /失败减耗.*莉薇娅4/)
  assert.match(names, /首次成功率.*霖5/)
  assert.ok(names.length < 450)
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
  assert.deepEqual(p.unlocked, { '修格里城/发动机': false })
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
      const editable = needsTradeUnlock(city, name)
      assert.ok(shown.includes((i + 1) + '. ' + name + ' · ' + (editable ? '未解锁' : '常驻')), city + name)
      const changed = edit(fresh(), '跑商解锁', city + ' ' + (i + 1))
      assert.deepEqual(changed.unlocked, editable ? { [city + '/' + name]: true } : {})
    }
    if (!names.some(name => needsTradeUnlock(city, name))) {
      assert.doesNotMatch(shown, /跑商解锁|估/)
      continue
    }
    const example = shown.match(/「跑商解锁 ([^」]+)」/)?.[1]
    assert.ok(example?.startsWith(city + ' '), city)
    const changed = edit(fresh(), '跑商解锁', example)
    assert.equal(Object.keys(changed.unlocked).length, example.split(' ').length - 1)
  }
  let p = edit(fresh(), '跑商解锁', '7港 7 8 -9 修格里 -1 +红茶')
  assert.deepEqual(p.unlocked, {
    '七号自由港/桦石发财树': true, '七号自由港/石墨烯': true, '七号自由港/人工晶花': false,
    '修格里城/发动机': false,
  })
  p = edit(p, '跑商投资', '7港 坚果0')
  p = edit(p, '跑商货量', '7港 坚果234')
  const shown = list(p, '跑商商品', '7港')
  assert.match(shown, /2\. 坚果 · 常驻 · 投资0 · 实测234/)
  assert.match(shown, /7\. 桦石发财树 · 已解锁/)
  assert.match(shown, /9\. 人工晶花 · 未解锁/)
  assert.doesNotMatch(shown, /估|公共设置/)
  const all = edit(p, '跑商解锁', '全商品解锁')
  assert.match(list(all, '跑商商品', '7港'), /9\. 人工晶花 · 已解锁/)
  assert.match(list(edit(all, '跑商解锁', '默认商品'), '跑商商品', '7港'), /7\. 桦石发财树 · 未解锁/)
  assert.doesNotMatch(shown, /发动机/)
  const before = JSON.parse(JSON.stringify(p))
  for (const n of ['0', '11', '123', '-123', '9999999999999999']) {
    assert.throws(() => edit(p, '跑商解锁', '7港 -7 ' + n), /商品编号/)
    assert.deepEqual(p, before)
  }
  assert.equal(edit(p, '跑商解锁', '7港 9默认').unlocked['七号自由港/人工晶花'], undefined)
})

test('常驻商品不能锁定，混合指令整条回滚，显式开放或恢复默认可清除旧记录', () => {
  const p = edit(fresh(), '跑商解锁', '修格里 -发动机')
  p.unlocked['七号自由港/海盐'] = false
  const before = JSON.parse(JSON.stringify(p))
  assert.match(list(p, '跑商商品', '7港'), /3\. 海盐 · 常驻/)
  for (const word of ['-3', '-海盐', '未解锁海盐', '锁定3']) {
    assert.throws(() => edit(p, '跑商解锁', '全商品解锁 7港 -7 ' + word), /海盐.*常驻.*不能锁定.*没保存.*「跑商商品 七号自由港」/)
    assert.deepEqual(p, before)
  }
  for (const word of ['3', '+3', '解锁海盐', '3默认', '海盐默认']) {
    assert.deepEqual(edit(p, '跑商解锁', '7港 ' + word).unlocked, { '修格里城/发动机': false })
  }
  assert.deepEqual(p, before)
})

test('全交易所进货量提升可用游戏原名和旧指令设置，不改变各站单品投资', () => {
  const p = edit(fresh(), '跑商投资', '修格里 发动机3')
  assert.equal(edit(p, '跑商设置', '加购56%').globalBonus, 56)
  assert.throws(() => edit(p, '跑商设置', '加购57%'), /56/)
  for (const field of ['全交易所进货量提升', '加购', '全局加购']) {
    const result = edit(p, '跑商设置', field + '3%')
    assert.deepEqual(result, { ...p, globalBonus: 3 })
  }
})

test('乘员列表只显示跑商生效档位，保留档案内的实际共振等级', () => {
  const p = edit(fresh(), '跑商共振', '满共振 朱利安3 无伊利亚德 波克士4')
  const port = list(p, '跑商乘员', '7港')
  assert.match(port, /朱利安1 .*斑节虾.*特产/)
  assert.match(port, /伊利亚德0 .*减税/)
  assert.match(port, /伊卡菈5 .*所有商品加购/)
  assert.match(port, /梅贝尔5 .*所有商品加购/)
  assert.match(port, /波克士1 .*行车疲劳/)
  assert.equal(p.roles.朱利安, 3)
  assert.equal(p.roles.波克士, 4)
  assert.doesNotMatch(port, /乌刹娜/)
  const launch = list(fresh(), '跑商乘员', '发射中心')
  assert.match(launch, /露比0 .*航天半导体/)
  assert.doesNotMatch(launch, /朱利安/)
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
  for (const name of tradeRoles) {
    if (tradeRoleTiers[name]) assert.equal(edit(fresh(), '跑商共振', name + '2').roles[name], 2, name)
    else assert.throws(() => edit(fresh(), '跑商共振', name + '2'), /不影响普通双城/, name)
  }
})

test('声望可以显式设为 0 级，附属站沿用主城，全城0 清空例外', () => {
  const p = edit(fresh(), '跑商设置', '全城15 7港0 铁盟声望0级')
  assert.equal(p.defaultPrestige, 15)
  assert.deepEqual(p.prestige, { 七号自由港: 0, 修格里城: 0 })
  assert.deepEqual(edit(p, '跑商设置', '全城0'), fresh())
})

test('unknown tokens, malformed values and range violations reject the entire edit', () => {
  const saved = edit(fresh(), '跑商设置', '全城17 海角13 排除铁盟 无露比')
  const before = JSON.parse(JSON.stringify(saved))
  for (const [command, cases] of Object.entries({
    跑商设置: ['仓0', '仓10000', '仓2.5', '仓600 7港21', '修格里1 全城21', '加购61', '议价101',
      '砍3.14%', '砍价 3.10', '砍3.1 抬价100.1', '抬 -0.1%', '议价.5', '议价1.', '砍1.1级', '抬价1e1',
      '抬疲劳101', '砍价疲劳 1.5', '抬疲劳2.0', '加购1.5%', '全城3.0', '7港 4.5', '1.5书',
      '20书', '满共振 随便', '恢复铁盟 __proto__3', '仓' + '0'.repeat(2001)],
    跑商共振: ['朱利安2 露比6', '仓600', '无不存在', '朱利安2.5', '砍价3.1'],
    跑商排除: ['清空 不存在', '武林源'],
    跑商解锁: ['修格里 红茶 不存在', '全商品解锁 7港', '铁盟 修格里 红茶'],
    跑商货量: ['修格里 红茶0', '修格里 红茶10000', '铁盟 红茶120', '修格里 红茶1.5'],
    跑商投资: ['红茶5', '修格里 红茶21', '修格里 红茶-1', '修格里 红茶 1.5'],
    无此指令: ['仓600'],
  })) {
    for (const args of cases) {
      assert.throws(() => edit(saved, command, args), Error, command + ' ' + args)
      assert.deepEqual(saved, before)
    }
  }
  assert.throws(() => edit(saved, '跑商设置', ''), /跑商配置帮助 2.*声望/)
})
