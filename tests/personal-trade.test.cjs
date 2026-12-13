const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { Context, h } = require('koishi')
const sqlite = require('@koishijs/plugin-database-sqlite').default

// Use Koishi's command parser and Minato's actual SQLite driver without connecting a QQ bot.
const source = buildSync({
  stdin: {
    contents: "export * from './src/personal-trade'; export {products_default} from './src/data/data'; export {tradePresets} from './tools/trade-profile/presets'; export {encodeTradeCode} from './src/utils/trade-code'; export {createTradeProfile} from './src/interfaces/trade-profile'",
    resolveDir: path.join(__dirname, '..'), loader: 'ts',
  },
  platform: 'node', bundle: true, write: false, external: ['koishi'],
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('require', 'module', 'exports', source)(require, bundle, bundle.exports)
const { products_default, registerPersonalTrade, isPersonalTradeMessage, shortDetailDenial, tradePresets, encodeTradeCode, createTradeProfile, marketHaggle } = bundle.exports

test('议价简写分别处理去回程、单项、两项和不议价，8 次写满', () => {
  const leg = (buyAttempts, sellAttempts) => ({ buyAttempts, sellAttempts })
  const label = (go, back = go) => marketHaggle({ go: leg(...go), back: leg(...back) })
  assert.equal(label([8, 8], [1, 8]), '去程满抬砍 回程砍1抬满')
  assert.equal(label([3, 4], [8, 7]), '去程砍3抬4 回程砍满抬7')
  assert.equal(label([8, 0], [0, 8]), '去程砍满 回程抬满')
  assert.equal(label([0, 4], [3, 0]), '去程抬4 回程砍3')
  assert.equal(label([0, 0], [7, 7]), '去程不抬砍 回程砍7抬7')
  assert.equal(label([8, 8]), '满抬砍')
  assert.equal(label([3, 4]), '每程砍3抬4')
  assert.equal(label([0, 0]), '不抬砍')
})

const pricesOf = obj => Object.fromEntries(Object.entries(obj || {}).filter(([, n]) => n > 0).map(([city, price]) => [city, { price }]))
const baseline = Object.fromEntries(products_default.map(p => [p.name, { buy: pricesOf(p.buyPrices), sell: pricesOf(p.sellPrices) }]))
const players = { alice: '1443197830', bob: '110000002', carol: '110000003' }
const groups = { group: '220000001', other: '220000002', short: '220000003', steam: '220000004' }

const routeProfile = {
  ...createTradeProfile(), maxLot: 600, defaultPrestige: 10, prestige: { 七号自由港: 20 },
  maxRestock: 3, tradeLevel: 60, allUnlocked: true,
}
async function importProfile(send, profile, prefix = '') {
  assert.match(await send(prefix + '跑商导入 ' + encodeTradeCode(profile)), /尚未保存/)
  const reply = await send(prefix + '跑商导入 确认')
  assert.match(reply, /已导入/)
  return reply
}

async function setup(t, useDatabase = true, editorUrl) {
  const ctx = new Context({ prefix: [''] })
  const state = { prices: baseline, stale: false }
  if (useDatabase) ctx.plugin(sqlite, { path: ':memory:' })
  registerPersonalTrade(ctx, {
    editorUrl,
    prices: () => state.prices,
    crossPrices: () => state.crossPrices,
    output: text => state.prices ? (state.stale ? '缓存行情 ' : '') + text : '尚未就绪',
    steam: s => s.channelId === groups.steam,
    short: s => s.channelId === groups.short && s.userId !== players.alice,
  })
  await ctx.start()
  t.after(() => ctx.stop())
  async function send(message, player = 'alice', group = 'group', platform = 'onebot', messageId) {
    // 这里直接调用命令，保留原消息中的 @。完整的消息分发见 admin-trade-target.test.cjs。
    const [name, ...args] = message.replace(/^@\d+\s+/, '').split(' ')
    const session = {
      app: ctx, platform, userId: players[player], channelId: groups[group], guildId: groups[group], isDirect: false, selfId: 'local',
      elements: h.parse(message),
      event: { message: { id: messageId } },
      user: { authority: 1, permissions: [] }, channel: { permissions: [] },
      text: key => key, resolve: value => value,
    }
    const command = ctx.$commander.get(name)
    assert.ok(command, name)
    const argv = command.parse(args.join(' '))
    return command.execute({ ...argv, session })
  }
  if (useDatabase) {
    for (const group of ['group', 'other']) assert.match(await send('跑商授权 ' + players.bob, 'alice', group), /已授权/)
    assert.match(await send('跑商授权 ' + players.carol, 'alice', 'steam'), /已授权/)
  }
  return {
    send, state, command: name => ctx.$commander.get(name),
    rows: () => ctx.database.get('resonance_trade_profile', {}),
    corrupt: player => ctx.database.set('resonance_trade_profile', { uid: players[player] }, { settings: 'bad' }),
  }
}

test('坏档案的重置示例保留代操作目标，照发仍需确认', async t => {
  const { send, corrupt, rows } = await setup(t)
  await send('跑商设置 仓735')
  await send('跑商设置 仓600', 'bob')
  await corrupt('bob')
  const before = await rows()
  const prefix = '@' + players.bob + ' '
  const reply = await send(prefix + '跑商档案')
  assert.ok(reply.includes('「' + prefix + '跑商重置」删除旧档'))
  assert.ok((await send(prefix + '跑商重置')).includes('「' + prefix + '跑商重置 确认」'))
  assert.match(await send('跑商档案', 'bob'), /「跑商重置」删除旧档/)
  assert.deepEqual(await rows(), before)
})

test('试算出错时如实回复保存和导入结果，已写入的档案可直接查询', async t => {
  const { send, state } = await setup(t)
  state.prices = new Proxy({}, { ownKeys() { throw new Error('offline failure') } })
  assert.match(await send('跑商设置 仓735'), /已保存[\s\S]*试算失败/)
  assert.match(await send('跑商档案'), /735仓/)
  assert.match(await send(await send('跑商导出'), 'bob'), /尚未保存/)
  assert.match(await send('跑商导入 确认', 'bob'), /已导入[\s\S]*试算失败/)
  assert.match(await send('跑商档案', 'bob'), /735仓/)
  assert.match(await send('跑商导入 确认', 'bob'), /没有待确认/)
})

test('first use, per-user and per-platform storage, simultaneous partial edits and invalid draft rollback', async t => {
  const { send, rows } = await setup(t)
  assert.match(await send('我的行情'), /还没有.*档案/)
  assert.match(await send('跑商设置 仓600 全城10 7港20 3书'), /已保存.*600仓/)
  assert.match(await send('跑商档案', 'bob'), /还没有/)
  assert.match(await send('跑商档案', 'alice', 'group', 'other'), /只对获授权的\s*QQ\s*账号开放/)
  assert.match(await send('跑商档案', 'alice', 'other'), /七号自由港20/)
  await Promise.all([send('跑商设置 仓350'), send('跑商共振 朱利安3', 'alice', 'other')])
  const before = await rows()
  assert.equal(before.length, 1)
  assert.match(await send('跑商档案'), /350仓[\s\S]*跑商共振 朱利安 1/)
  await send('跑商设置 仓400 全城88')
  assert.deepEqual(await rows(), before)
})

test('武林源开关只刷新跨币报价也能换榜，玩家排除、恢复、指定起点和试算互不干扰', async t => {
  const { send, state } = await setup(t)
  const crossPrices = {
    红茶: { buy: { 修格里城: { price: 100 } }, sell: { 武林源: { price: 100000 } } },
    杭白菊: { buy: { 武林源: { price: 100 } }, sell: { 修格里城: { price: 80000 } } },
  }
  await send('跑商设置 全城0 0书')
  await send('跑商设置 全城0 0书', 'bob')
  const ordinary = await send('我的行情')
  assert.doesNotMatch(ordinary, /武林源/)
  assert.match(await send('我的行情 武林源'), /暂无可用报价/)
  state.crossPrices = crossPrices
  const top = await send('我的行情')
  assert.match(top, /^自身.*第一名[\s\S]+修格里城 往返 武林源（交子折算 \d+，铁盟币 \d+）/)
  assert.ok((await send('我的详细行情')).includes(top.split('\n\n')[1]))
  assert.match(await send('我的行情 武林源'), /武林源 往返 修格里城/)
  await send('跑商排除 武林源')
  assert.equal(await send('我的行情'), ordinary)
  assert.match(await send('我的行情 武林源'), /已排除武林源/)
  assert.equal(await send('我的行情', 'bob'), top)
  assert.match(await send('跑商排除 恢复武林源'), /交子约.+铁盟币约/)
  assert.equal(await send('我的行情'), top)
  state.crossPrices = undefined
  assert.equal(await send('我的行情'), ordinary)
})

// 修格里城两边均衡，七号自由港卖到武林源更赚，澄明数据中心收购杭白菊更贵。
function personalMixedPrices() {
  const outward = (city, price) => ({ buy: { [city]: { price: 100 } }, sell: { 武林源: { price } } })
  return {
    罐头: outward('修格里城', 3000),
    啤酒: outward('七号自由港', 3400),
    火车玩具: outward('澄明数据中心', 900),
    杭白菊: {
      buy: { 武林源: { price: 100 } },
      sell: pricesOf({ 修格里城: 3000, 七号自由港: 900, 澄明数据中心: 3400 }),
    },
  }
}

test('我的行情明细默认跟随第一名，指定书数看该档的实际装车量，反向出发会对调两程', async t => {
  const { send, state, rows } = await setup(t)
  const offer = (from, to, price) => ({ buy: pricesOf({ [from]: 100 }), sell: pricesOf({ [to]: price }) })
  state.prices = {
    红茶: offer('修格里城', '七号自由港', 2100),
    罐头: offer('修格里城', '七号自由港', 800),
    发动机: offer('修格里城', '七号自由港', 99999), // 未解锁
    啤酒: offer('七号自由港', '修格里城', 600),
    斑节虾: offer('七号自由港', '修格里城', 500),
  }
  await importProfile(send, {
    ...createTradeProfile(), maxLot: 100, maxRestock: 2, bargainPercent: 0, raisePercent: 0,
    buyLots: { '修格里城/红茶': 25, '修格里城/罐头': 28, '七号自由港/啤酒': 20, '七号自由港/斑节虾': 10 },
  })
  const before = await rows()
  const top = await send('我的行情')
  const ranking = await send('我的详细行情')
  assert.match(top, /1书路线 .*1\+0 不抬砍 修格里城 往返 七号自由港/)
  assert.match(ranking, /2书路线 .*2\+0 不抬砍 修格里城 往返 七号自由港/)
  assert.doesNotMatch(top + ranking, /×|装载|红茶|斑节虾/)
  assert.ok(isPersonalTradeMessage('我的行情明细 7港 4书'))
  // 1 书时罐头能买 56 件，但扣除 50 件红茶后只剩 50 仓。
  const best = await send('我的行情明细')
  assert.equal(best, '修格里城 往返 七号自由港\n\n去程 1书 不抬砍\n红茶 ×50\n罐头 ×50\n装载 100/100\n\n回程 0书 不抬砍\n啤酒 ×20\n斑节虾 ×10\n装载 30/100')
  assert.equal(await send('我的行情明细 1书'), best)
  assert.match(await send('我的行情明细 0书'), /去程 0书 不抬砍\n红茶 ×25\n罐头 ×28\n装载 53\/100/)
  assert.match(await send('我的行情明细 2书'), /去程 2书 不抬砍\n红茶 ×75\n罐头 ×25\n装载 100\/100/)
  // 反向且超过档案用书上限，回程高利润货已装满，不再列出罐头。
  assert.equal(await send('我的行情明细 7港 4书'),
    '七号自由港 往返 修格里城\n\n去程 1书 不抬砍\n啤酒 ×40\n斑节虾 ×20\n装载 60/100\n\n回程 3书 不抬砍\n红茶 ×100\n装载 100/100')
  assert.equal(await send('我的行情'), top)
  assert.equal(await send('我的详细行情'), ranking)
  state.stale = true
  assert.equal(await send('我的行情明细'), '缓存行情 ' + best)
  state.prices = undefined
  assert.equal(await send('我的行情明细'), '尚未就绪')
  assert.deepEqual(await rows(), before)
})

test('个人交子和修武明细取各自目标的冠军，指定书数或从武林源出发时使用对应的货物', async t => {
  const { send, state, rows } = await setup(t)
  state.prices = state.crossPrices = personalMixedPrices()
  await send('跑商设置 仓110 议价0 2书')
  const before = await rows()
  for (const name of ['我的交子明细', '我的修武明细']) {
    for (const suffix of ['', '0', '1', '2']) assert.ok(isPersonalTradeMessage(name + suffix))
    assert.equal(await send(name), await send(name + '1'))
    assert.equal(await send(name + '0'),
      '修格里城 往返 武林源\n\n去程 1书 不抬砍\n罐头 ×90\n装载 90/110\n\n回程 1书 不抬砍\n杭白菊 ×90\n装载 90/110')
  }
  assert.match(await send('我的交子明细'), /^七号自由港 往返 武林源\n\n去程 1书 不抬砍\n啤酒 ×110/)
  assert.match(await send('我的交子明细2'), /^澄明数据中心 往返 武林源[\s\S]*回程 1书 不抬砍\n杭白菊 ×90/)
  assert.equal(await send('我的交子明细2 3书'),
    '澄明数据中心 往返 武林源\n\n去程 0书 不抬砍\n火车玩具 ×40\n装载 40/110\n\n回程 3书 不抬砍\n杭白菊 ×110\n装载 110/110')
  assert.match(await send('我的修武明细'), /^修格里城 往返 武林源\n\n去程 2书 不抬砍\n罐头 ×110/)
  assert.match(await send('我的修武明细2'), /^修格里城 往返 武林源[\s\S]*回程 2书 不抬砍\n杭白菊 ×110/)
  assert.match(await send('我的行情明细 武林源 0书'), /^武林源 往返 修格里城\n\n去程 0书 不抬砍\n杭白菊 ×45[\s\S]*回程 0书 不抬砍\n罐头 ×45/)
  for (const name of ['交子', '修武']) {
    assert.doesNotMatch(await send('我的' + name), /装载|×/)
    assert.doesNotMatch(await send('我的详细' + name), /装载|×/)
  }
  assert.deepEqual(await rows(), before)
})

test('跨币明细指定的用书档无双币盈利路线时，不借用其他档位', async t => {
  const { send, state } = await setup(t)
  // 0+0、1+1 都盈利，但只给一程加一本书会让另一种货币亏损。
  state.prices = state.crossPrices = {
    罐头: { buy: pricesOf({ 修格里城: 100 }), sell: pricesOf({ 武林源: 180 }) },
    杭白菊: { buy: pricesOf({ 武林源: 100 }), sell: pricesOf({ 修格里城: 180 }) },
  }
  await send('跑商设置 仓110 议价0 2书')
  for (const command of ['我的行情明细 武林源', '我的交子明细', '我的修武明细2']) {
    assert.match(await send(command + ' 0书'), /去程 0书[\s\S]*回程 0书/)
    const missing = await send(command + ' 1书')
    assert.match(missing, /1本书.*没有合适的路线/)
    assert.doesNotMatch(missing, /装载|×/)
    assert.match(await send(command + ' 2书'), /去程 1书[\s\S]*回程 1书/)
  }
})

test('个人交子三种排序分别选出不同城市，修武固定城市但重算用书分配，首选与详情一致', async t => {
  const { send, state, rows } = await setup(t)
  state.crossPrices = personalMixedPrices()
  state.prices = {
    ...state.crossPrices,
    红茶: { buy: pricesOf({ 修格里城: 100 }), sell: pricesOf({ 七号自由港: 50000 }) },
    斑节虾: { buy: pricesOf({ 七号自由港: 100 }), sell: pricesOf({ 修格里城: 50000 }) },
  }
  await send('跑商设置 仓110 议价0 2书')
  const saved = await rows()
  const ordinary = await send('我的行情')
  assert.match(ordinary, /修格里城 往返 七号自由港/)
  for (const [name, winners] of Object.entries({
    交子: ['1+1 不抬砍 修格里城', '1+0 不抬砍 七号自由港', '0+1 不抬砍 澄明数据中心'],
    修武: ['1+1 不抬砍 修格里城', '2+0 不抬砍 修格里城', '0+2 不抬砍 修格里城'],
  })) {
    const first = '我的' + name
    const details = '我的详细' + name
    for (const prefix of [first, details]) {
      assert.equal(await send(prefix), await send(prefix + '1'))
      for (const suffix of ['', '0', '1', '2']) assert.ok(isPersonalTradeMessage(prefix + suffix))
    }
    for (const [mode, expected] of winners.entries()) {
      const top = await send(first + mode)
      const detail = await send(details + mode)
      assert.match(top, /^自身/)
      assert.match(detail, /^自身.*110货仓/)
      assert.ok(top.includes(details + mode), top)
      const winner = top.split('\n').find(line => line.includes('书路线'))
      assert.ok(winner?.includes(expected + ' 往返 武林源'), top)
      const lines = detail.split('\n').filter(line => line.includes('书路线'))
      assert.ok(lines.includes(winner))
      assert.deepEqual(lines.map(line => parseInt(line, 10)), [0, 1, 2])
      const score = line => Number([...line.matchAll(/综合参考利润 (\d+)/g)][mode][1])
      assert.equal(score(winner), Math.max(...lines.map(score)))
      if (name === '修武') assert.ok(lines.every(line => line.includes('修格里城 往返 武林源')))
    }
  }
  const noBooks = await send('我的交子2 0书')
  assert.match(noBooks, /0书路线 .*0\+0 不抬砍 澄明数据中心 往返 武林源/)
  assert.match(noBooks, /我的详细交子2 0书/)
  assert.equal(await send('我的交子 2 0书'), noBooks)
  assert.match(await send('我的交子0 1'), /优先级/)
  assert.match(await send('我的修武 7港'), /优先级/)
  assert.match(await send('我的详细修武 0书'), /\n0书路线 .*修格里城 往返 武林源$/)
  assert.match(await send('我的修武'), /2\+0 不抬砍 修格里城/)
  assert.equal(await send('我的行情'), ordinary)
  assert.deepEqual(await rows(), saved)
})

test('个人跨币查询遵循玩家档案、管理员代查、群授权和极简群限制', async t => {
  const { send, state } = await setup(t)
  state.prices = state.crossPrices = personalMixedPrices()
  assert.match(await send('我的交子', 'bob'), /还没有.*档案/)
  assert.match(await send('我的修武2', 'carol', 'steam'), /仅支持官服/)
  assert.match(await send('我的详细交子2', 'bob', 'short'), /没开通/)
  await send('跑商授权 ' + players.bob, 'alice', 'short')
  const shortHelp = await send('跑商配置帮助 修武', 'bob', 'short')
  assert.match(shortHelp, /我的交子[\s\S]*我的修武/)
  assert.doesNotMatch(shortHelp, /我的详细/)
  await send('跑商设置 仓110 议价0 2书')
  await send('跑商设置 仓15 议价0 2书', 'bob')
  for (const name of ['交子', '修武']) {
    const first = '我的' + name + '1'
    const detail = '我的详细' + name + '1'
    const bob = await send(first, 'bob')
    assert.match(bob, /0书路线/)
    assert.match(await send(first), /[12]书路线/)
    const target = '@' + players.bob + ' '
    assert.equal(await send(target + first), bob.replace(detail, target + detail))
    assert.equal(await send(target + detail), await send(detail, 'bob'))
    assert.match(await send('@' + players.alice + ' ' + first, 'bob'), /只有.*管理员/)
    assert.equal(await send(detail, 'bob', 'short'), shortDetailDenial())
    const short = await send(first, 'bob', 'short')
    assert.match(short, /^自身[\s\S]*往返 武林源/)
    assert.doesNotMatch(short, /我的详细/)
  }
})

test('个人交子与修武跟随跨币报价刷新，排除修格里城不让修武回退到其他路线', async t => {
  const { send, state } = await setup(t)
  state.prices = personalMixedPrices()
  const queries = ['我的交子', '我的详细修武2', '我的交子明细1', '我的修武明细2', '我的行情明细 武林源']
  await send('跑商设置 仓110 议价0 2书')
  for (const command of queries) assert.match(await send(command), /暂无可用报价/)
  state.crossPrices = personalMixedPrices()
  assert.match(await send('我的交子'), /七号自由港 往返 武林源/)
  assert.match(await send('我的详细修武2'), /修格里城 往返 武林源/)
  await send('跑商排除 修格里城')
  assert.match(await send('我的交子'), /七号自由港 往返 武林源/)
  assert.match(await send('我的修武'), /已排除修格里城|修格里城已排除/)
  assert.match(await send('我的修武明细 2书'), /已排除修格里城|修格里城已排除/)
  await send('跑商排除 恢复修格里城')
  await send('跑商排除 武林源')
  for (const command of queries) assert.match(await send(command), /已排除武林源/)
  await send('跑商排除 恢复武林源')
  state.crossPrices = { ...personalMixedPrices(), 啤酒: { sell: {} } }
  assert.match(await send('我的交子'), /修格里城 往返 武林源/)
  state.crossPrices = { ...personalMixedPrices(), 杭白菊: { buy: pricesOf({ 武林源: 100 }), sell: {} } }
  for (const command of queries) assert.match(await send(command), /无.*路线/)
  state.crossPrices = undefined
  for (const command of queries) assert.match(await send(command), /暂无可用报价/)
})

test('武林源任务及交子投资随 QQ 档案和预填链接保存，覆盖旧档前先预览', async t => {
  const { send, rows } = await setup(t)
  const profile = { ...tradePresets.graduate, wulinyuan: { tax: 10, bonus: 3, longjing: 2, class3: 12 } }
  const code = encodeTradeCode(profile)
  assert.match(await send('跑商导入 ' + code), /尚未保存/)
  assert.equal((await rows()).length, 0)
  assert.match(await send('跑商导入 确认'), /已导入/)
  assert.match(await send('跑商档案'), /武林源 减税任务等级 10[\s\S]*武林源 嗜好品加购等级 12/)
  assert.ok((await send('跑商配置')).split('\n')[1].endsWith('#profile=' + code))
  await send('跑商排除 武林源')
  assert.deepEqual(JSON.parse((await rows())[0].settings).wulinyuan, profile.wulinyuan)
})

test('QQ 建档默认 300 仓、往返最多 6 本，手动改过后按玩家设置保留', async t => {
  const { send } = await setup(t)
  await send('跑商设置 全城0')
  assert.match(await send('跑商档案'), /300仓 · 往返最多6书/)
  await send('跑商设置 3书')
  await send('跑商设置 仓900')
  assert.match(await send('跑商档案'), /往返最多3书/)
})

test('新手预设从网页导入后，QQ 行情、局部修改和配置链接保留小数与投资门槛', async t => {
  const { send, rows } = await setup(t)
  const code = encodeTradeCode(tradePresets.beginner)
  assert.match(await send('跑商导入 ' + code), /尚未保存[\s\S]*300仓 · 往返最多3书/)
  assert.deepEqual(await rows(), [])
  assert.match(await send('跑商导入 确认'), /已导入[\s\S]*300仓/)
  assert.match(await send('跑商档案'), /300仓 · 往返最多3书/)
  assert.match(await send('我的详细行情'), /贸易1级 目标砍20%抬20% 声望0 零共振 300货仓/)
  assert.ok((await send('跑商配置')).split('\n')[1].endsWith('#profile=' + code))
  assert.match(await send('跑商设置 仓350 抬2.5'), /已保存/)
  assert.deepEqual(JSON.parse((await rows())[0].settings), { ...tradePresets.beginner, maxLot: 350, raisePercent: 2.5 })
})

test('玩了一段时间预设导入 QQ 后默认全开，单独关闭的商品在回读时仍未解锁', async t => {
  const { send, rows } = await setup(t)
  const profile = { ...tradePresets.regular, unlocked: { '七号自由港/桦石发财树': false } }
  await importProfile(send, profile)
  const saved = JSON.parse((await rows())[0].settings)
  assert.equal(saved.allUnlocked, true)
  assert.equal(saved.tradeLevel, 50)
  assert.equal(saved.redTea, true)
  assert.equal(saved.roles.波克士, 4)
  assert.equal(saved.roles.苍叶, 5)
  assert.match(await send('我的详细行情'), /贸易50级/)
  const list = await send('跑商商品 7港')
  assert.match(list, /石墨烯 · 已解锁 · 投资0 · \d+件/)
  assert.match(list, /桦石发财树 · 未解锁 · 投资0$/m)
  assert.equal(await send('跑商导出'), '跑商导入 ' + encodeTradeCode(profile))
})

test('旧商品设置指令未注册，保存与配置页导入均按商品解锁状态重新试算一条路线', async t => {
  const { send, command, rows } = await setup(t)
  for (const name of ['跑商1', '跑商2', '跑商3', '跑商解锁', '跑商投资', '跑商货量']) {
    assert.ok(!command(name), name)
    assert.equal(isPersonalTradeMessage(name), false)
    assert.equal(isPersonalTradeMessage(name + ' 7港 7'), false)
  }
  assert.match(await send('跑商商品 7港'), /桦石发财树 · 未解锁/)
  await importProfile(send, routeProfile)
  const saved = await send('跑商设置 仓600')
  const code = await send('跑商导出')
  assert.match(await send(code, 'bob'), /尚未保存/)
  const imported = await send('跑商导入 确认', 'bob')
  assert.match(imported, /已导入/)
  for (const message of [saved, imported]) {
    assert.match(message, /个人预估.*七号自由港 ↔ 岚心城/)
    assert.equal(message.match(/↔/g).length, 1)
    assert.doesNotMatch(message, /解锁了吗|桦石发财树|建议改跑|跑商[123]|5 分钟/)
  }
  for (const row of await rows()) assert.deepEqual(JSON.parse(row.settings).unlocked, {})
  const updated = await importProfile(send, { ...routeProfile, unlocked: { '七号自由港/桦石发财树': false } })
  assert.match(updated, /汇流塔 ↔ 岚心城/)
  assert.match(await send('跑商档案'), /七号自由港\/桦石发财树 未开/)
  assert.match(await send('我的行情'), /汇流塔 往返 岚心城/)
  assert.match(await send('我的行情', 'bob'), /七号自由港 往返 岚心城/)
})

test('管理员代改时和玩家共用写队列，行情与商品解锁都按指定账号处理', async t => {
  const { send, rows } = await setup(t)
  const target = '@' + players.bob + ' '
  await importProfile(send, { ...createTradeProfile(), allUnlocked: true }, target)
  await Promise.all([
    send(target + '跑商设置 仓600 全城10 7港20 3书 贸易60'),
    send('跑商共振 朱利安3', 'bob'),
  ])
  assert.match(await send(target + '跑商档案'), /600仓[\s\S]*跑商共振 朱利安 1/)
  assert.equal((await rows()).length, 1)
  const saved = await send(target + '跑商共振 零共振')
  assert.match(saved, /七号自由港 ↔ 岚心城/)
  assert.doesNotMatch(saved, /解锁了吗|建议改跑|跑商[123]/)
  const updated = await importProfile(send, { ...routeProfile, unlocked: { '七号自由港/桦石发财树': false } }, target)
  assert.match(updated, /汇流塔 ↔ 岚心城/)
  assert.match(await send('跑商档案', 'bob'), /桦石发财树 未开/)
  assert.equal(await send(target + '我的详细行情'), await send('我的详细行情', 'bob'))
  assert.equal((await rows()).length, 1)
})

test('导入和重置超过五分钟不会写入，新行情会刷新试算结果', async t => {
  const { send, state, rows } = await setup(t)
  await send('跑商设置 仓600 全城10 7港20')
  assert.match(await send(await send('跑商导出'), 'bob'), /尚未保存/)
  assert.match(await send('跑商重置'), /跑商重置 确认/)
  const before = await rows()
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 301000)
  assert.match(await send('跑商导入 确认', 'bob'), /没有待确认/)
  assert.match(await send('跑商重置 确认'), /档案没删/)
  clock.mock.restore()
  assert.deepEqual(await rows(), before)
  state.stale = true
  assert.match(await send('我的行情'), /缓存行情/)
  state.prices = { placeholder: {} }
  assert.match(await send('我的行情'), /无双城盈利路线|没找到去回程都能赚钱的路线/)
  state.prices = undefined
  assert.match(await send('我的行情'), /尚未就绪/)
})

test('个人行情按档案给出第一名和逐档排行，不显示货物', async t => {
  const { send, rows } = await setup(t)
  await importProfile(send, routeProfile)
  await send('跑商设置 仓1136 全城20 满共振 6书', 'bob')
  const saved = await rows()
  const top = await send('我的行情')
  const detailed = await send('我的详细行情')
  const lines = detailed.split('\n')
  assert.equal(lines[0], '自身综合利润往返跑商行情 贸易60级 目标砍20%抬20% 自定义声望 零共振 600货仓')
  assert.equal(lines.length, 4)
  assert.deepEqual(top.split('\n\n'), [
    '自身综合利润往返跑商行情第一名', lines[3], '具体排行请使用指令 我的详细行情 查看',
  ])
  assert.match(lines[3], /^3书路线 综合参考利润 \d+ 1\+2 去程砍2抬3 回程砍2抬5 七号自由港 往返 岚心城$/)
  assert.match(await send('我的行情明细'), /^七号自由港 往返 岚心城\n\n去程 1书 砍2抬3[\s\S]*回程 2书 砍2抬5/)
  for (const message of [top, detailed]) {
    assert.doesNotMatch(message, /商品|解锁|桦石发财树|跑商[123]|×|备选|个人预估|综合指数|配置帮助|加购/)
  }
  const bob = (await send('我的详细行情', 'bob')).split('\n')
  assert.equal(bob[0], '自身综合利润往返跑商行情 贸易1级 目标砍20%抬20% 满声望 满共振 1136货仓')
  assert.equal(bob.length, 7)
  for (const group of [lines, bob]) {
    for (let i = 1; i < group.length; i++) {
      assert.doesNotMatch(group[i], /最多|次/)
      const row = group[i].match(/^(\d+)书路线 综合参考利润 (\d+) (\d+)\+(\d+) (不抬砍|满抬砍|每程\S+|去程\S+ 回程\S+) \S+ 往返 \S+$/)
      assert.ok(row, group[i])
      assert.equal(Number(row[1]), i)
      assert.equal(Number(row[3]) + Number(row[4]), i)
    }
  }
  const best = bob.slice(1).sort((a, b) => Number(b.split(' ')[2]) - Number(a.split(' ')[2]))[0]
  assert.equal((await send('我的行情', 'bob')).split('\n\n')[1], best)
  assert.equal(await send('我的详细行情'), detailed)
  assert.deepEqual(await rows(), saved)
  const quoted = await send('我的行情', 'alice', 'group', 'onebot', '123456')
  assert.match(quoted, /^<quote id="123456"\/>/)
  assert.ok(quoted.endsWith(top))
})

test('极简群先核对授权，再拒绝个人详细行情，管理员代查沿用公共行情的例外', async t => {
  const { send, rows } = await setup(t)
  const detail = () => send('我的详细行情', 'bob', 'short', 'onebot', '123456')
  assert.match(await detail(), /没开通/)
  await send('跑商授权 ' + players.bob, 'alice', 'short')
  assert.equal(await detail(), shortDetailDenial())
  assert.deepEqual(await rows(), [])
  for (const command of ['我的行情明细 7港 1书', '我的交子明细2 3书', '我的修武明细']) {
    assert.equal(await send(command, 'bob', 'short'), shortDetailDenial())
    assert.match(await send(command, 'carol', 'steam'), /仅支持官服/)
    assert.match(await send(command, 'bob'), /还没有.*档案/)
  }
  await send('跑商设置 仓600 全城10 7港20 3书 贸易60', 'bob')
  const before = await rows()
  const normal = await send('我的详细行情', 'bob')
  const top = (await send('我的行情', 'bob')).split('\n\n')[1]
  assert.equal(await send('我的行情', 'bob', 'short', 'onebot', '123456'), '自身' + top.replace('路线 综合参考利润', ''))
  assert.equal(await detail(), shortDetailDenial())
  assert.equal(await send('我的详细行情 7港 0书', 'bob', 'short'), shortDetailDenial())
  assert.match(await send('@' + players.alice + ' 我的详细行情', 'bob', 'short'), /只有(?:跑商)?管理员能指定其他玩家/)
  assert.match(normal, /^自身综合利润往返跑商行情 /)
  assert.equal(await send('@' + players.bob + ' 我的详细行情', 'alice', 'short'), normal)
  assert.equal(await send('@' + players.bob + ' 我的行情明细', 'alice', 'short'), await send('我的行情明细', 'bob'))
  assert.deepEqual(await rows(), before)
})

test('query filters are temporary, no-haggle, short mode, Steam isolation and group allowlist', async t => {
  const { send, rows } = await setup(t)
  await send('跑商设置 仓600 议价0 3书')
  const before = await rows()
  const text = await send('我的详细行情 7港 0书')
  assert.match(text, /^自身综合利润往返跑商行情 不抬砍 声望0 零共振 600货仓\n0书路线 综合参考利润 \d+ 0\+0 不抬砍 七号自由港 往返 \S+$/)
  assert.equal((await send('我的行情 7港 0书')).split('\n\n')[1], text.split('\n')[1])
  assert.match(await send('跑商设置 仓900', 'alice', 'steam'), /仅支持官服/)
  assert.equal(await send('我的详细行情 7港 0书', 'alice', 'short'), text)
  assert.deepEqual(await rows(), before)
  assert.equal(isPersonalTradeMessage('跑商设置 仓100'), true)
  assert.equal(isPersonalTradeMessage('聊一聊我的行情'), false)
})

test('查看个人行情时沿用已保存档案，保留原聊天里的导入和重置确认', async t => {
  const { send } = await setup(t)
  await send('跑商设置 仓735 全城16')
  await send('跑商设置 仓550 全城10', 'bob')
  assert.match(await send(await send('跑商导出'), 'bob'), /尚未保存[\s\S]*735仓/)
  await send('我的行情', 'bob')
  assert.match(await send('我的详细行情', 'bob'), /550货仓/)
  assert.match(await send('跑商导入 确认', 'bob'), /已导入[\s\S]*735仓/)
  await send('跑商重置', 'bob')
  await send('我的详细行情', 'bob')
  assert.match(await send('跑商重置 确认', 'bob'), /已清除/)
})

test('import preview and reset require matching confirmations and never disclose an account identifier', async t => {
  const { send, rows } = await setup(t)
  await send('跑商设置 仓735 全城16')
  const code = await send('跑商导出')
  assert.match(code, /^跑商导入 R1\.[\w-]+$/)
  assert.match(await send(code + 'X', 'bob'), /损坏|不兼容/)
  const preview = await send(code, 'bob')
  assert.match(preview, /预览.*尚未保存[\s\S]*5 分钟.*跑商导入 确认/)
  assert.doesNotMatch(preview, /覆盖/)
  assert.equal((await rows()).length, 1)
  assert.match(await send('跑商导入 确认', 'alice'), /没有待确认/)
  assert.match(await send('跑商导入 确认', 'bob', 'other'), /没有待确认/)
  assert.match(await send('跑商导入 确认', 'bob'), /已导入/)
  assert.equal(await send('跑商导出', 'bob'), code)
  assert.equal(await send('跑商导出 确认', 'bob'), code)
  assert.equal(await send('跑商导出 取消', 'bob'), '跑商导出无需参数。')
  assert.match(await send(code, 'bob'), /覆盖原档案.*5 分钟.*跑商导入 确认/)
  assert.match(await send('跑商重置', 'bob'), /删掉.*官服跑商档案.*5 分钟.*跑商重置 确认/)
  await send('跑商设置 仓500', 'bob')
  assert.doesNotMatch(await send('跑商重置 确认', 'bob'), /已清除/)
  await send('跑商重置', 'bob')
  assert.match(await send('跑商重置 确认', 'bob'), /已清除/)
  assert.match(await send('跑商档案', 'bob'), /还没有/)
  assert.equal(await send('跑商导出'), code)
})

test('without a database the bot can still explain setup and does not claim persistence', async t => {
  const { send } = await setup(t, false)
  assert.match(await send('跑商配置帮助'), /第一步.*跑商配置/)
  assert.match(await send('跑商设置 仓600'), /数据库/)
})

test('商品解锁、单品投资、实测货量和全局加购随配置页档案码往返，QQ 查询和局部设置不覆盖这些数据', async t => {
  const { send, rows } = await setup(t, true, 'https://example.invalid/trade-profile.html')
  assert.match(await send('跑商配置'), /https:\/\/example\.invalid\/trade-profile\.html/)
  assert.match(await send('跑商乘员 7港'), /朱利安/)
  assert.match(await send('跑商商品 7港'), /桦石发财树/)
  assert.deepEqual(await rows(), [])
  const item = '七号自由港/桦石发财树'
  const profile = {
    ...createTradeProfile(), unlocked: { [item]: true, '七号自由港/石墨烯': false },
    investments: { [item]: 5 }, buyLots: { [item]: 123 }, globalBonus: 15,
  }
  const code = encodeTradeCode(profile)
  assert.match(await send('跑商导入 ' + code, 'bob'), /尚未保存/)
  assert.deepEqual(await rows(), [])
  assert.match(await send('跑商导入 确认', 'bob'), /已导入/)
  const before = await rows()
  assert.deepEqual(JSON.parse(before[0].settings), profile)
  const list = await send('跑商商品 7港', 'bob')
  assert.match(list, /七号自由港商品 · 单批可购买量/)
  assert.match(list, /桦石发财树 · 已解锁 · 投资5 · 123件（实测）/)
  assert.doesNotMatch(list, /跑商解锁|跑商投资|跑商货量/)
  assert.ok((await send('跑商配置', 'bob')).includes('#profile=' + code))
  const page = await send('跑商档案', 'bob')
  assert.match(page, /七号自由港\/.+ 已开/)
  assert.match(page, /七号自由港\/.+ 未开/)
  for (const word of ['全商品解锁', '默认商品', '加购3%', '全局加购10%', '全交易所进货量提升20%']) {
    assert.doesNotMatch(await send('跑商设置 仓899 ' + word, 'bob'), /已保存/)
  }
  assert.deepEqual(await rows(), before)
  assert.match(await send('跑商设置 仓650', 'bob'), /已保存/)
  assert.deepEqual(JSON.parse((await rows())[0].settings), { ...profile, maxLot: 650 })
})

test('未建档时发通用链接，建档后链接只携带发指令者的跑商设置', async t => {
  const { send, rows } = await setup(t)
  const address = 'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html'
  const steam = await send('跑商配置', 'carol', 'steam')
  assert.ok(steam.includes(address))
  assert.match(steam, /Steam 群仅供查看，请在官服群操作/)
  assert.match(await send('跑商配置帮助', 'carol', 'steam'), /^跑商配置帮助\n[\s\S]*请在官服群操作/)
  assert.doesNotMatch(await send('跑商配置帮助', 'bob'), /Steam/)
  for (const channel of ['group', 'short']) {
    for (const msg of ['我的行情', '我的详细行情', '跑商档案']) {
      const response = await send(msg, 'alice', channel)
      assert.equal(response.split(address).length, 2)
      assert.match(response, /还没有官服跑商档案/)
      assert.match(response, /跑商配置帮助/)
    }
    assert.equal(await send('跑商配置', 'alice', channel), [
      '跑商配置',
      address,
      '填好表之后把生成的整条指令发出来，随后检查预览',
      '预览没问题后，在5分钟内回「跑商导入 确认」即可',
    ].join('\n'))
  }
  assert.equal((await rows()).length, 0)
  await send('跑商设置 仓730')
  assert.doesNotMatch(await send('我的行情'), /https:|还没有官服/)
  const expected = address + '#profile=' + (await send('跑商导出')).split(' ')[1]
  assert.equal((await send('跑商配置')).split('\n')[1], expected)
  assert.equal((await send('跑商配置', 'alice', 'short')).split('\n')[1], expected)
  assert.equal((await send('跑商配置', 'bob')).split('\n')[1], address)
  assert.ok((await send('我的行情', 'bob')).includes(address))
})

test('配置链接保留自定义网址，管理员可指定玩家，读取时忽略待确认草稿', async t => {
  const base = 'https://example.invalid/custom.html?lang=zh#section'
  const { send, rows } = await setup(t, true, base + '&profile=R1.stale')
  const link = async (user = 'alice') => (await send('跑商配置', user)).split('\n')[1]
  assert.equal(await link(), base)
  await send('跑商设置 仓888 7港15 满共振 0书')
  await send('跑商设置 仓444', 'bob')
  const old = await link()
  const bob = await link('bob')
  assert.notEqual(old, bob)
  assert.equal((await send('@' + players.bob + ' 跑商配置')).split('\n')[1], bob)
  assert.doesNotMatch(await send('跑商配置 ' + players.bob), /https?:|#profile=/)
  assert.match(await send('@' + players.alice + ' 跑商配置', 'bob'), /只有(?:跑商)?管理员能指定其他玩家/)
  assert.equal(await link('alice'), old)
  assert.equal(old, base + '&profile=' + (await send('跑商导出')).split(' ')[1])
  assert.equal(bob, base + '&profile=' + (await send('跑商导出', 'bob')).split(' ')[1])
  assert.match(await send(await send('跑商导出'), 'bob'), /尚未保存/)
  const before = await rows()
  assert.equal(await link('bob'), bob)
  assert.deepEqual(await rows(), before)
  assert.match(await send('跑商导入 确认', 'bob'), /已导入/)
  assert.equal(await link('bob'), old)
  await send('跑商设置 仓725')
  assert.notEqual(await link(), old)
  assert.equal(await link('bob'), old)
  await send('跑商重置')
  assert.ok((await link()).includes('#section&profile=R1.'))
  await send('跑商重置 确认')
  assert.equal(await link(), base)
})

test('the help index, topic shortcuts and aliases are read-only and preserve pending imports', async t => {
  const { send, rows } = await setup(t)
  await send('跑商设置 仓600 全城10 7港20 3书')
  assert.match(await send(await send('跑商导出')), /尚未保存/)
  const before = await rows()
  const home = await send('跑商配置帮助')
  assert.match(home, /新人建档/)
  assert.doesNotMatch(home, /https?:|跑商权限/)
  assert.equal(await send('跑商配置帮助', 'alice', 'short'), home)
  assert.ok(isPersonalTradeMessage('跑商配置帮助 排除'))
  for (const alias of ['跑商帮助', '跑商档案帮助', '跑商help']) {
    assert.equal(await send(alias), home)
    assert.equal(isPersonalTradeMessage(alias + ' 2'), true)
  }
  for (const [cmd, page] of Object.entries({ 跑商设置: 2, 跑商共振: 3, 跑商排除: 4 })) {
    assert.equal(await send(cmd), await send('跑商帮助 ' + page))
  }
  const unknown = await send('跑商帮助 未知主题')
  for (const name of ['商品解锁', '投资', '实测货量', '跑商解锁', '跑商投资', '跑商货量']) {
    assert.equal(await send('跑商帮助 ' + name), unknown)
  }
  assert.equal(await send('跑商帮助 4'), await send('跑商配置帮助 调整排除城市'))
  assert.match(await send('跑商配置帮助 5', 'alice', 'short'), /我的行情 7港 0书/)
  const queryHelp = await send('跑商配置帮助 5')
  assert.match(queryHelp, /我的详细交子[\s\S]*我的详细修武/)
  assert.equal(await send('跑商帮助 我的详细交子2'), queryHelp)
  assert.match(await send('跑商帮助 6', 'alice', 'short'), /跑商导入 确认/)
  assert.deepEqual(await rows(), before)
  assert.match(await send('跑商导入 确认'), /已导入/)
})

test('无配置页时区分授权玩家、管理员本人和代操作，未建档引导与权限独立', async t => {
  const { send, rows } = await setup(t, true, '')
  // 以当前可编辑的两份回复验证投递对象，允许改写或移除示例指令。
  const file = 'src/personal-trade.ts'
  const templates = require('../tools/copy-editor/typescript.cjs').scanTs(file,
    require('node:fs').readFileSync(path.resolve(__dirname, '..', file), 'utf8'))
  const expected = title => templates.find(r => r.fn === 'setupMessage' && r.title === title).text
  const player = await send('跑商配置', 'bob')
  const admin = await send('跑商配置', 'alice')
  assert.equal(player, expected('普通玩家'))
  assert.equal(admin, expected('管理员本人'))
  for (const [user, reply] of [['bob', player], ['alice', admin]]) {
    assert.doesNotMatch(reply, /https?:|@\d+/)
    const missing = await send('跑商档案', user)
    assert.notEqual(missing, reply)
    assert.equal(await send('我的行情', user), missing)
    assert.doesNotMatch(missing, /跑商设置 仓800/)
  }
  assert.equal(await send('跑商配置', 'alice', 'short'), admin)

  const target = '@' + players.bob + ' '
  const delegated = await send(target + '跑商配置', 'alice')
  const delegatedTemplate = templates.find(r => r.title === '管理员代操作').text
  assert.equal(delegated, delegatedTemplate.replace('{前缀}',target))
  assert.doesNotMatch(delegated, /https?:/)
  const denied = await send('@' + players.alice + ' 跑商配置', 'bob')
  assert.equal(denied, await send('@' + players.alice + ' 跑商档案', 'bob'))
  assert.doesNotMatch(denied, /跑商设置|@\d+/)
  assert.equal(await send('跑商配置', 'carol'), await send('跑商档案', 'carol'))
  assert.deepEqual(await rows(), [])
})

test('an empty or invalid editor URL preserves text-only setup', async t => {
  const fallback = await setup(t, true, '')
  for (const url of ['', 'http://example.invalid', 'https://x.invalid/<at>', 'https://user:x@example.invalid', 'https://%']) {
    const { send } = await setup(t, true, url)
    for (const msg of ['跑商配置', '我的行情', '跑商配置帮助 1']) {
      const result = await send(msg)
      assert.doesNotMatch(result, /https?:|<at>/)
      assert.ok(result.trim())
      assert.equal(result, await fallback.send(msg))
    }
  }
})
