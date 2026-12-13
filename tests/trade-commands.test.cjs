const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { buildSync } = require('esbuild')

// Load the actual parser and city/role/product tables without starting Koishi.
const source = buildSync({
  stdin: {
    contents: "export * from './utils/trade-commands'; export * from './interfaces/trade-profile'; export * from './utils/trade-code'",
    resolveDir: path.resolve(__dirname, '../src'), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('module', 'require', source)(bundle, require)
const { parseTradeEdit: edit, parseTradeQuery: query, formatTradeList: list, createTradeProfile: fresh,
  tradeCityMaster, tradeRoles, tradeRoleTiers, tradeGoods, tradeGoodPrestige, needsTradeUnlock, isTradeGoodUnlocked,
  encodeTradeCode, decodeTradeCode } = bundle.exports
const imported = settings => decodeTradeCode(encodeTradeCode({ ...fresh(), ...settings }))

test('batch settings accept common QQ separators, aliases and traditional text', () => {
  const first = edit(fresh(), '跑商设置', '仓600 全城10 7港20 3书')
  assert.deepEqual(first.prestige, { 七号自由港: 20 })
  const second = edit(first, '跑商设置', '貨倉 ８００，铁盟声望18级、0书\n红茶战争开')
  assert.equal(second.maxLot, 800)
  assert.equal(second.maxRestock, 0)
  assert.equal(second.globalBonus, first.globalBonus)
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

test('配置页导入的商品记录在 QQ 修改其他字段后保持不变', () => {
  const settings = {
    globalBonus: 15, allUnlocked: true, unlocked: { '修格里城/发动机': false },
    investments: { '修格里城/红茶': 0, '修格里城/发动机': 3, '铁盟哨站/弹丸加速装置': 20 },
    buyLots: { '铁盟哨站/弹丸加速装置': 30 },
  }
  const p = imported(settings)
  assert.deepEqual(p, { ...fresh(), ...settings })
  let updated = edit(p, '跑商设置', '仓600 全城20 红茶开')
  updated = edit(updated, '跑商共振', '满共振 朱利安3')
  updated = edit(updated, '跑商排除', '海角')
  for (const [key,value] of Object.entries(settings)) assert.deepEqual(updated[key], value, key)
  assert.match(list(updated, '跑商商品', '修格里'), /发动机 · 未解锁 · 投资3$/m)
  assert.match(list(updated, '跑商商品', '修格里'), /红茶 · 常驻 · 投资0 · 143件$/m)
  assert.match(list(updated, '跑商商品', '铁盟'), /弹丸加速装置 · 已解锁 · 投资20 · 30件（实测）$/m)
})

test('按站查询商品只读，保留编号、状态和配置页填入的数值', () => {
  for (const command of ['跑商商品', '跑商乘员']) {
    const overview = list(fresh(), command, '')
    for (const city of Object.keys(tradeGoods)) assert.ok(overview.includes(city))
    assert.throws(() => list(fresh(), command, '7港 海角'))
    assert.equal(list(fresh(), command, '武林'), list(fresh(), command, '武林源'))
  }
  for (const [city, names] of Object.entries(tradeGoods)) {
    const shown = list(fresh(), '跑商商品', city)
    assert.doesNotMatch(shown, /跑商解锁|跑商货量|跑商投资|按编号改解锁/)
    const [title, ...lines] = shown.split('\n')
    assert.equal(title, city + '商品 · 单批可购买量')
    assert.equal(lines.length, names.length)
    for (const [i, name] of names.entries()) {
      const manual = needsTradeUnlock(city, name)
      const level = tradeGoodPrestige[city + '/' + name]
      const state = [manual && '未解锁', level && '需声望' + level + '级'].filter(Boolean).join('，') || '常驻'
      const prefix = (i + 1) + '. ' + name + ' · ' + state + ' · 投资0'
      assert.ok(lines[i].startsWith(prefix), city + name)
      if (manual || level) assert.equal(lines[i], prefix)
      else assert.match(lines[i].slice(prefix.length), /^ · [1-9]\d*件$/)
    }
  }
  const p = imported({
    unlocked: { '七号自由港/桦石发财树': true, '七号自由港/石墨烯': true, '七号自由港/人工晶花': false, '修格里城/发动机': false },
    investments: { '七号自由港/坚果': 0 }, buyLots: { '七号自由港/坚果': 234 },
  })
  const before = JSON.parse(JSON.stringify(p))
  const shown = list(p, '跑商商品', '7港')
  assert.match(shown, /2\. 坚果 · 常驻 · 投资0 · 234件（实测）$/m)
  assert.match(shown, /7\. 桦石发财树 · 已解锁/)
  assert.match(shown, /9\. 人工晶花 · 未解锁/)
  assert.doesNotMatch(shown, /估|公共设置|发动机/)
  assert.deepEqual(p, before)
  const all = imported({ allUnlocked: true })
  assert.match(list(all, '跑商商品', '7港'), /9\. 人工晶花 · 已解锁/)
  assert.match(list(fresh(), '跑商商品', '7港'), /7\. 桦石发财树 · 未解锁/)
})

test('商品单批数量不受排除城市、仓容和进货书影响，投资按站点计算，实测不叠加加购', () => {
  const p = {
    ...fresh(), maxLot: 1, maxRestock: 10, excluded: ['修格里城', '铁盟哨站'],
    allUnlocked: true, investments: { '修格里城/弹丸加速装置': 10 },
  }
  const city = list(p, '跑商商品', '修格里')
  assert.match(city, /红茶 · 常驻 · 投资0 · 30件$/m)
  assert.match(city, /弹丸加速装置 · 已解锁 · 投资10 · 27件$/m)
  assert.match(list(p, '跑商商品', '铁盟'), /弹丸加速装置 · 已解锁 · 投资0 · 18件$/m)
  const redTea = { ...p, redTea: true }
  assert.match(list(redTea, '跑商商品', '修'), /红茶 · 常驻 · 投资0 · 45件$/m)
  const measured = { ...redTea, maxRoles: true, buyLots: { '修格里城/红茶': 52 } }
  assert.match(list(measured, '跑商商品', '修'), /红茶 · 常驻 · 投资0 · 52件（实测）$/m)
})

test('编辑器整段读写商品、乘员和议价名单，不再暴露旧商品编辑指令', () => {
  const { scanTs } = require('../tools/copy-editor/typescript.cjs')
  const file = 'src/utils/trade-commands.ts'
  const code = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
  const rows = scanTs(file, code)
  const replies = rows.filter(r => r.fn === 'formatTradeList' && !r.binding)
  const haggle = replies.filter(r => r.guards.some(g => g.includes("words[0]==='议价'")))
  assert.equal(haggle.length, 1)
  assert.equal(haggle[0].text.split('\n').length, 10)
  const members = replies.filter(r => r.guards.includes("command==='跑商乘员'"))
  assert.equal(members.length, 1)
  assert.match(members[0].text, /\{城市\}.*\n\{乘员列表\}\n.*跑商乘员 议价/)
  const goods = replies.filter(r => r.text.includes('{商品列表}'))
  assert.equal(goods.length, 1)
  const [entry] = goods
  assert.match(entry.text, /^\{城市\}.*\n\{商品列表\}$/)
  assert.deepEqual(entry.optionalVariables, [])
  assert.throws(() => entry.encode('{城市}商品\n{商品列表}\n{示例}'))
  const shortened = '{城市}商品\n{商品列表}'
  const edited = code.slice(0, entry.start) + entry.encode(shortened) + code.slice(entry.end)
  const restored = scanTs(file, edited).find(r => r.text === shortened)
  const reinserted = edited.slice(0, restored.start) + restored.encode(entry.text) + edited.slice(restored.end)
  assert.deepEqual(scanTs(file, reinserted).map(row => row.text), rows.map(row => row.text))
  assert.ok(rows.every(r => r.fn !== 'editGoods' && !/跑商解锁|跑商货量|跑商投资/.test(r.text)))
})

test('旧商品指令不能通过名称、编号、批量或恢复默认方式改写档案', () => {
  const p = imported({
    allUnlocked: true, unlocked: { '修格里城/发动机': false },
    investments: { '修格里城/发动机': 2 }, buyLots: { '修格里城/红茶': 120 },
  })
  const before = JSON.parse(JSON.stringify(p))
  for (const [command, cases] of Object.entries({
    跑商解锁: ['全商品解锁', '默认商品', '7港 7 8 -9', '修格里 +发动机', '修格里 发动机默认'],
    跑商投资: ['修格里 发动机3', '修格里 发动机默认', '修格里 发动机2 铁盟 弹丸加速装置20'],
    跑商货量: ['修格里 红茶 121', '修格里 红茶默认', '武林 龙井茶21'],
  })) {
    for (const args of cases) {
      assert.throws(() => edit(p, command, args), /没认出这条指令/)
      assert.deepEqual(p, before)
    }
  }
})

test('跑商设置禁用解锁开关和投资加购别名，混入合法设置时整条拒绝', () => {
  const p = imported({ globalBonus: 15, unlocked: { '修格里城/发动机': true } })
  const before = JSON.parse(JSON.stringify(p))
  const disabled = ['全商品解锁', '默认商品', '全商品解鎖', '全局加購３％']
  for (const field of ['全交易所进货量提升', '加购', '全局加购']) {
    disabled.push(field + '3%', field + ' 56', field + '0')
  }
  for (const word of disabled) {
    assert.throws(() => edit(p, '跑商设置', word), /没认出这条设置/)
    assert.throws(() => edit(p, '跑商设置', '仓800 7港18 ' + word + ' 贸易60'), /没认出这条设置/)
    assert.deepEqual(p, before)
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
  for (const command of ['我的行情', '我的行情明细']) {
    assert.throws(() => query('7港 修格里', command), new RegExp(command + ' 7港 3书'))
    for (const args of ['1书 2书', '11书', '不存在']) assert.throws(() => query(args, command))
  }
})

test('交子和修武区分优先级数字与用书上限，重复参数或试图改站时拒绝查询', () => {
  for (const name of ['交子', '修武']) {
    for (const command of ['我的' + name, '我的详细' + name, '我的' + name + '明细']) {
      assert.deepEqual(query('0书', command), { mixed: { name, mode: '1' }, maxRestock: 0 })
      for (const mode of ['0', '1', '2']) {
        const expected = { mixed: { name, mode }, maxRestock: 10 }
        assert.deepEqual(query('10书', command + mode), expected)
        assert.deepEqual(query(mode + ' 10书', command), expected)
      }
      for (const args of ['0 1', '3', '7港', '11书', '1书 2书']) assert.throws(() => query(args, command))
      assert.throws(() => query('2', command + '0'))
    }
  }
})

test('武林源和武林都可指定起点、排除恢复和修改乘员，导入的商品任务与声望分别保存', () => {
  for (const city of ['武林源', '武林']) {
    assert.deepEqual(query('从' + city + '出发 2书'), { from: '武林源', maxRestock: 2 })
    const disabled = edit(fresh(), '跑商排除', city)
    assert.deepEqual(disabled.excluded, ['武林源'])
    assert.deepEqual(edit(disabled, '跑商设置', '恢复' + city), fresh())
    assert.deepEqual(edit(disabled, '跑商排除', '-' + city), fresh())
  }
  let p = edit(imported({
    unlocked: { '武林源/龙井茶': true, '武林源/明前龙井': true },
    investments: { '武林源/龙井茶': 4 }, buyLots: { '武林源/龙井茶': 21 },
  }), '跑商设置', '武林声望6 蓝鹊儿4 美琪5')
  assert.match(list(p, '跑商乘员', '武林'), /蓝鹊儿4 .*特产.*减税/)
  assert.match(list(p, '跑商乘员', '武林源'), /美琪4 .*家用机器人/)
  assert.match(list(p, '跑商商品', '武林'), /龙井茶 · 需声望7级 · 投资4 · 档案实测21件$/m)
  assert.equal(isTradeGoodUnlocked(p, '武林源/龙井茶'), false)
  assert.equal(isTradeGoodUnlocked(p, '武林源/明前龙井'), true)
  p = edit(p, '跑商设置', '武林源7')
  assert.equal(isTradeGoodUnlocked(p, '武林源/龙井茶'), true)
  assert.match(list(p, '跑商商品', '武林源'), /龙井茶 · 已解锁 · 投资4 · 21件（实测）$/m)
})

test('all supported stations, goods and roles round-trip by their official names', () => {
  for (const [city, master] of Object.entries(tradeCityMaster)) {
    assert.equal(edit(fresh(), '跑商设置', city + '13').prestige[master], 13, city)
    const buyLots = Object.fromEntries(tradeGoods[city].map(goods => [city + '/' + goods, 8]))
    const p = imported({ buyLots })
    assert.deepEqual(p.buyLots, buyLots)
    const shown = list(p, '跑商商品', city)
    for (const goods of tradeGoods[city]) {
      const suffix = isTradeGoodUnlocked(p, city + '/' + goods) ? ' · 8件（实测）' : ' · 档案实测8件'
      assert.ok(shown.split('\n').some(row => row.includes('. ' + goods + ' ·') && row.endsWith(suffix)), city + goods)
    }
  }
  for (const name of tradeRoles) {
    if (tradeRoleTiers[name]) assert.equal(edit(fresh(), '跑商共振', name + '2').roles[name], 2, name)
    else assert.throws(() => edit(fresh(), '跑商共振', name + '2'), /不影响跑商/, name)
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
    跑商排除: ['清空 不存在', '武林源 不存在'],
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
