const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { Bot, Context, Universal, h } = require('koishi')
const sqlite = require('@koishijs/plugin-database-sqlite').default

const source = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/personal-trade.ts')],
  platform: 'node', bundle: true, write: false, external: ['koishi'],
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('require', 'module', 'exports', source)(require, bundle, bundle.exports)
const { registerPersonalTrade } = bundle.exports

const admin = '1443197830', player = '987654321', target = '987654322', group = '123456789'
const botId = '100000001'
const { TEXT, DIRECT } = Universal.Channel.Type

async function setup(t, prefix = ['/', ''], prices) {
  const ctx = new Context({ prefix, delay: { prompt: 1 } })
  ctx.plugin(sqlite, { path: ':memory:' })
  ctx.plugin(scope => registerPersonalTrade(scope, {
    prices: () => prices, crossPrices: () => prices, output: text => text, steam: () => false, short: () => false,
  }))
  let bot, serial = 0
  const replies = []
  const transport = ctx.plugin(scope => {
    bot = new Bot(scope, {}, 'onebot')
    bot.user = { id: botId }
    bot.sendMessage = async (channelId, elements) => {
      replies.push(elements.join(''))
      return [String(++serial)]
    }
  })
  await ctx.start()
  t.after(async () => {
    await transport.dispose()
    await ctx.stop()
  })

  async function send(userId, type, ...parts) {
    replies.length = 0
    const elements = parts.map(part => typeof part === 'string' ? h.text(part) : part)
    const session = bot.session({
      type: 'message', user: { id: userId }, guild: type === TEXT ? { id: group } : undefined,
      channel: { type, id: type === TEXT ? group : 'private:' + userId },
      message: { id: String(++serial), elements },
    })
    // 从消息事件进入，保留 Koishi 对开头 @、命令前缀和中间件的实际处理顺序。
    await ctx.parallel(session, 'message', session)
    assert.ok(replies.length <= 1, '一条指令收到多次回复：' + replies.join('\n'))
    return replies[0] ?? ''
  }
  const profiles = () => ctx.database.get('resonance_trade_profile', {})
  const grants = () => ctx.database.get('resonance_trade_grant', {})
  return { send, profiles, grants }
}

function targetedEdits(first) {
  return [
    [h.at(target), ' 跑商设置 仓' + first],
    ['@' + target + ' 跑商设置 仓' + (first + 1)],
  ]
}

test('管理员在群聊和私聊用前置真实 @ 或文字 @QQ号 修改未授权玩家，档案和授权互不影响', async t => {
  const { send, profiles, grants } = await setup(t)
  for (const type of [TEXT, DIRECT]) {
    const first = type === TEXT ? 701 : 801
    for (const [index, parts] of targetedEdits(first).entries()) {
      const reply = await send(admin, type, ...parts)
      assert.match(reply, /已保存/, parts.join(''))
      const rows = await profiles()
      assert.equal(rows.length, 1)
      const { settings, ...identity } = rows[0]
      assert.deepEqual(identity, { platform: 'onebot', uid: target, server: 'cn' })
      assert.equal(JSON.parse(settings).maxLot, first + index)
      assert.deepEqual(await grants(), [])
    }
  }
  assert.match(await send(target, TEXT, '跑商档案'), /没开通|未开通/)
  assert.match(await send(target, DIRECT, '跑商档案'), /私聊/)
})

test('个人跨币指令经 Koishi 消息分发后保留前置 @、优先级和临时用书上限', async t => {
  const { send, profiles } = await setup(t, ['/', ''], {
    红茶: { buy: { 修格里城: { price: 100 } }, sell: { 武林源: { price: 3000 } } },
    杭白菊: { buy: { 武林源: { price: 100 } }, sell: { 修格里城: { price: 3000 } } },
  })
  await send(admin, TEXT, h.at(target), ' 跑商设置 仓421 议价0 3书')
  const before = await profiles()
  const top = await send(admin, TEXT, h.at(target), ' /我的修武2 0书')
  assert.match(top, /自身修武.*铁盟币优先[\s\S]*0书路线/)
  const followUp = top.match(/具体排行请使用指令 (.+) 查看/)[1]
  assert.equal(followUp, '@' + target + ' 我的详细修武2 0书')
  const detail = await send(admin, DIRECT, followUp)
  assert.match(detail, /自身修武.*铁盟币优先.*421货仓\n0书路线 .*修格里城 往返 武林源$/)
  for (const command of ['我的行情明细 修格里 0书', '我的交子明细2 0书', '我的修武明细 0书']) {
    const cargo = await send(admin, TEXT, h.at(target), ' /' + command)
    assert.match(cargo, /修格里城 往返 武林源\n\n去程 0书 不抬砍\n红茶 ×\d+\n装载 \d+\/421\n\n回程 0书 不抬砍\n杭白菊 ×\d+\n装载 \d+\/421$/)
    assert.match(await send(admin, DIRECT, '@' + target + ' ' + command), /装载 \d+\/421/)
    assert.match(await send(player, TEXT, h.at(target), ' ' + command), /只有管理员/)
  }
  assert.match(await send(admin, TEXT, '我的交子0'), /还没有.*档案/)
  assert.deepEqual(await profiles(), before)
})

test('全群开放只授予自用权限，实际 @ 可单独停用和恢复，关闭全群不打断管理员代操作', async t => {
  const { send } = await setup(t)
  await send(admin, TEXT, '跑商授权 ', h('at', { type: 'all' }))
  assert.match(await send(player, TEXT, '跑商配置'), /没开通/)
  assert.match(await send(admin, DIRECT, '跑商授权 ' + group + ' 全群'), /已开启全群/)
  assert.match(await send(player, TEXT, '跑商设置 仓720'), /已保存/)
  assert.match(await send(player, TEXT, h.at(target), ' 跑商设置 仓800'), /只有管理员/)
  assert.match(await send(player, TEXT, '跑商撤销 全群'), /只有跑商管理员/)
  assert.match(await send(admin, TEXT, '跑商撤销 ', h.at(player)), /已撤销/)
  assert.match(await send(player, TEXT, '跑商档案'), /没开通/)
  assert.match(await send(admin, TEXT, '跑商授权 ', h.at(player)), /已授权/)
  assert.match(await send(target, TEXT, '跑商设置 仓555'), /已保存/)
  assert.match(await send(admin, TEXT, h.at(target), ' 跑商重置'), /确认/)
  assert.match(await send(admin, TEXT, '跑商撤销 全群'), /已撤销全群/)
  assert.match(await send(target, TEXT, '跑商档案'), /没开通/)
  assert.match(await send(player, TEXT, '跑商档案'), /720仓/)
  assert.match(await send(admin, TEXT, h.at(target), ' 跑商重置 确认'), /已清除/)
})

test('已获群授权的普通玩家也不能用前置 @ 代操作', async t => {
  const { send, profiles, grants } = await setup(t)
  assert.match(await send(admin, TEXT, '跑商授权 ', h.at(player)), /已授权/)
  assert.match(await send(player, TEXT, '跑商设置 仓650'), /已保存/)
  const before = await profiles()
  for (const type of [TEXT, DIRECT]) {
    for (const parts of targetedEdits(901)) {
      assert.match(await send(player, type, ...parts), /只有(?:跑商)?管理员能指定其他玩家/, parts.join(''))
      assert.deepEqual(await profiles(), before)
      assert.deepEqual(await grants(), [{ groupId: group, uid: player }])
    }
  }
})

test('裸 QQ 号、非前置 @、无效或重复的目标均不改档，正常的仓容和用书数仍可保存', async t => {
  const { send, profiles, grants } = await setup(t)
  await send(admin, TEXT, '跑商设置 仓 9999 3书')
  const before = await profiles()
  assert.equal(before.length, 1)
  assert.equal(before[0].uid, admin)
  const saved = JSON.parse(before[0].settings)
  assert.equal(saved.maxLot, 9999)
  assert.equal(saved.maxRestock, 3)
  const invalidEdits = [
    [target + ' 跑商设置 仓800'],
    ['跑商设置 仓800 ' + target],
    ['跑商设置 ' + target + ' 仓800'],
    ['跑商设置 仓800 ', h.at(target)],
    ['跑商设置 仓800 @' + target],
    ['跑商设置 仓800@' + target],
    ['跑商设置 ', h.at(target), ' 仓800'],
    ['跑商设置', h.at(target), ' 仓800'],
    ['跑商设置 @' + target + ' 仓800'],
    [h('at', { type: 'all' }), ' 跑商设置 仓800'],
    [h.at('123'), ' 跑商设置 仓800'],
    ['@123 跑商设置 仓800'],
    ['@' + botId + ' 跑商设置 仓800'],
    [h.at(target), ' ', h.at(target), ' 跑商设置 仓800'],
    [h.at(target), ' ', h.at(player), ' 跑商设置 仓800'],
    [h.at(target), ' @' + player + ' 跑商设置 仓800'],
    ['@' + target + ' @' + player + ' 跑商设置 仓800'],
    [h.at(target), ' 跑商设置 仓800 ', h.at(player)],
    ['@' + target + ' 跑商设置 仓800 ' + player],
    ['跑商设置 仓800 ', h('at', { type: 'all' })],
    ['跑商设置 仓800 ' + target + ' 4书'],
  ]
  for (const type of [TEXT, DIRECT]) {
    for (const parts of invalidEdits) {
      assert.doesNotMatch(await send(admin, type, ...parts), /已保存/, parts.join(''))
      assert.deepEqual(await profiles(), before, parts.join(''))
    }
  }
  assert.deepEqual(await grants(), [])
})

test('管理员在群聊和私聊均不能通过旧指令或跑商设置代改商品和投资货量', async t => {
  const { send, profiles } = await setup(t)
  assert.match(await send(admin, TEXT, '@' + target + ' 跑商设置 仓710'), /已保存/)
  const before = await profiles()
  for (const type of [TEXT, DIRECT]) {
    for (const parts of [
      [h.at(botId), ' ', h.at(target), ' 跑商投资 修格里 发动机5'],
      [h.at(target), '跑商解锁 7港 7 8 -9'],
      ['@' + target + ' 跑商货量 修格里 红茶 9999'],
    ]) {
      assert.equal(await send(admin, type, ...parts), '', parts.join(''))
    }
    for (const setting of ['全商品解锁', '默认商品', '加购3%', '全局加购10%', '全交易所进货量提升15%']) {
      assert.doesNotMatch(await send(admin, type, h.at(target), ' 跑商设置 仓999 ' + setting), /已保存/)
    }
    assert.deepEqual(await profiles(), before)
  }
})

test('代改共振和排除站点时只变更指定玩家，QQ 号不写入档案码', async t => {
  const { send, profiles } = await setup(t)
  for (const parts of [
    ['@' + target + ' 跑商共振 朱利安3'],
    [h.at(target), ' 跑商排除 海角'],
  ]) {
    assert.match(await send(admin, TEXT, ...parts), /已保存/, parts.join(''))
  }
  const rows = await profiles()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].uid, target)
  const data = JSON.parse(rows[0].settings)
  assert.deepEqual(data.roles, { 朱利安: 3 })
  assert.deepEqual(data.excluded, ['海角城'])
  const link = (await send(admin, TEXT, h.at(target), ' 跑商配置')).split('\n')[1]
  const exported = await send(admin, DIRECT, '@' + target + ' 跑商导出')
  assert.match(exported, /^跑商导入 R1\.[\w-]+$/)
  assert.equal(new URL(link).hash, '#profile=' + exported.split(' ')[1])
})

test('管理员代查商品只显示档案信息，其他帮助和报错保留可照发的前置 @ 示例', async t => {
  const { send, profiles } = await setup(t)
  const prefix = '@' + target + ' '
  const list = await send(admin, TEXT, h.at(target), ' 跑商商品 7港')
  assert.match(list, /七号自由港商品 · 单批可购买量/)
  assert.match(list, /桦石发财树 · 未解锁 · 投资0$/m)
  assert.doesNotMatch(list, /跑商解锁|跑商投资|跑商货量/)
  const help = await send(admin, DIRECT, prefix + '跑商设置')
  assert.ok(help.includes('\n' + prefix + '跑商设置 仓600 全城10 7港20 3书'))
  assert.ok(help.includes('\n' + prefix + '跑商设置 贸易60 砍15 抬20'))
  const error = await send(admin, TEXT, prefix + '跑商共振 不存在')
  assert.ok(error.includes('「' + prefix + '跑商共振 朱利安3」'))
  assert.deepEqual(await profiles(), [])
  assert.match(await send(admin, TEXT, error.match(/「([^」]+)」/)[1]), /已保存/)
  assert.deepEqual((await profiles()).map(row => row.uid), [target])
})

test('管理员可读取玩家配置链接，导入和重置要由同一操作者在原聊天指定相同目标确认', async t => {
  const { send, profiles, grants } = await setup(t)
  assert.match(await send(admin, TEXT, '跑商授权 ' + player), /已授权/)
  await send(player, TEXT, '跑商设置 仓610')
  await send(admin, TEXT, '跑商设置 仓920')
  await send(admin, TEXT, '@' + target + ' 跑商设置 仓810')
  const link = await send(admin, TEXT, h.at(player, { name: '玩家 名字' }), '跑商配置')
  assert.equal(link.split('\n').length, 4)
  assert.equal(link.split('\n')[1], (await send(player, TEXT, '跑商配置')).split('\n')[1])
  const confirmImport = '@' + player + ' 跑商导入 确认'
  assert.ok(link.includes(confirmImport))
  const command = await send(admin, DIRECT, '跑商导出')
  const before = await profiles()
  const preview = await send(admin, TEXT, '@' + player + ' ' + command)
  assert.ok(preview.includes(confirmImport))
  assert.match(preview, /尚未保存[\s\S]*920仓/)
  assert.match(await send(player, TEXT, '跑商导入 确认'), /没有待确认/)
  assert.match(await send(admin, TEXT, '跑商导入 确认'), /没有待确认/)
  assert.match(await send(admin, DIRECT, confirmImport), /没有待确认/)
  assert.match(await send(admin, TEXT, h.at(target), ' 跑商导入 确认'), /没有待确认/)
  assert.doesNotMatch(await send(admin, TEXT, '跑商导入 确认 ', h.at(player)), /已导入/)
  assert.deepEqual(await profiles(), before)
  assert.match(await send(admin, TEXT, h.at(player), ' 跑商导入 确认'), /已导入/)
  assert.match(await send(player, TEXT, '跑商档案'), /920仓/)
  assert.match(await send(admin, TEXT, '@' + target + ' 跑商档案'), /810仓/)
  const confirmReset = '@' + player + ' 跑商重置 确认'
  assert.ok((await send(admin, TEXT, '@' + player + ' 跑商重置')).includes(confirmReset))
  assert.match(await send(player, TEXT, '跑商重置 确认'), /档案没删/)
  await send(player, TEXT, '跑商设置 仓615')
  assert.match(await send(admin, TEXT, confirmReset), /档案没删/)
  assert.match(await send(player, TEXT, '跑商档案'), /615仓/)
  await send(admin, TEXT, h.at(player), ' 跑商重置')
  assert.doesNotMatch(await send(admin, TEXT, '跑商重置 确认 ' + player), /已清除/)
  assert.match(await send(admin, TEXT, confirmReset), /已清除/)
  assert.deepEqual((await profiles()).map(r => r.uid).sort(), [admin, target].sort())
  assert.deepEqual(await grants(), [{ groupId: group, uid: player }])
})

test('群里配置了 / 前缀时，前置 @ 保留前缀规则，也能和 @机器人一起使用', async t => {
  const { send, profiles, grants } = await setup(t, ['/'])
  await send(admin, TEXT, '@' + target + ' 跑商设置 仓700')
  await send(admin, TEXT, h.at(target), '跑商设置 仓701')
  await send(admin, TEXT, target + ' /跑商设置 仓702')
  await send(admin, TEXT, '/' + target + ' 跑商设置 仓703')
  await send(admin, TEXT, '/跑商设置', h.at(target), ' 仓704')
  assert.deepEqual(await profiles(), [])

  const cases = [
    ['@' + target + ' /跑商设置 仓710'],
    [h.at(target), '/跑商设置 仓711'],
    [h.at(botId), ' ', h.at(target), ' /跑商设置 仓712'],
  ]
  for (const [index, parts] of cases.entries()) {
    const reply = await send(admin, TEXT, ...parts)
    assert.match(reply, /已保存/, parts.join(''))
    const rows = await profiles()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].uid, target)
    assert.equal(JSON.parse(rows[0].settings).maxLot, 710 + index)
  }
  assert.deepEqual(await grants(), [])
})
