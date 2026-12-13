const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { Bot, Context, Universal, h } = require('koishi')
const sqlite = require('@koishijs/plugin-database-sqlite').default

const source = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/index.ts')],
  platform: 'node', bundle: true, write: false, external: ['koishi', 'axios'],
}).outputFiles[0].text

const admin = '1443197830', player = '987654321', botId = '100000001'
const marketGroup = '957035373', group = '123456789'
const chats = [group, marketGroup, undefined]
const { TEXT, DIRECT } = Universal.Channel.Type

async function setup(t) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koishi-wulinyuan-'))
  let current
  async function restart() {
    await current?.stop()
    current = await startBot(baseDir)
    return current.send
  }
  t.after(async () => {
    try {
      await current?.stop()
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true })
    }
  })
  return { baseDir, restart, send: await restart() }
}

async function startBot(baseDir) {
  const bundle = { exports: {} }
  const requests = []
  const offline = id => id === 'axios' ? { get(url) { requests.push(url); throw new Error('禁止联网') } } : require(id)
  new Function('require', 'module', 'exports', source)(offline, bundle, bundle.exports)

  const ctx = new Context({ prefix: ['/', ''] })
  ctx.baseDir = baseDir
  ctx.plugin(sqlite, { path: ':memory:' })
  ctx.plugin(bundle.exports, { QQID: botId, DataUrl: '', StartUrl: '', SteamOpen: false })
  let serial = 0
  const bots = {}, replies = [], deletions = []
  const transport = ctx.plugin(scope => {
    for (const platform of ['onebot', 'qq']) {
      const bot = bots[platform] = new Bot(scope, {}, platform)
      bot.user = { id: botId }
      bot.sendMessage = async (channelId, elements) => {
        replies.push(elements.join(''))
        return [String(++serial)]
      }
      bot.deleteMessage = async (channelId, messageId) => { deletions.push(messageId) }
    }
  })
  await ctx.start()

  async function send(channel, command, userId = admin, platform = 'onebot') {
    replies.length = deletions.length = 0
    const session = bots[platform].session({
      type: 'message', user: { id: userId }, guild: channel ? { id: channel } : undefined,
      channel: channel ? { type: TEXT, id: channel } : { type: DIRECT, id: 'private:' + userId },
      message: { id: String(++serial), elements: [h.text(command)] },
    })
    await ctx.parallel(session, 'message', session)
    const label = [platform, userId, channel || '私聊', command].join(' ')
    assert.ok(replies.length <= 1, label + ' 重复回复')
    if (platform === 'onebot' && userId === admin) assert.deepEqual(deletions, [], label + ' 被撤回')
    return replies[0] ?? ''
  }
  async function stop() {
    await transport.dispose()
    await ctx.stop()
    assert.deepEqual(requests, [])
  }
  return { send, stop }
}

test('OneBot 管理员在普通群、行情群和私聊均可查询、切换武林源模式', async t => {
  const { send } = await setup(t)
  for (const channel of chats) {
    assert.match(await send(channel, '武林源状态'), /^武林源 · 自动\n/)
    for (const [command, mode] of [['武林源开启', '手动开启'], ['武林源关闭', '手动关闭'], ['武林源自动', '自动']]) {
      const reply = await send(channel, command)
      assert.equal(reply.split('\n')[0], '武林源 · ' + mode)
      assert.doesNotMatch(reply, /重启前有效/)
      assert.equal(await send(channel, '武林源状态'), reply)
      assert.equal(await send(channel ? undefined : group, '武林源状态'), reply)
    }
  }
})

test('群内跑商授权及其他平台同号都不能查询或修改武林源开关', async t => {
  const { send } = await setup(t)
  assert.match(await send(group, '跑商授权 ' + player), /已授权/)
  for (const command of ['武林源状态', '武林源开启', '武林源关闭', '武林源自动']) {
    // 先切到与待测命令不同的模式，避免权限校验失败却因值没变而漏报。
    const before = await send(undefined, command === '武林源开启' ? '武林源关闭' : '武林源开启')
    assert.match(before, /^武林源 · 手动/)
    for (const channel of chats) {
      for (const [userId, platform] of [[player, 'onebot'], [admin, 'qq']]) {
        const reply = await send(channel, command, userId, platform)
        assert.match(reply, /^只有跑商管理员/)
        assert.doesNotMatch(reply, /武林源 · |买价时间|手动开启|手动关闭/)
        assert.equal(await send(undefined, '武林源状态'), before)
      }
    }
  }
})

test('保存武林源模式失败时回滚，恢复后可继续切换并从同一 Koishi 数据目录重启', async t => {
  const { send, baseDir, restart } = await setup(t)
  const directory = path.join(baseDir, 'data', 'resonance-columba-bot')
  const file = path.join(directory, 'wulinyuan.json')
  const open = await send(marketGroup, '武林源开启')
  assert.match(open, /^武林源 · 手动开启\n/)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).mode, 'open')

  // 让临时文件可以写入，但在最后替换配置文件时遇到同名目录。
  const backup = file + '.saved'
  fs.renameSync(file, backup)
  fs.mkdirSync(file)
  const warning = t.mock.method(console, 'warn', () => {})
  assert.match(await send(undefined, '武林源关闭'), /没能保存.*原来的模式/)
  warning.mock.restore()
  assert.equal(await send(group, '武林源状态'), open)
  assert.deepEqual(fs.readdirSync(directory).filter(name => name.endsWith('.tmp')), [])
  fs.rmdirSync(file)
  fs.renameSync(backup, file)

  const closed = await send(undefined, '武林源关闭')
  assert.match(closed, /^武林源 · 手动关闭\n已停止推荐跨币路线/)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).mode, 'closed')
  const afterRestart = await restart()
  assert.equal(await afterRestart(marketGroup, '武林源状态'), closed)
  assert.equal(await afterRestart(group, '武林源开启'), open)
  const afterSecondRestart = await restart()
  assert.equal(await afterSecondRestart(undefined, '武林源状态'), open)
})
