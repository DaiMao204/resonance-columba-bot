import type { Context, Session } from 'koishi'
import type { GetPricesProducts } from './interfaces/get-prices'
import { createTradeProfile, type TradeProfile } from './interfaces/trade-profile'
import { formatTradeList, parseTradeEdit, parseTradeQuery } from './utils/trade-commands'
import { tradeHelp, tradeHelpFor } from './utils/trade-help'
import { encodeTradeCode, decodeTradeCode, validateTradeProfile } from './utils/trade-code'
import { planPersonalRoutes, type PersonalRoute } from './utils/personal-route'
import { accessCommands, extendTradeAccess, isTradeOwner, registerTradeAccess, tradeDenial, tradeGroup } from './trade-access'

interface ProfileRow {
  platform: string
  uid: string
  server: string
  settings: string
}

declare module 'koishi' {
  interface Tables {
    resonance_trade_profile: ProfileRow
  }
}

interface Market {
  editorUrl?: string
  prices: () => GetPricesProducts | undefined
  output: (message: string) => string
  steam: (session: Session) => boolean
  short: (session: Session) => boolean
}

type Query = ReturnType<typeof parseTradeQuery>
type Pending = {
  channel: string
  groupId?: string
  expires: number
  settings?: string
} & (
  | { kind: 'question'; city: string; product: string; query: Query; detail: boolean }
  | { kind: 'import'; draft: TradeProfile }
  | { kind: 'reset' }
)

export const DEFAULT_TRADE_PROFILE_URL = 'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html'
const edits = ['跑商设置', '跑商共振', '跑商投资', '跑商货量', '跑商解锁', '跑商排除']
const helpCommands = ['跑商帮助', '跑商档案帮助', '跑商help']
const commands = [
  '我的行情', '我的详细行情', '跑商档案', ...helpCommands, '跑商导入', '跑商导出', '跑商重置',
  '跑商1', '跑商2', '跑商3', '跑商商品', '跑商乘员', '跑商配置', ...edits,
]

function editorAddress(value = DEFAULT_TRADE_PROFILE_URL) {
  const address = value.trim()
  if (!/^https:\/\/[^\s<>]+$/i.test(address)) return ''
  try {
    const url = new URL(address)
    return url.username || url.password ? '' : url.href
  } catch { return '' }
}

function setupMessage(url: string, short: boolean, firstUse: boolean, groupOnly: boolean) {
  const lines = [firstUse ? '你还没有官服跑商档案。' : '跑商配置 · 官服双城']
  if (groupOnly) {
    lines.push('在本群发「跑商设置 仓600」，把 600 换成你的仓容，就能保存并试算。')
    if (url) lines.push(url, '也可以填表。档案码发到群里，群友能读出你的设置。愿意公开再把整条指令发到本群，核对后 5 分钟内回「跑商导入 确认」。')
    lines.push('查路线发「我的行情」，看用法发「跑商帮助」。')
    return lines.join('\n')
  }
  if (url) {
    lines.push(url, '填好表，把生成的整条指令私聊发给我。预览没问题，5 分钟内回「跑商导入 确认」。')
  }
  lines.push((url ? '也可以' : '可以') + '直接发「跑商设置 仓600」，把 600 换成你的仓容。我会保存设置，马上算一次路线。')
  if (!short) {
    lines.push(firstUse
      ? '只填仓容的话，默认声望 10，往返最多 3 书，抬砍各 20%。乘员按零共振算，商品沿用公共设置。'
      : url ? '想改旧档案，先私聊发「跑商导出」，把回复粘贴到配置页再改。' : '下次只想改仓容，发「跑商设置 仓800」就行。')
  }
  lines.push('查路线发「我的行情」，看用法发「跑商帮助」。')
  return lines.join('\n')
}

export function isPersonalTradeMessage(text: string) {
  const first = text.trim().split(/\s+/, 1)[0]
  return commands.includes(first.toLowerCase()) || accessCommands.includes(first)
}

function summary(p: TradeProfile) {
  const cities = Object.entries(p.prestige).map(([k, v]) => k + v).join('、')
  const roles = Object.keys(p.roles).length
  const goods = Object.keys(p.unlocked).length
  return [
    '官服 · ' + p.maxLot + '仓 · 往返最多' + p.maxRestock + '书',
    '默认声望' + p.defaultPrestige + (cities ? '，单独设置 ' + cities : ''),
    (p.maxRoles ? '默认满共振' : '默认零共振') + (roles ? '，单独设置' + roles + '人' : '') +
      ' · ' + (p.allUnlocked ? '商品默认全开' : '解锁跟随公共设置') + (goods ? '，单独设置' + goods + '项' : ''),
    '全局加购' + p.globalBonus + '% · 投资' + Object.keys(p.investments).length + '项 · 实测' +
      Object.keys(p.buyLots).length + '项 · 排除' + p.excluded.length + '站',
  ].join('\n')
}

function profilePage(p: TradeProfile, arg: string) {
  const lines = [
    summary(p), '砍价' + p.bargainPercent + '% / ' + p.bargainFatigue + '疲劳，抬价' + p.raisePercent + '% / ' + p.raiseFatigue + '疲劳',
    '红茶战争' + (p.redTea ? '开' : '关'),
    '排除 ' + (p.excluded.join('、') || '无'),
  ]
  for (const [label, entries] of Object.entries({ 共振: p.roles, 解锁: p.unlocked, 投资等级: p.investments, 每批货量: p.buyLots })) {
    for (const [name, value] of Object.entries(entries)) {
      lines.push(label + ' ' + name + ' ' + (typeof value === 'boolean' ? (value ? '已开' : '未开') : value))
    }
  }
  const pages = ['']
  for (const line of lines) {
    if (pages.at(-1).length + line.length > 450) pages.push('')
    pages[pages.length - 1] += line + '\n'
  }
  const page = Number(arg || 1)
  if (!Number.isInteger(page) || page < 1 || page > pages.length) return '档案一共 ' + pages.length + ' 页。发「跑商档案」回到第一页。'
  return pages[page - 1] + (page < pages.length ? '翻页发「跑商档案 ' + (page + 1) + '」' : '想改设置，发「跑商帮助」看示例。')
}

function routeLine(r: PersonalRoute, profile: TradeProfile) {
  return r.from + ' ↔ ' + r.to + '　' + r.go.restock + '+' + r.back.restock + '书 ' +
    (!profile.bargainPercent && !profile.raisePercent ? '双程不议价' : r.returnBargain ? '双程议价' : '回程不议价')
}

function formatPlan(routes: PersonalRoute[], profile: TradeProfile, detail: boolean, short: boolean) {
  const best = routes[0]
  if (!best) return '按现在的报价，没找到去回程都能赚钱的路线。试试换个起点，或看看哪些站被排除了、哪些货还没解锁。'
  const money = (r: PersonalRoute) => (r.profit / 10000).toFixed(2) + '万'
  const lines = [
    '个人预估 · ' + profile.maxLot + '仓　' + routeLine(best, profile),
    '利润 ' + money(best) + ' · 疲劳 ' + best.fatigue + ' · 综合指数 ' + best.score,
  ]
  if (!short) {
    for (const [label, leg] of [['去程', best.go], ['回程', best.back]] as const) {
      const cargo = leg.combinations.map(p => p.name + '×' + p.buyLot)
      lines.push(label + ' ' + (detail ? cargo : cargo.slice(0, 2)).join('、') + (!detail && cargo.length > 2 ? '等' : ''))
    }
    if (detail) {
      for (const r of routes.slice(1, 3)) lines.push('备选 ' + routeLine(r, profile) + ' · ' + money(r) + ' · 指数 ' + r.score)
      lines.push('综合指数 ≈ 往返利润 ÷（往返疲劳 + 33 × 总用书数）')
    } else lines.push('想看每样货买多少，发「我的详细行情」。改设置看「跑商帮助」。')
    if (profile.globalBonus || Object.keys(profile.investments).length) lines.push('全局加购和投资加成相加估算。填过实测量的货，直接用实测量。')
  }
  return lines.join('\n')
}

export function registerPersonalTrade(ctx: Context, market: Market) {
  const editor = editorAddress(market.editorUrl)
  let database: Context['database']
  // 普通行情不依赖数据库。只有服务就绪时才允许读写个人档案。
  ctx.inject?.(['database'], (scope) => {
    extendTradeAccess(scope)
    scope.model.extend('resonance_trade_profile', {
      platform: 'string(64)', uid: 'string(128)', server: 'string(16)', settings: 'text',
    }, { primary: ['platform', 'uid', 'server'] })
    database = scope.database
    scope.on('dispose', () => { database = undefined })
  })

  const pending = new Map<string, Pending>()
  const queues = new Map<string, Promise<string>>()
  const accountKey = (platform: string, uid: string) => JSON.stringify([platform, uid])
  // 授权变更和玩家指令走同一个队列，轮到指令执行时再查权限。
  async function enqueue(account: string, run: () => Promise<string>) {
    const action = (queues.get(account) ?? Promise.resolve('')).then(run, run)
    queues.set(account, action)
    try { return await action } finally { if (queues.get(account) === action) queues.delete(account) }
  }
  registerTradeAccess(ctx, () => database, (uid, run) => enqueue(accountKey('onebot', uid), run), (uid, group) => {
    const key = accountKey('onebot', uid)
    if (pending.get(key)?.groupId === group) pending.delete(key)
  })
  // 一份成功的报价快照只对应一个缓存。只缓存结果，不缓存发信人或会话。
  let snapshot: GetPricesProducts
  const cache = new Map<string, ReturnType<typeof planPersonalRoutes>>()

  async function handle(session: Session, account: string, command: string, args: string): Promise<string> {
    const db = database
    const denial = await tradeDenial(session, db)
    if (denial) return denial
    if (market.steam(session) && command !== '跑商配置' && !helpCommands.includes(command)) {
      return '个人路线目前仅支持官服普通双城。查 Steam 行情发「当前行情」。'
    }
    const groupOnly = !isTradeOwner(session)
    const short = market.short(session)
    if (command === '跑商配置') return setupMessage(editor, short, false, groupOnly)
    if (helpCommands.includes(command)) {
      const menu = tradeHelp(args, short, editor, groupOnly)
      return !args && !groupOnly ? menu + '\n管理群授权发「跑商权限」。' : menu
    }
    if (edits.includes(command) && !args) return tradeHelpFor(command, short, groupOnly)
    if (!db) return '机器人还没连上数据库，暂时用不了个人档案。发「当前行情」还能查公共路线。'
    const identity = { platform: session.platform, uid: session.userId, server: 'cn' }
    const [row] = await db.get('resonance_trade_profile', identity)
    const groupId = tradeGroup(session)
    const channel = JSON.stringify([session.selfId, groupId, session.channelId, session.isDirect])
    const now = Date.now()
    for (const [key, task] of pending) if (task.expires <= now) pending.delete(key)
    const previous = pending.get(account)
    const task = previous?.channel === channel && previous.settings === row?.settings ? previous : undefined
    const context = { channel, groupId, expires: now + 300000, settings: row?.settings }
    async function save(p: TradeProfile) {
      const settings = JSON.stringify(validateTradeProfile(p))
      await db.upsert('resonance_trade_profile', [{ ...identity, settings }])
      pending.delete(account)
      context.settings = settings
    }
    function query(p: TradeProfile, q: Query, detail: boolean, ask: boolean) {
      const prices = market.prices()
      if (!prices || !Object.keys(prices).length) return market.output('')
      if (prices !== snapshot) { cache.clear(); snapshot = prices }
      const effective = { ...p, maxRestock: q.maxRestock ?? p.maxRestock }
      const key = JSON.stringify([effective, q.from, ask])
      let plan = cache.get(key)
      if (!plan) {
        plan = planPersonalRoutes(prices, effective, { from: q.from, ask })
        if (cache.size >= 128) cache.delete(cache.keys().next().value)
        cache.set(key, plan)
      }
      let result = formatPlan(plan.routes, effective, detail, short)
      const question = plan.question
      if (ask && question) {
        const { city, product, alternative } = question
        pending.set(account, { ...context, kind: 'question', city, product, query: q, detail })
        result += '\n' + city + '的「' + product + '」解锁了吗？这条路线算上了这件货。'
        if (!short) result += '\n没解锁的话，' + (alternative ? '建议改跑 ' + routeLine(alternative, effective) : '暂时没找到其他赚钱的路线。')
        result += '\n已开回「跑商1」，没开回「跑商2」，跳过回「跑商3」。5 分钟内在这里回就行。'
      }
      return market.output(result)
    }

    if (command === '跑商重置') {
      if (!row) return setupMessage(editor, short, true, groupOnly)
      if (!args) {
        pending.set(account, { ...context, kind: 'reset' })
        return '确定要删掉你的官服跑商档案吗？5 分钟内在这里回「跑商重置 确认」才会删除。'
      }
      if (args !== '确认' || task?.kind !== 'reset') return '档案没删。要重置的话，先在这里发「跑商重置」。'
      await db.remove('resonance_trade_profile', identity)
      pending.delete(account)
      return '已清除你的官服跑商档案。'
    }
    if (command === '跑商导入') {
      if (args === '确认') {
        if (task?.kind !== 'import') return '这里没有待确认的档案。把「跑商导入」开头的整条指令再发一次。'
        await save(task.draft)
        return '已导入。\n' + query(task.draft, {}, false, true)
      }
      if (!args) return groupOnly
        ? '档案码发到群里，群友能读出你的设置。愿意公开再把「跑商导入 R1.…」整条发到本群。'
        : '把配置页或「跑商导出」给你的整条指令私聊发给我，开头是「跑商导入 R1.…」。'
      let draft: TradeProfile
      try { draft = decodeTradeCode(args) } catch (e) { return e.message }
      pending.set(account, { ...context, kind: 'import', draft })
      return '档案预览 · 尚未保存\n' + summary(draft) + '\n' + (row ? '确认后会覆盖原档案。' : '') +
        '没问题的话，5 分钟内在这里回「跑商导入 确认」保存。'
    }

    let p: TradeProfile
    try { p = row ? validateTradeProfile(JSON.parse(row.settings)) : createTradeProfile() }
    catch { return '旧档案和现在的数据对不上。试试重新导入备份，或发「跑商重置」重新建档。' }
    if (edits.includes(command)) {
      try { p = parseTradeEdit(p, command, args) } catch (e) { return e.message }
      await save(p)
      const saved = short ? '已保存。' : '已保存 · ' + summary(p)
      return saved + '\n' + query(p, {}, false, true)
    }
    if (command === '跑商商品' || command === '跑商乘员') {
      if (short && !groupOnly) return '这个群开了极简模式。私聊我发同一条指令，就能看完整列表。'
      try { return (row ? '' : '你还没建档，下面用的是默认设置。\n') + formatTradeList(p, command, args) }
      catch (e) { return e.message }
    }
    if (!row) return setupMessage(editor, short, true, groupOnly)
    if (command === '跑商档案') return short ? summary(p) : profilePage(p, args)
    if (command === '跑商导出') {
      if (groupOnly && args !== '确认') return '档案码发到群里，群友能读出你的设置。愿意公开再发「跑商导出 确认」。'
      return '跑商导入 ' + encodeTradeCode(p)
    }
    if (/^跑商[123]$/.test(command)) {
      if (args || task?.kind !== 'question') return '这里没有待确认的商品。发「我的行情」再查一次吧。'
      const { city, product } = task
      if (command === '跑商3') { pending.delete(account); return '这次先跳过，解锁记录没改。\n' + query(p, task.query, task.detail, false) }
      p.unlocked[city + '/' + product] = command === '跑商1'
      await save(p)
      return '已记录 ' + city + '的「' + product + '」' + (command === '跑商1' ? '已解锁' : '未解锁') + '。\n' +
        query(p, task.query, task.detail, false)
    }
    let q: Query
    try { q = parseTradeQuery(args) } catch (e) { return e.message }
    pending.delete(account)
    return query(p, q, command === '我的详细行情', true)
  }

  for (const command of commands) {
    ctx.command(command + ' [args:text]').action(async ({ session }, args = '') => {
      if (!session?.platform || !session.userId) return '没认出发消息的账号，暂时没法查看或修改档案。'
      const account = accountKey(session.platform, session.userId)
      try {
        return await enqueue(account, () => handle(session, account, command, args.trim()))
      } catch (err) {
        ctx.logger('resonance-trade').warn('个人行情操作失败 (%s)', err?.name ?? 'Error')
        return '刚才没处理完。过会儿发「跑商档案」，看看设置有没有保存。'
      }
    })
  }
}
