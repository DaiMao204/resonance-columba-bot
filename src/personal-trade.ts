import { h, type Context, type Session } from 'koishi'
import type { GetPricesProducts } from './interfaces/get-prices'
import { createTradeProfile, tradeInvestment, tradeMasters, tradeRoleTier, tradeRoleTiers, visibleRoleLevels, type TradeProfile } from './interfaces/trade-profile'
import { formatTradeList, parseTradeEdit, parseTradeQuery } from './utils/trade-commands'
import { tradeHelp, tradeHelpFor } from './utils/trade-help'
import { encodeTradeCode, decodeTradeCode, splitTradeLink, tradeProfileLink, validateTradeProfile } from './utils/trade-code'
import { planPersonalRoutes, type PersonalRoute } from './utils/personal-route'
import { formatRoundTripLine } from './utils/route-page-utils'
import { accessCommands, extendTradeAccess, isTradeOwner, registerTradeAccess, TRADE_OWNER_QQ, tradeDenial, tradeGroup } from './trade-access'
import { normalizeTradeTarget, tradeTarget } from './utils/trade-target'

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
  | { kind: 'import'; draft: TradeProfile }
  | { kind: 'reset' }
)

export const DEFAULT_TRADE_PROFILE_URL = 'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html'
const edits = ['跑商设置', '跑商共振', '跑商投资', '跑商货量', '跑商解锁', '跑商排除']
const helpCommands = ['跑商配置帮助', '跑商帮助', '跑商档案帮助', '跑商help']
const commands = [
  '我的行情', '我的详细行情', '跑商档案', ...helpCommands, '跑商导入', '跑商导出', '跑商重置',
  '跑商商品', '跑商乘员', '跑商配置', ...edits,
]
const profileCommands = commands.filter(name => !helpCommands.includes(name))

function editorAddress(value = DEFAULT_TRADE_PROFILE_URL) {
  const address = value.trim()
  if (!/^https:\/\/[^\s<>]+$/i.test(address)) return ''
  try {
    const { url } = splitTradeLink(address)
    return url.username || url.password ? '' : url.href
  } catch { return '' }
}

function setupMessage(url: string, short: boolean, firstUse: boolean, groupOnly: boolean, target?: string) {
  if (target && url) {
    return [
      '跑商配置 · QQ ' + target, url,
      '填好表，先 @ 这位玩家，再粘贴生成的整条指令。',
      '核对预览后，5 分钟内回「@' + target + ' 跑商导入 确认」。',
    ].join('\n')
  }
  const lines = [firstUse ? '你还没有官服跑商档案。' : '跑商配置']
  if (!firstUse && url) {
    lines.push(url,
      '填好表之后把生成的整条指令发出来，随后检查预览',
      '预览没问题后，在5分钟内回「跑商导入 确认」即可',
    )
    return lines.join('\n')
  }
  if (groupOnly) {
    lines.push('在本群发「跑商设置 仓600」，把 600 换成你的仓容，就能保存并试算。')
    if (url) lines.push(url, '也可以填表。档案码发到群里，群友能读出你的设置。愿意公开再把整条指令发到本群，核对后 5 分钟内回「跑商导入 确认」。')
    lines.push('查路线发「我的行情」，看用法发「跑商配置帮助」。')
    return lines.join('\n')
  }
  if (url) {
    lines.push(url, '填好表，把生成的整条指令发到群里或私聊发给我。核对预览后，5 分钟内在原聊天里回「跑商导入 确认」。')
  }
  lines.push((url ? '也可以' : '可以') + '直接发「跑商设置 仓600」，把 600 换成你的仓容。我会保存设置，马上算一次路线。')
  if (!short) {
    lines.push(firstUse
      ? '只填仓容的话，贸易 1 级，声望 0 级，往返最多用 6 本书，抬砍目标各 20%。乘员按零共振算，只买常驻商品。'
      : '下次只想改仓容，发「跑商设置 仓800」就行。')
  }
  lines.push('查路线发「我的行情」，看用法发「跑商配置帮助」。')
  return lines.join('\n')
}

export function isPersonalTradeMessage(text: string) {
  const first = text.trim().split(/\s+/, 1)[0]
  return commands.includes(first.toLowerCase()) || accessCommands.includes(first)
}

function summary(p: TradeProfile) {
  const cities = Object.entries(p.prestige).map(([k, v]) => k + v).join('、')
  const roles = Object.keys(visibleRoleLevels(p.roles)).length
  const goods = Object.keys(p.unlocked).length
  return [
    '官服 · ' + p.maxLot + '仓 · 往返最多' + p.maxRestock + '书',
    '贸易' + p.tradeLevel + '级 · 砍价目标' + p.bargainPercent + '% · 抬价目标' + p.raisePercent + '%',
    '默认声望' + p.defaultPrestige + (cities ? '，单独设置 ' + cities : ''),
    (p.maxRoles ? '默认满共振' : '默认零共振') + (roles ? '，单独设置' + roles + '人' : '') +
      ' · ' + (p.allUnlocked ? '商品默认全开' : '默认只买常驻商品') + (goods ? '，单独设置' + goods + '项' : ''),
    '全交易所进货量提升' + p.globalBonus + '%' + (p.globalBonus > tradeInvestment.maxGlobalPercent ? '（按上限56%计算）' : '') +
      ' · 单品投资' + Object.keys(p.investments).length + '项 · 实测' +
      Object.keys(p.buyLots).length + '项 · 排除' + p.excluded.length + '站',
  ].join('\n')
}

function profilePage(p: TradeProfile, arg: string, prefix: string) {
  const lines = [
    summary(p),
    '红茶战争' + (p.redTea ? '开' : '关'),
    '排除 ' + (p.excluded.join('、') || '无'),
  ]
  for (const [label, entries] of Object.entries({ 跑商共振: visibleRoleLevels(p.roles), 解锁: p.unlocked, 投资等级: p.investments, 每批货量: p.buyLots })) {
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
  if (!Number.isInteger(page) || page < 1 || page > pages.length) return '档案一共 ' + pages.length + ' 页。发「' + prefix + '跑商档案」回到第一页。'
  return pages[page - 1] + (page < pages.length ? '翻页发「' + prefix + '跑商档案 ' + (page + 1) + '」' : '想改设置，发「跑商配置帮助」看示例。')
}

function routeLine(r: PersonalRoute) {
  return r.from + ' ↔ ' + r.to + '　' + r.go.restock + '+' + r.back.restock + '书 ' +
    marketHaggle(r)
}

function formatEstimate(best: PersonalRoute, profile: TradeProfile) {
  const money = (r: PersonalRoute) => (r.profit / 10000).toFixed(2) + '万'
  return [
    '个人预估 · ' + profile.maxLot + '仓　' + routeLine(best),
    '利润 ' + money(best) + ' · 疲劳 ' + Math.round(best.fatigue * 10) / 10 + ' · 综合指数 ' + best.score,
  ].join('\n')
}

function marketTitle(p: TradeProfile) {
  const prestige = new Set(tradeMasters.map(city => p.prestige[city] ?? p.defaultPrestige))
  const levels = Object.entries(tradeRoleTiers).map(([name, tiers]) => {
    const level = tradeRoleTier(name, p.roles[name] ?? (p.maxRoles ? 5 : 0))
    return { level, full: level === tiers.at(-1) }
  })
  const cityLabel = prestige.size > 1 ? '自定义声望' : prestige.has(20) ? '满声望' : '声望' + [...prestige][0]
  const roleLabel = levels.every(r => r.full) ? '满共振' : levels.every(r => !r.level) ? '零共振' : '自定义共振'
  const haggle = !p.bargainPercent && !p.raisePercent ? '不抬砍'
    : '贸易' + p.tradeLevel + '级 目标砍' + p.bargainPercent + '%抬' + p.raisePercent + '%'
  return '自身综合利润往返跑商行情 ' + haggle + ' ' + cityLabel + ' ' + roleLabel + ' ' + p.maxLot + '货仓'
}

function marketHaggle(route: PersonalRoute) {
  const attempts = ({ buyAttempts, sellAttempts }: PersonalRoute['go']) => {
    if (!buyAttempts && !sellAttempts) return '不抬砍'
    return '最多' + (buyAttempts ? '砍' + buyAttempts + '次' : '') + (sellAttempts ? '抬' + sellAttempts + '次' : '')
  }
  const go = attempts(route.go), back = attempts(route.back)
  if (go === back) return go === '不抬砍' ? go : '每程' + go
  return '去程' + go + ' 回程' + back
}

export function shortDetailDenial() {
  return '为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126'
}

function formatPlan(plan: ReturnType<typeof planPersonalRoutes>, p: TradeProfile, detail: boolean, short: boolean) {
  const best = plan.routes[0]
  const line = (route: PersonalRoute) => formatRoundTripLine({
    fromCity: route.from, toCity: route.to, fromCityRestock: route.go.restock, toCityRestock: route.back.restock,
    generalProfitIndex: route.score, Bargain: marketHaggle(route),
  }, short)
  if (short) return '自身' + line(best)
  if (!detail) {
    return ['自身综合利润往返跑商行情第一名', line(best), '具体排行请使用指令 我的详细行情 查看'].join('\n\n')
  }
  // 公共排行从 1 书开始。个人上限允许 0 书，首选不用书时也列出这一档。
  const start = best.go.restock + best.back.restock === 0 ? 0 : 1
  return [marketTitle(p), ...plan.bestByRestock.slice(start).map(line)].join('\n')
}

export function registerPersonalTrade(ctx: Context, market: Market) {
  const editor = editorAddress(market.editorUrl)
  ctx.before?.('attach', session => normalizeTradeTarget(session, profileCommands))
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
  const taskKey = (account: string, actor: string) => JSON.stringify([account, actor])
  // 授权变更和玩家指令走同一个队列，轮到指令执行时再查权限。
  async function enqueue(account: string, run: () => Promise<string>) {
    const action = (queues.get(account) ?? Promise.resolve('')).then(run, run)
    queues.set(account, action)
    try { return await action } finally { if (queues.get(account) === action) queues.delete(account) }
  }
  registerTradeAccess(ctx, () => database, (uid, run) => enqueue(accountKey('onebot', uid), run), (uid, group) => {
    const key = taskKey(accountKey('onebot', uid), uid)
    if (pending.get(key)?.groupId === group) pending.delete(key)
  })
  // 一份成功的报价快照只对应一个缓存。只缓存结果，不缓存发信人或会话。
  let snapshot: GetPricesProducts
  const cache = new Map<string, ReturnType<typeof planPersonalRoutes>>()

  async function handle(session: Session, uid: string, command: string, args: string): Promise<string> {
    const db = database
    const denial = await tradeDenial(session, db)
    if (denial) return denial
    const short = market.short(session)
    if (short && command === '我的详细行情') return shortDetailDenial()
    const target = uid !== session.userId ? uid : undefined
    const prefix = target ? '@' + target + ' ' : ''
    // 共享的帮助、列表和报错里，示例指令独占一行或写在「」中。只改示例，保留原始档案码和行情。
    function examples(text: string) {
      if (!target) return text
      return text.replace(/(^|「)([^\s「」]+)(?=[\s」]|$)/gm, (match, start, name) =>
        profileCommands.includes(name) ? start + prefix + name : match)
    }
    if (market.steam(session) && command !== '跑商配置' && !helpCommands.includes(command)) {
      return '个人路线目前仅支持官服普通双城。查 Steam 行情发「当前行情」。'
    }
    const groupOnly = !isTradeOwner(session)
    if (command === '跑商配置' && !target && (!editor || !db)) return setupMessage(editor, short, false, groupOnly)
    if (helpCommands.includes(command)) return tradeHelp(args, short, editor, groupOnly)
    if (edits.includes(command) && !args) return examples(tradeHelpFor(command, short, groupOnly))
    if (!db) return '机器人还没连上数据库，暂时用不了个人档案。发「当前行情」还能查公共路线。'
    const identity = { platform: session.platform, uid, server: 'cn' }
    const [row] = await db.get('resonance_trade_profile', identity)
    if (command === '跑商配置') {
      // 只载入目标账号已确认的档案。链接本身不包含目标或操作者的 QQ 号。
      if (!editor) return '目前没有配置页。可以发「' + prefix + '跑商设置 仓600」直接设置货仓。'
      try {
        const link = row ? tradeProfileLink(editor, JSON.parse(row.settings)) : editor
        return setupMessage(link, short, false, groupOnly, target)
      } catch {
        return '没能读出已保存的跑商档案。请检查档案版本，或发「跑商配置帮助 8」查看导入方法。'
      }
    }
    const groupId = tradeGroup(session)
    const channel = JSON.stringify([session.selfId, groupId, session.channelId, session.isDirect])
    // 同一份档案共用写队列，待确认操作还要按实际发信人分开。
    const profile = accountKey(session.platform, uid)
    const account = taskKey(profile, session.userId)
    function invalidateDrafts() {
      pending.delete(taskKey(profile, uid))
      pending.delete(taskKey(profile, TRADE_OWNER_QQ))
    }
    const now = Date.now()
    for (const [key, task] of pending) if (task.expires <= now) pending.delete(key)
    const previous = pending.get(account)
    const task = previous?.channel === channel && previous.settings === row?.settings ? previous : undefined
    const context = { channel, groupId, expires: now + 300000, settings: row?.settings }
    async function save(p: TradeProfile) {
      const settings = JSON.stringify(validateTradeProfile(p))
      await db.upsert('resonance_trade_profile', [{ ...identity, settings }])
      invalidateDrafts()
    }
    function query(p: TradeProfile, mode: 'current' | 'detail' | 'save', q: Query = {}) {
      const prices = market.prices()
      if (!prices || !Object.keys(prices).length) return market.output('')
      if (prices !== snapshot) { cache.clear(); snapshot = prices }
      const effective = { ...p, maxRestock: q.maxRestock ?? p.maxRestock }
      const key = JSON.stringify([effective, q.from])
      let plan = cache.get(key)
      if (!plan) {
        plan = planPersonalRoutes(prices, effective, { from: q.from })
        if (cache.size >= 128) cache.delete(cache.keys().next().value)
        cache.set(key, plan)
      }
      if (!plan.routes.length) return market.output('按现在的报价，没找到去回程都能赚钱的路线。')
      if (mode === 'save') return market.output(formatEstimate(plan.routes[0], effective))
      return market.output(formatPlan(plan, effective, mode === 'detail', short))
    }

    if (command === '跑商重置') {
      if (!row) return target ? 'QQ ' + target + ' 还没有跑商档案。' : setupMessage(editor, short, true, groupOnly)
      if (!args) {
        pending.set(account, { ...context, kind: 'reset' })
        if (target) return '确定要删除 QQ ' + target + ' 的跑商档案吗？5 分钟内在这里回「' + prefix + '跑商重置 确认」才会删除。'
        return '确定要删掉你的官服跑商档案吗？5 分钟内在这里回「跑商重置 确认」才会删除。'
      }
      if (args !== '确认' || task?.kind !== 'reset') return '档案没删。要重置的话，先在这里发「' + prefix + '跑商重置」。'
      await db.remove('resonance_trade_profile', identity)
      invalidateDrafts()
      return target ? '已清除 QQ ' + target + ' 的官服跑商档案。' : '已清除你的官服跑商档案。'
    }
    if (command === '跑商导入') {
      if (args === '确认') {
        if (task?.kind !== 'import' && target) return 'QQ ' + target + ' 在这里没有待确认的档案。先 @ 这位玩家，再粘贴整条导入指令。'
        if (task?.kind !== 'import') return '这里没有待确认的档案。把「跑商导入」开头的整条指令再发一次。'
        await save(task.draft)
        return (target ? '已导入 QQ ' + target + ' 的档案。\n' : '已导入。\n') + query(task.draft, 'save')
      }
      if (!args && target) return '把表单生成的整条指令发成「' + prefix + '跑商导入 R1.…」，核对预览后再确认。'
      if (!args) return groupOnly
        ? '档案码发到群里，群友能读出你的设置。愿意公开再把「跑商导入 R1.…」整条发到本群。'
        : '把「跑商导入 R1.…」开头的整条指令发到群里或私聊发给我。发到群里，群友也能看到你的设置。'
      let draft: TradeProfile
      try { draft = decodeTradeCode(args) } catch (e) { return e.message }
      pending.set(account, { ...context, kind: 'import', draft })
      return (target ? 'QQ ' + target + ' · ' : '') + '档案预览 · 尚未保存\n' + summary(draft) + '\n' + (row ? '确认后会覆盖原档案。' : '') +
        '没问题的话，5 分钟内在这里回「' + prefix + '跑商导入 确认」保存。'
    }

    let p: TradeProfile
    try { p = row ? validateTradeProfile(JSON.parse(row.settings)) : createTradeProfile() }
    catch { return '旧档案和现在的数据对不上。试试重新导入备份，或发「' + prefix + '跑商重置」重新建档。' }
    if (edits.includes(command)) {
      try { p = parseTradeEdit(p, command, args) } catch (e) { return examples(e.message) }
      await save(p)
      const saved = short ? '已保存。' : '已保存 · ' + summary(p)
      return (target ? 'QQ ' + target + ' · ' : '') + saved + '\n' + query(p, 'save')
    }
    if (command === '跑商商品' || command === '跑商乘员') {
      if (short && !groupOnly) return '这个群开了极简模式。私聊我发同一条指令，就能看完整列表。'
      try {
        const notice = target ? 'QQ ' + target + ' 还没建档，下面用的是默认设置。\n' : '你还没建档，下面用的是默认设置。\n'
        return (row ? '' : notice) + examples(formatTradeList(p, command, args))
      } catch (e) { return examples(e.message) }
    }
    if (!row) return target ? 'QQ ' + target + ' 还没有跑商档案。' : setupMessage(editor, short, true, groupOnly)
    if (command === '跑商档案') return (target ? 'QQ ' + target + ' · ' : '') + (short ? summary(p) : profilePage(p, args, prefix))
    if (command === '跑商导出') {
      if (groupOnly && args !== '确认') return '档案码发到群里，群友能读出你的设置。愿意公开再发「跑商导出 确认」。'
      return '跑商导入 ' + encodeTradeCode(p)
    }
    let q: Query
    try { q = parseTradeQuery(args) } catch (e) { return examples(e.message) }
    // 查行情只读当前已保存的档案，不中断正在确认的导入或重置。
    const reply = query(p, command === '我的详细行情' ? 'detail' : 'current', q)
    const id = session.event?.message?.id
    return !short && id ? h('quote', { id }) + reply : reply
  }

  for (const command of commands) {
    ctx.command(`${command} [args:elements]`, { captureQuote: false }).action(async ({ session }, args = []) => {
      if (!session?.platform || !session.userId) return '没认出发消息的账号，暂时没法查看或修改档案。'
      const parsed = tradeTarget(session, args)
      if (!parsed) return '请在指令开头 @ 一位玩家，再写跑商指令。'
      if (parsed.uid && !isTradeOwner(session)) return '只有跑商管理员能指定其他玩家。'
      const uid = parsed.uid ?? session.userId
      const account = accountKey(session.platform, uid)
      try {
        return await enqueue(account, () => handle(session, uid, command, parsed.args))
      } catch (err) {
        ctx.logger('resonance-trade').warn('个人行情操作失败 (%s)', err?.name ?? 'Error')
        if (uid !== session.userId) return '刚才没处理完。过会儿发「@' + uid + ' 跑商档案」，看看设置有没有保存。'
        return '刚才没处理完。过会儿发「跑商档案」，看看设置有没有保存。'
      }
    })
  }
}
