const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { Context } = require('koishi')
const sqlite = require('@koishijs/plugin-database-sqlite').default

// Use Koishi's command parser and Minato's actual SQLite driver without connecting a QQ bot.
const source = buildSync({
  stdin: {
    contents: "export * from './src/personal-trade'; export {products_default} from './src/data/data'",
    resolveDir: path.join(__dirname, '..'), loader: 'ts',
  },
  platform: 'node', bundle: true, write: false, external: ['koishi'],
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('require', 'module', 'exports', source)(require, bundle, bundle.exports)
const { products_default, registerPersonalTrade, isPersonalTradeMessage } = bundle.exports

const pricesOf = obj => Object.fromEntries(Object.entries(obj || {}).filter(([, n]) => n > 0).map(([city, price]) => [city, { price }]))
const baseline = Object.fromEntries(products_default.map(p => [p.name, { buy: pricesOf(p.buyPrices), sell: pricesOf(p.sellPrices) }]))
const players = { alice: '1443197830', bob: '110000002', carol: '110000003' }
const groups = { group: '220000001', other: '220000002', short: '220000003', steam: '220000004' }

async function setup(t, useDatabase = true, editorUrl) {
  const ctx = new Context({ prefix: [''] })
  const state = { prices: baseline, stale: false }
  if (useDatabase) ctx.plugin(sqlite, { path: ':memory:' })
  registerPersonalTrade(ctx, {
    editorUrl,
    prices: () => state.prices,
    output: text => state.prices ? (state.stale ? '缓存行情 ' : '') + text : '尚未就绪',
    steam: s => s.channelId === groups.steam,
    short: s => s.channelId === groups.short,
  })
  await ctx.start()
  t.after(() => ctx.stop())
  async function send(message, player = 'alice', group = 'group', platform = 'onebot') {
    const [name, ...args] = message.split(' ')
    const session = {
      app: ctx, platform, userId: players[player], channelId: groups[group], guildId: groups[group], isDirect: false, selfId: 'local',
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
  return { send, state, rows: () => ctx.database.get('resonance_trade_profile', {}) }
}

test('first use, per-user and per-platform storage, simultaneous partial edits and invalid draft rollback', async t => {
  const { send, rows } = await setup(t)
  assert.match(await send('我的行情'), /还没有.*档案/)
  assert.match(await send('跑商设置 仓600 全城10 7港20 3书'), /桦石发财树/)
  assert.match(await send('跑商档案', 'bob'), /还没有/)
  assert.match(await send('跑商档案', 'alice', 'group', 'other'), /只对获授权的 QQ 账号开放/)
  assert.match(await send('跑商档案', 'alice', 'other'), /七号自由港20/)
  await Promise.all([send('跑商设置 仓350'), send('跑商共振 朱利安3', 'alice', 'other')])
  const before = await rows()
  assert.equal(before.length, 1)
  assert.match(await send('跑商档案'), /350仓[\s\S]*朱利安 3/)
  await send('跑商设置 仓400 全城88')
  assert.deepEqual(await rows(), before)
})

test('only the original sender and channel can answer a live question, and recalculation uses the recorded answer', async t => {
  const { send } = await setup(t)
  await send('跑商设置 仓350', 'bob')
  const first = await send('跑商设置 仓600 全城10 7港20 3书')
  assert.match(first, /七号自由港 ↔ 岚心城/)
  assert.match(first, /七号自由港的「桦石发财树」解锁了吗？/)
  assert.match(first, /没解锁的话，建议改跑 汇流塔 ↔ 岚心城/)
  assert.match(first, /已开回「跑商1」.*没开回「跑商2」.*跳过回「跑商3」.*5 分钟/)
  assert.doesNotMatch(await send('跑商2', 'bob'), /已记录.*七号自由港/)
  assert.match(await send('跑商2', 'alice', 'other'), /没有待确认/)
  const response = await send('跑商2')
  assert.match(response, /桦石发财树.*未解锁/)
  assert.match(response, /汇流塔 ↔ 岚心城/)
  assert.match(await send('跑商2'), /没有待确认/)
  assert.match(await send('跑商档案'), /七号自由港\/桦石发财树 未开/)
  assert.doesNotMatch(await send('我的行情'), /七号自由港的「桦石发财树」解锁了吗/)
})

test('skip and timeout do not write unknown items, and new prices invalidate recommendations', async t => {
  const { send, state, rows } = await setup(t)
  await send('跑商设置 仓600 全城10 7港20')
  const before = await rows()
  assert.match(await send('跑商3'), /这次先跳过，解锁记录没改/)
  await send('我的行情')
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 301000)
  assert.match(await send('跑商1'), /没有待确认/)
  clock.mock.restore()
  assert.deepEqual(await rows(), before)
  state.stale = true
  assert.match(await send('我的行情'), /缓存行情/)
  state.prices = { placeholder: {} }
  assert.match(await send('我的行情'), /没找到去回程都能赚钱的路线/)
  state.prices = undefined
  assert.match(await send('我的行情'), /尚未就绪/)
})

test('query filters are temporary, no-haggle, short mode, Steam isolation and group allowlist', async t => {
  const { send, rows } = await setup(t)
  await send('跑商设置 仓600 议价0 3书')
  const before = await rows()
  const text = await send('我的详细行情 7港 0书')
  assert.match(text, /七号自由港 ↔ .+0\+0书 双程不议价/)
  assert.match(text, /去程 .+×/)
  assert.match(await send('跑商设置 仓900', 'alice', 'steam'), /仅支持官服/)
  assert.doesNotMatch(await send('我的详细行情', 'alice', 'short'), /去程|备选/)
  assert.deepEqual(await rows(), before)
  assert.equal(isPersonalTradeMessage('跑商设置 仓100'), true)
  assert.equal(isPersonalTradeMessage('跑商2'), true)
  assert.equal(isPersonalTradeMessage('聊一聊我的行情'), false)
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
  assert.match(await send('跑商导入 确认', 'bob', 'other'), /没有待确认/)
  assert.match(await send('跑商导入 确认', 'bob'), /已导入/)
  assert.equal(await send('跑商导出 确认', 'bob'), code)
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
  assert.match(await send('跑商帮助'), /跑商设置/)
  assert.match(await send('跑商设置 仓600'), /数据库/)
})

test('players can discover city-specific options and use the editor link or numbered unlocks', async t => {
  const { send } = await setup(t, true, 'https://example.invalid/trade-profile.html')
  assert.match(await send('跑商配置'), /https:\/\/example\.invalid\/trade-profile\.html/)
  assert.match(await send('跑商乘员 7港'), /朱利安/)
  assert.match(await send('跑商商品 7港'), /桦石发财树/)
  assert.match(await send('跑商解锁 7港 1 -2'), /已保存/)
  const page = await send('跑商档案')
  assert.match(page, /七号自由港\/.+ 已开/)
  assert.match(page, /七号自由港\/.+ 未开/)
})

test('new players receive one common HTTPS link, existing players go straight to their route', async t => {
  const { send, rows } = await setup(t)
  const address = 'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html'
  assert.ok((await send('跑商配置', 'carol', 'steam')).includes(address))
  assert.match(await send('跑商帮助', 'carol', 'steam'), /官服双城/)
  for (const channel of ['group', 'short']) {
    for (const msg of ['我的行情', '我的详细行情', '跑商档案', '跑商配置']) {
      const response = await send(msg, 'alice', channel)
      assert.equal(response.split(address).length, 2)
      assert.ok(response.split('\n').includes(address))
      assert.match(response, /跑商导入 确认/)
      assert.match(response, /跑商帮助/)
    }
  }
  assert.equal((await rows()).length, 0)
  await send('跑商设置 仓730')
  assert.doesNotMatch(await send('我的行情'), /https:|还没有官服/)
  assert.ok((await send('跑商配置')).includes(address))
  assert.ok((await send('我的行情', 'bob')).includes(address))
})

test('the help index, topic shortcuts and aliases are read-only and do not consume pending answers', async t => {
  const { send, rows } = await setup(t)
  await send('跑商设置 仓600 全城10 7港20 3书')
  const before = await rows()
  const home = await send('跑商帮助')
  assert.match(home, /新手建档/)
  assert.match(home, /https:\/\/www\.rsnswiki-deck-builder\.com\/cn\/trade-profile\.html/)
  for (const alias of ['跑商档案帮助', '跑商help']) {
    assert.equal(await send(alias), home)
    assert.equal(isPersonalTradeMessage(alias + ' 2'), true)
  }
  for (const [cmd, page] of Object.entries({ 跑商设置: 2, 跑商共振: 3, 跑商解锁: 4, 跑商货量: 5, 跑商投资: 5, 跑商排除: 6 })) {
    assert.equal(await send(cmd), await send('跑商帮助 ' + page))
  }
  assert.equal(await send('跑商帮助 解锁'), await send('跑商帮助 跑商解锁'))
  assert.match(await send('跑商帮助 7', 'alice', 'short'), /跑商导入 确认/)
  assert.deepEqual(await rows(), before)
  assert.match(await send('跑商1'), /已记录.*已解锁/)
})

test('an empty or invalid editor URL preserves text-only setup', async t => {
  for (const url of ['', 'http://example.invalid', 'https://x.invalid/<at>', 'https://user:x@example.invalid', 'https://%']) {
    const { send } = await setup(t, true, url)
    for (const msg of ['跑商配置', '我的行情', '跑商帮助']) {
      const result = await send(msg)
      assert.doesNotMatch(result, /https?:|<at>/)
      assert.match(result, /跑商设置 仓600/)
    }
  }
})
