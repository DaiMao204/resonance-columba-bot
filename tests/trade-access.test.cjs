const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { Context, h } = require('koishi')
const sqlite = require('@koishijs/plugin-database-sqlite').default

const source = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/personal-trade.ts')],
  platform: 'node', bundle: true, write: false, external: ['koishi'],
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('require', 'module', 'exports', source)(require, bundle, bundle.exports)
const { registerPersonalTrade, isPersonalTradeMessage } = bundle.exports

const admin = '1443197830', player = '987654321', other = '987654322'
const groupA = '123456789', groupB = '123456780', direct = null
const denied = /没开通|未开通/
const code = /跑商导入 R1\.[\w-]+/

async function setup(t, useDatabase = true) {
  const ctx = new Context({ prefix: [''] })
  if (useDatabase) ctx.plugin(sqlite, { path: ':memory:' })
  const market = {
    prices: () => undefined, output: () => '尚未就绪',
    steam: () => false, short: () => false,
  }
  const plugin = scope => registerPersonalTrade(scope, market)
  let fork = ctx.plugin(plugin)
  async function reload() {
    await fork.dispose()
    fork = ctx.plugin(plugin)
    await ctx.lifecycle.flush()
  }
  await ctx.start()
  t.after(() => ctx.stop())
  async function send(message, userId = player, group = groupA, platform = 'onebot') {
    const [name, ...args] = message.split(' ')
    const command = ctx.$commander.get(name)
    assert.ok(command, name)
    const session = {
      app: ctx, platform, userId, selfId: '100000001',
      isDirect: group === direct, channelId: group ?? 'private:' + userId,
      guildId: group ?? undefined, content: message, elements: h.parse(message),
      user: { authority: 1, permissions: [] }, channel: { permissions: [] },
      text: key => key, resolve: value => value,
    }
    return command.execute({ ...command.parse(args.join(' ')), session })
  }
  const manage = (message, group = groupA) => send(message, admin, group)
  const rows = () => ctx.database.get('resonance_trade_profile', {})
  return { send, manage, rows, reload }
}

test('管理员在群聊和私聊查看同一份跑商权限说明，不显示当前群号', async t => {
  const { manage } = await setup(t)
  const reply = await manage('跑商权限')
  assert.equal(await manage('跑商权限', direct), reply)
  assert.equal(await manage('跑商权限 帮助'), reply)
  assert.doesNotMatch(reply, new RegExp(groupA))
  assert.deepEqual(reply.split('\n').slice(2), [
    '跑商授权 群号 QQ号',
    '跑商撤销 群号 QQ号',
    '跑商权限 查询 QQ号',
    '跑商名单',
    '（仅私聊）跑商权限 群列表',
  ])
})

test('personal commands default to denied and only the OneBot administrator can grant access', async t => {
  const { send, manage, rows } = await setup(t)
  for (const command of ['跑商权限', '跑商授权', '跑商撤销']) assert.ok(isPersonalTradeMessage(command))
  assert.match(await manage('跑商权限'), /授权/)
  for (const command of [
    '跑商设置 仓700', '我的行情', '我的详细行情', '跑商档案', '跑商导出', '跑商重置 确认',
    '跑商导入 R1.bad', '跑商导入 确认', '跑商配置帮助', '跑商配置帮助 8', '跑商帮助', '跑商档案帮助 4', '跑商help',
    '跑商配置', '跑商投资', '跑商解锁', '跑商商品 7港', '跑商乘员 7港', '跑商共振', '跑商排除', '跑商货量',
  ]) {
    assert.match(await send(command), denied, command)
  }
  assert.match(await send('跑商设置 仓700', player, direct), /私聊/)
  for (const [user, platform] of [[player, 'onebot'], [admin, 'other']]) {
    assert.doesNotMatch(await send('跑商授权 ' + player, user, groupA, platform), /已授权/)
    assert.match(await manage('跑商权限 查询 ' + player), /未授权/)
  }
  assert.deepEqual(await rows(), [])
  assert.match(await manage('跑商授权 ' + h.at(player)), /已授权/)
  assert.doesNotMatch(await send('跑商设置 仓800', player, groupA, 'other'), /已保存/)
  assert.match(await send('跑商设置 仓800', other), denied)
  assert.doesNotMatch(await send('跑商权限 名单', other), new RegExp(player))
  assert.doesNotMatch(await send('跑商撤销 ' + player, other), /已撤销/)
  assert.match(await manage('跑商权限 查询 ' + player), /已授权/)
  assert.deepEqual(await rows(), [])
})

test('group permissions are isolated and never allow players into private chat', async t => {
  const { send, manage, rows } = await setup(t)
  assert.match(await manage('跑商授权 ' + player), /已授权/)
  assert.match(await send('跑商设置 仓735'), /已保存/)
  const before = await rows()
  for (const message of ['跑商档案', '跑商设置 仓800', '跑商导出', '跑商导出 确认', '我的行情']) {
    const result = await send(message, player, direct)
    assert.match(result, /私聊/)
    assert.doesNotMatch(result, /735仓|已保存|R1\./)
  }
  assert.deepEqual(await rows(), before)
  assert.match(await send('跑商档案', player, groupB), denied)
  assert.match(await manage('跑商权限 查询 ' + player, groupB), /未授权/)
  assert.doesNotMatch(await manage('跑商权限 名单', groupB), new RegExp(player))
  assert.match(await manage('跑商授权 ' + groupB + ' ' + player, direct), /已授权/)
  assert.match(await manage('跑商权限 名单 ' + groupB, direct), new RegExp(player))
  const groups = await manage('跑商权限 群列表', direct)
  for (const group of [groupA, groupB]) assert.match(groups, new RegExp(group))
  assert.match(await manage('跑商撤销 ' + player), /已撤销/)
  assert.match(await send('跑商档案'), denied)
  assert.match(await send('跑商档案', player, groupB), /735仓/)
  assert.match(await send('跑商档案', player, direct), /私聊/)
  assert.match(await manage('跑商权限 撤销 ' + groupB + ' ' + player, direct), /已撤销/)
  assert.match(await send('跑商档案', player, direct), /私聊/)
  assert.match(await send('跑商档案', player, groupB), denied)
  assert.equal((await rows()).length, 1)
  assert.match(await manage('跑商权限 授权 ' + groupA + ' ' + player, direct), /已授权/)
  assert.match(await send('跑商档案'), /735仓/)
})

test('管理员私聊和授权群收到相同的配置说明，玩家在原群预览并确认导入', async t => {
  const { send, manage, rows } = await setup(t)
  const reply = await manage('跑商配置', direct)
  assert.equal(reply.split('\n').length, 4)
  assert.doesNotMatch(reply, /私聊/)
  assert.equal(await manage('跑商配置'), reply)
  await manage('跑商授权 ' + player)
  assert.equal(await send('跑商配置'), reply)
  await manage('跑商设置 仓712')
  const command = await manage('跑商导出', direct)
  assert.match(command, code)
  const personalized = reply.replace('trade-profile.html', 'trade-profile.html#profile=' + command.split(' ')[1])
  assert.equal(await manage('跑商配置', direct), personalized)
  assert.equal(await manage('跑商配置'), personalized)
  assert.match(await send(command, player, groupB), denied)
  assert.match(await send(command), /预览.*尚未保存[\s\S]*712[\s\S]*跑商导入 确认/)
  assert.equal(await send('跑商配置'), reply)
  assert.equal((await rows()).length, 1)
  assert.match(await send('跑商导入 确认'), /已导入/)
  assert.match(await send('跑商档案'), /712仓/)
  assert.equal(await send('跑商配置'), personalized)
  await manage('跑商撤销 ' + player)
  assert.match(await send('跑商配置'), denied)
  assert.doesNotMatch(await send('跑商配置'), /#profile=/)
})

test('a group export requires consent and revocation cancels earlier destructive confirmations', async t => {
  const { send, manage, rows } = await setup(t)
  async function regrant() {
    assert.match(await manage('跑商撤销 ' + player), /已撤销/)
    assert.match(await manage('跑商授权 ' + player), /已授权/)
  }
  await manage('跑商授权 ' + player)
  await send('跑商设置 仓710')
  const warning = await send('跑商导出')
  assert.match(warning, /跑商导出 确认/)
  assert.doesNotMatch(warning, code)
  const exported = await send('跑商导出 确认')
  assert.match(exported, code)
  await send('跑商设置 仓820')
  const before = await rows()
  assert.match(await send('跑商重置'), /跑商重置 确认/)
  await regrant()
  assert.doesNotMatch(await send('跑商重置 确认'), /已清除/)
  assert.deepEqual(await rows(), before)
  assert.match(await send(exported.match(code)[0]), /跑商导入 确认/)
  await regrant()
  assert.doesNotMatch(await send('跑商导入 确认'), /已导入/)
  assert.deepEqual(await rows(), before)
})

test('missing database cannot grant access or save a profile', async t => {
  const { send, manage } = await setup(t, false)
  assert.match(await manage('跑商授权 ' + player), /数据库/)
  assert.doesNotMatch(await send('跑商设置 仓800'), /已保存/)
})

test('插件重载后从数据库恢复授权，撤销后重载仍拒绝', async t => {
  const { send, manage, reload } = await setup(t)
  await manage('跑商授权 ' + player)
  assert.match(await send('跑商设置 仓701'), /已保存/)
  await reload()
  assert.match(await send('跑商档案'), /701仓/)
  await manage('跑商撤销 ' + player)
  await reload()
  assert.match(await send('跑商档案'), denied)
})

test('管理员在群聊和私聊均可用，群内管理不能操作其他群或一次误授权多个人', async t => {
  const { send, manage } = await setup(t)
  assert.match(await manage('跑商设置 仓771', direct), /已保存/)
  assert.match(await manage('跑商档案', groupB), /771仓/)
  const help = await manage('跑商配置帮助', direct)
  assert.match(help, /^跑商配置帮助\n/)
  assert.doesNotMatch(help, /跑商权限/)
  assert.match(await manage('跑商撤销 ' + admin), /不能撤销/)
  assert.match(await manage('跑商权限 群列表'), /私聊/)
  for (const target of [groupB + ' ' + player, h.at(player) + ' ' + h.at(other), h('at', { type: 'all' }), '0', '-1', 'abc']) {
    assert.doesNotMatch(await manage('跑商授权 ' + target), /已授权/)
  }
  assert.match(await send('跑商配置'), denied)
  assert.match(await send('跑商配置', player, groupB), denied)
  assert.match(await manage('跑商授权 ' + h('at', { id: player, name: '昵称 有空格' })), /已授权/)
  assert.match(await manage('跑商授权 ' + player), /已授权/)
  assert.equal((await manage('跑商名单')).split(player).length, 2)
  assert.equal(await send('跑商配置帮助'), help)
  for (const message of ['我的行情', '跑商配置', '跑商帮助', '跑商配置帮助 1', '跑商帮助 7', '跑商配置帮助 8', '跑商导入']) {
    assert.doesNotMatch(await send(message), /私聊|跑商权限/)
  }
  assert.match(await manage('跑商撤销 ' + h.at(player)), /已撤销/)
  assert.match(await send('跑商帮助'), denied)
  assert.match(await send('跑商配置帮助'), denied)
})

test('名单独立分页，授权和撤销与玩家同时发来的指令按顺序生效', async t => {
  const { manage, send } = await setup(t)
  for (let i = 0; i < 21; ++i) await manage('跑商授权 ' + (400000000 + i))
  const list = await manage('跑商名单')
  assert.match(list, /400000000.*400000019/)
  assert.doesNotMatch(list, /400000020/)
  assert.match(list, /跑商名单 2/)
  assert.match(await manage('跑商名单 ' + groupA + ' 2', direct), /400000020/)
  const [, granted] = await Promise.all([manage('跑商授权 ' + player), send('跑商设置 仓760')])
  assert.match(granted, /已保存/)
  const [, blocked] = await Promise.all([manage('跑商撤销 ' + player), send('跑商设置 仓880')])
  assert.match(blocked, denied)
  await manage('跑商授权 ' + player)
  assert.match(await send('跑商档案'), /760仓/)
})
