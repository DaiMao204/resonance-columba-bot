import { h, type Context, type Session } from 'koishi'
import type { GetPricesProducts } from './interfaces/get-prices'
import { createTradeProfile, tradeInvestment, tradeMasters, tradeRoleTier, tradeRoleTiers, visibleRoleLevels, wulinyuan, wulinyuanUpgrades, type TradeProfile } from './interfaces/trade-profile'
import { formatTradeList, parseTradeEdit, parseTradeQuery, type TradeQuery } from './utils/trade-commands'
import { personalMixedCommands, tradeHelp, tradeHelpFor } from './utils/trade-help'
import { encodeTradeCode, decodeTradeCode, splitTradeLink, tradeProfileLink, validateTradeProfile } from './utils/trade-code'
import { planPersonalMixedPairs, planPersonalRoutes, type PersonalRoute } from './utils/personal-route'
import { rankMixedRoutes, xiuwuCityName, type MixedPair, type MixedRoute } from './utils/mixed-route'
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
  crossPrices?: () => GetPricesProducts | undefined
  output: (message: string) => string
  steam: (session: Session) => boolean
  short: (session: Session) => boolean
}

type MarketMode = 'current' | 'detail' | 'short'
type Pending = {
  channel: string
  groupId?: string
  actor: string
  expires: number
  settings?: string
} & (
  | { kind: 'import'; draft: TradeProfile }
  | { kind: 'reset' }
)

export const DEFAULT_TRADE_PROFILE_URL = 'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html'
const edits = ['跑商设置', '跑商共振', '跑商排除']
const helpCommands = ['跑商配置帮助', '跑商帮助', '跑商档案帮助', '跑商help']
const commands = [
  '我的行情', '我的详细行情', '我的行情明细', ...personalMixedCommands, '跑商档案', ...helpCommands, '跑商导入', '跑商导出', '跑商重置',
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

// 每次只返回一份完整回复。配置指令和未建档引导可分别修改。
function setupMessage(url: string, groupOnly: boolean, target?: string) {
  if (target && url) {
    return '跑商配置 · QQ ' + target + '\n' + url +
      '\n填好表先@用户再粘贴生成的整条指令。\n核对预览后，5 分钟内回「@' + target + ' 跑商导入 确认」。'
  }
  if (url) {
    return '跑商配置\n' + url + '\n填好表之后把生成的整条指令发出来，随后检查预览\n预览没问题后，在5分钟内回「跑商导入 确认」即可'
  }
  if (groupOnly) {
    return '跑商配置\n暂无配置页，请联系管理员'
  }
  return '跑商配置\n暂无配置页'
}

function missingProfileMessage(url: string, groupOnly: boolean) {
  if (groupOnly) {
    if (url) {
      return '你还没有官服跑商档案。\n使用链接填表：' + url +
        '\n查路线请使用「我的行情」\n更多请输入「跑商配置帮助」'
    }
    return '你还没有官服跑商档案\n暂无配置页\n请使用「跑商配置帮助」'
  }
  if (url) {
    return '你还没有官服跑商档案。\n使用链接填表：' + url +
      '\n查路线请使用「我的行情」\n更多请输入「跑商配置帮助」'
  }
  return '你还没有官服跑商档案\n暂无配置页\n请使用「跑商配置帮助」'
}

export function isPersonalTradeMessage(text: string) {
  const first = text.trim().split(/\s+/, 1)[0]
  return commands.includes(first.toLowerCase()) || accessCommands.includes(first)
}

function summary(p: TradeProfile) {
  const cities = Object.entries(p.prestige).map(([k, v]) => k + v).join('、')
  const roles = Object.keys(visibleRoleLevels(p.roles)).length
  const goods = Object.keys(p.unlocked).length
  const cityOverrides = cities ? '，单独设置 ' + cities : ''
  const roleDefault = p.maxRoles ? '默认满共振' : '默认零共振'
  const roleOverrides = roles ? '，单独设置' + roles + '人' : ''
  const goodsDefault = p.allUnlocked ? '商品默认全开' : '默认只买常驻商品'
  const goodsOverrides = goods ? '，单独设置' + goods + '项' : ''
  const bonusLimit = p.globalBonus > tradeInvestment.maxGlobalPercent ? '（按上限56%计算）' : ''
  return '官服 · ' + p.maxLot + '仓 · 往返最多' + p.maxRestock + '书' +
    '\n贸易' + p.tradeLevel + '级 · 砍价目标' + p.bargainPercent + '% · 抬价目标' + p.raisePercent + '%' +
    '\n默认声望' + p.defaultPrestige + cityOverrides +
    '\n' + roleDefault + roleOverrides + ' · ' + goodsDefault + goodsOverrides +
    '\n全交易所进货量提升' + p.globalBonus + '%' + bonusLimit + ' · 单品投资' + Object.keys(p.investments).length +
    '项 · 实测' + Object.keys(p.buyLots).length + '项 · 排除' + p.excluded.length + '站'
}

function profilePage(p: TradeProfile, arg: string, prefix: string) {
  const lines: string[] = []
  for (const [key, info] of Object.entries(wulinyuanUpgrades)) {
    if (p.wulinyuan?.[key]) lines.push('武林源 ' + info.label + ' ' + p.wulinyuan[key])
  }
  for (const [label, entries] of Object.entries({ 跑商共振: visibleRoleLevels(p.roles), 解锁: p.unlocked, 投资等级: p.investments, 每批货量: p.buyLots })) {
    for (const [name, value] of Object.entries(entries)) {
      const detailValue = typeof value === 'boolean' ? (value ? '已开' : '未开') : value
      lines.push(label + ' ' + name + ' ' + detailValue)
    }
  }
  const teaState = p.redTea ? '开' : '关'
  const details = lines.length ? '\n' + lines.join('\n') : ''
  const body = summary(p) + '\n红茶战争' + teaState + '\n排除 ' + (p.excluded.join('、') || '无') + details
  const pages = ['']
  for (const line of body.split('\n')) {
    if (pages.at(-1).length && pages.at(-1).length + line.length > 450) pages.push('')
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
  const money = best.mixed
    ? '交子约' + best.mixed.jiaozi.toFixed(1) + '、铁盟币约' + Math.round(best.mixed.tiemeng)
    : (best.profit / 10000).toFixed(2) + '万'
  return '个人预估 · ' + profile.maxLot + '仓　' + routeLine(best) +
    '\n利润 ' + money + ' · 疲劳 ' + Math.round(best.fatigue * 10) / 10 + ' · 综合指数 ' + best.score
}

function marketDetails(p: TradeProfile, routes: string[], mixedTitle?: string) {
  const prestige = new Set(tradeMasters.map(city => p.prestige[city] ?? p.defaultPrestige))
  const levels = Object.entries(tradeRoleTiers).map(([name, tiers]) => {
    const level = tradeRoleTier(name, p.roles[name] ?? (p.maxRoles ? 5 : 0))
    return { level, full: level === tiers.at(-1) }
  })
  const cityLabel = prestige.size > 1 ? '自定义声望' : prestige.has(20) ? '满声望' : '声望' + [...prestige][0]
  const roleLabel = levels.every(r => r.full) ? '满共振' : levels.every(r => !r.level) ? '零共振' : '自定义共振'
  const haggle = !p.bargainPercent && !p.raisePercent ? '不抬砍'
    : '贸易' + p.tradeLevel + '级 目标砍' + p.bargainPercent + '%抬' + p.raisePercent + '%'
  const routeList = routes.length ? '\n' + routes.join('\n') : ''
  if (mixedTitle) return mixedTitle + ' ' + haggle + ' ' + cityLabel + ' ' + roleLabel + ' ' + p.maxLot + '货仓' + routeList
  return '综合利润往返跑商行情 ' + haggle + ' ' + cityLabel + ' ' + roleLabel + ' ' + p.maxLot + '货仓' + routeList
}

// 只缩写推荐次数。达到议价目标仍会提前停，失败也计入次数。
const fullHaggleAttempts = 8
function legHaggle({ buyAttempts, sellAttempts }: PersonalRoute['go']) {
  if (!buyAttempts && !sellAttempts) return '不抬砍'
  const buyFull = buyAttempts === fullHaggleAttempts, sellFull = sellAttempts === fullHaggleAttempts
  if (buyFull && sellFull) return '满抬砍'
  if (!sellAttempts) return buyFull ? '砍满' : '砍' + buyAttempts
  if (!buyAttempts) return sellFull ? '抬满' : '抬' + sellAttempts
  if (buyFull) return '砍满抬' + sellAttempts
  if (sellFull) return '砍' + buyAttempts + '抬满'
  return '砍' + buyAttempts + '抬' + sellAttempts
}

export function marketHaggle(route: PersonalRoute) {
  const go = legHaggle(route.go), back = legHaggle(route.back)
  if (go === back) {
    const { buyAttempts, sellAttempts } = route.go
    if (buyAttempts === sellAttempts && (buyAttempts === 0 || buyAttempts === fullHaggleAttempts)) return go
    return '每程' + go
  }
  return '去程' + go + ' 回程' + back
}

// 直接读入选路线的装货结果，保留购买顺序及货仓截断后的件数。
function formatCargoPlan(route: PersonalRoute | undefined, profile: TradeProfile) {
  if (!route) return '往返用' + profile.maxRestock + '本书时，没有合适的路线。'
  const legText = (leg: PersonalRoute['go']) => {
    const items = leg.combinations.filter(item => item.buyLot > 0).map(item => `${item.name} ×${item.buyLot}`).join('\n')
    const haggle = legHaggle(leg)
    return `${leg.restock}书 ${haggle}\n${items}\n装载 ${leg.usedLot}/${profile.maxLot}`
  }
  const go = legText(route.go), back = legText(route.back)
  return `${route.from} 往返 ${route.to}\n\n去程 ${go}\n\n回程 ${back}`
}

export function shortDetailDenial() {
  return '为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126'
}

export function formatMixedLine(r: MixedRoute) {
  const restock = r.go.restock + r.back.restock
  return restock + '书路线 总和综合参考利润 ' + r.score + ' 交子综合参考利润 ' + r.mixed.jiaoziScore +
    ' 铁盟币综合参考利润 ' + r.mixed.tiemengScore + ' ' + r.go.restock + '+' + r.back.restock + ' ' +
    marketHaggle(r) + ' ' + r.from + ' 往返 ' + r.to
}

function formatMixedPlan(
  pairs: MixedPair[], p: TradeProfile, mixed: TradeQuery['mixed'], mode: MarketMode | 'cargo', prefix: string, maxRestock?: number,
) {
  const { name, mode: digit } = mixed
  const key = digit === '0' ? 'byRestock' : digit === '2' ? 'tiemeng' : 'jiaozi'
  const { best, byRestock } = rankMixedRoutes(pairs, key, name === '修武' ? xiuwuCityName : undefined)
  if (!best) return name + '行情暂无可用路线'
  if (mode === 'cargo') return formatCargoPlan(maxRestock === undefined ? best : byRestock[maxRestock], p)
  const priority = digit === '0' ? '总和优先' : digit === '2' ? '铁盟币优先' : '交子优先'
  if (mode === 'detail') {
    const mixedTitle = '自身' + name + '往返跑商行情——' + priority
    return marketDetails(p, byRestock.filter(Boolean).map(formatMixedLine), mixedTitle)
  }
  const topLine = formatMixedLine(best)
  if (mode === 'short') return '自身' + name + '往返跑商行情第一名——' + priority + '\n\n' + topLine
  const detailCommand = prefix + '我的详细' + name + digit + (maxRestock === undefined ? '' : ' ' + maxRestock + '书')
  return '自身' + name + '往返跑商行情第一名——' + priority + '\n\n' + topLine + '\n\n具体排行请使用指令 ' + detailCommand + ' 查看'
}

export function formatPlan(
  plan: ReturnType<typeof planPersonalRoutes>, p: TradeProfile,
  mode: MarketMode, audience: 'personal' | 'public' | 'noCape' = 'personal',
) {
  const best = plan.routes[0]
  if (!best) return ''
  const prefix = audience === 'personal' ? '自身' : audience === 'noCape' ? '无海角城版本' : ''
  const line = (route: PersonalRoute) => formatRoundTripLine({
    fromCity: route.from, toCity: route.to, fromCityRestock: route.go.restock, toCityRestock: route.back.restock,
    generalProfitIndex: route.score, Bargain: marketHaggle(route),
  }, mode === 'short') + (route.mixed && mode !== 'short'
    ? '（交子折算 ' + route.mixed.jiaoziScore + '，铁盟币 ' + route.mixed.tiemengScore + '）' : '')
  if (mode === 'short') return prefix + line(best)
  if (mode === 'current') {
    const detailCommand = audience === 'personal' ? '我的详细行情' : '详细行情'
    return prefix + '综合利润往返跑商行情第一名\n\n' + line(best) + '\n\n具体排行请使用指令 ' + detailCommand + ' 查看'
  }
  // 首选不用书时也列出 0 书这一档。
  const start = best.go.restock + best.back.restock === 0 ? 0 : 1
  return prefix + marketDetails(p, plan.bestByRestock.slice(start).map(line))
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
  // 同一账号跨群改档、本群授权与玩家操作都按到达顺序执行。一次登记两个队列，避免互相等待。
  async function enqueue(account: string, group: string | undefined, run: () => Promise<string>) {
    const keys = group ? [account, 'group:' + group] : [account]
    const action = Promise.allSettled(keys.map(key => queues.get(key))).then(run)
    for (const key of keys) queues.set(key, action)
    try { return await action } finally {
      for (const key of keys) if (queues.get(key) === action) queues.delete(key)
    }
  }
  registerTradeAccess(ctx, () => database, (group, run) => enqueue('access', group, run), (group, lostAccess) => {
    for (const [key, task] of pending) {
      if (task.groupId === group && task.actor !== TRADE_OWNER_QQ && lostAccess(task.actor)) pending.delete(key)
    }
  })
  // 一份成功的报价快照只对应一个缓存。只缓存结果，不缓存发信人或会话。
  let snapshot: GetPricesProducts
  let crossSnapshot: GetPricesProducts | undefined
  const cache = new Map<string, ReturnType<typeof planPersonalRoutes>>()
  // 同一档案切换优先级、修武和详细榜时，共用所有跨币城市对的三套候选方案。
  const mixedCache = new Map<string, MixedPair[]>()

  async function handle(session: Session, uid: string, command: string, args: string): Promise<string> {
    const db = database
    const denial = await tradeDenial(session, db)
    if (denial) return denial
    const short = market.short(session)
    const detail = command.startsWith('我的详细')
    const cargo = command.includes('明细')
    if (short && (detail || cargo)) return shortDetailDenial()
    const target = uid !== session.userId ? uid : undefined
    const prefix = target ? '@' + target + ' ' : ''
    // 共享的帮助、列表和报错里，示例指令独占一行或写在「」中。只改示例，保留原始档案码和行情。
    function examples(text: string) {
      if (!target) return text
      return text.replace(/(^|「)([^\s「」]+)(?=[\s」]|$)/gm, (match, start, name) =>
        profileCommands.includes(name) ? start + prefix + name : match)
    }
    const steam = market.steam(session)
    function tradeGuide(reply: string) {
      return steam ? reply + '\nSteam 群仅供查看，请在官服群操作。' : reply
    }
    if (steam && command !== '跑商配置' && !helpCommands.includes(command)) {
      return '个性化路线目前仅支持官服。查 Steam 行情发「当前行情」。'
    }
    const groupOnly = !isTradeOwner(session)
    if (command === '跑商配置' && !target && (!editor || !db)) return tradeGuide(setupMessage(editor, groupOnly))
    if (helpCommands.includes(command)) return tradeGuide(tradeHelp(args, short, editor, groupOnly))
    if (edits.includes(command) && !args) return examples(tradeHelpFor(command, short, groupOnly))
    if (!db) return '数据库异常，请联系管理员'
    const identity = { platform: session.platform, uid, server: 'cn' }
    const [row] = await db.get('resonance_trade_profile', identity)
    if (command === '跑商配置') {
      // 只载入目标账号已确认的档案。链接本身不包含目标或操作者的 QQ 号。
      if (!editor) return '目前没有配置页'
      try {
        const link = row ? tradeProfileLink(editor, JSON.parse(row.settings)) : editor
        return tradeGuide(setupMessage(link, groupOnly, target))
      } catch {
        return '没能读出已保存的跑商档案。请检查档案版本，或发「跑商配置帮助 导入」查看导入方法。'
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
    const context = { channel, groupId, actor: session.userId, expires: now + 300000, settings: row?.settings }
    async function save(p: TradeProfile) {
      const settings = JSON.stringify(validateTradeProfile(p))
      await db.upsert('resonance_trade_profile', [{ ...identity, settings }])
      invalidateDrafts()
    }
    function query(p: TradeProfile, mode: 'current' | 'detail' | 'cargo' | 'save', q: TradeQuery = {}) {
      const prices = market.prices()
      if (!prices || !Object.keys(prices).length) return market.output('')
      const crossPrices = market.crossPrices?.()
      if (prices !== snapshot || crossPrices !== crossSnapshot) {
        cache.clear()
        mixedCache.clear()
        snapshot = prices
        crossSnapshot = crossPrices
      }
      if (q.from === wulinyuan || q.mixed) {
        if (p.excluded.includes(wulinyuan)) return examples('已排除武林源。发「跑商排除 恢复武林源」后再查。')
        if (q.mixed?.name === '修武' && p.excluded.includes(xiuwuCityName)) return examples('已排除修格里城。发「跑商排除 恢复修格里城」后再查。')
        if (!crossPrices) return market.output('武林源暂无可用报价。')
      }
      const effective = { ...p, maxRestock: q.maxRestock ?? p.maxRestock }
      const key = JSON.stringify([effective, q.from])
      if (q.mixed && mode !== 'save') {
        let pairs = mixedCache.get(key)
        if (!pairs) {
          pairs = planPersonalMixedPairs(prices, effective, crossPrices)
          if (mixedCache.size >= 16) mixedCache.delete(mixedCache.keys().next().value)
          mixedCache.set(key, pairs)
        }
        return market.output(formatMixedPlan(pairs, effective, q.mixed, short ? 'short' : mode, prefix, q.maxRestock))
      }
      let plan = cache.get(key)
      if (!plan) {
        plan = planPersonalRoutes(prices, effective, { from: q.from, crossPrices })
        if (cache.size >= 128) cache.delete(cache.keys().next().value)
        cache.set(key, plan)
      }
      if (!plan.routes.length) return market.output('按现在的报价，无双城盈利路线')
      if (mode === 'save') return market.output(formatEstimate(plan.routes[0], effective))
      // 指定书数时查详细行情的对应档，不能拿上限以内的另一档代替。
      if (mode === 'cargo') return market.output(formatCargoPlan(
        q.maxRestock === undefined ? plan.routes[0] : plan.bestByRestock[q.maxRestock], effective,
      ))
      return market.output(formatPlan(plan, effective, short ? 'short' : mode))
    }

    // 保存已成功，试算异常不能让用户误以为需要重新提交。
    function savedEstimate(p: TradeProfile) {
      try { return query(p, 'save') }
      catch (err) {
        ctx.logger('resonance-trade').warn('跑商试算失败 (%s)', err?.name ?? 'Error')
        return '试算失败，请稍后查行情。'
      }
    }

    if (command === '跑商重置') {
      if (!row) return target ? 'QQ ' + target + ' 还没有跑商档案。' : missingProfileMessage(editor, groupOnly)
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
        if (task?.kind !== 'import' && target) return 'QQ ' + target + ' 在这里没有待确认的档案'
        if (task?.kind !== 'import') return '这里没有待确认的档案，请重发导入指令。'
        await save(task.draft)
        const estimate = savedEstimate(task.draft)
        return target ? '已导入 QQ ' + target + ' 的档案。\n' + estimate : '已导入。\n' + estimate
      }
      if (!args && target) return '请发送整条指令：「' + prefix + '跑商导入 R1.…」，核对预览后再确认。'
      if (!args) return groupOnly
        ? '请发送配置导出的整条指令：「跑商导入 R1.…」'
        : '请发送配置导出的整条指令：「跑商导入 R1.…」'
      let draft: TradeProfile
      try { draft = decodeTradeCode(args) } catch (e) { return e.message }
      pending.set(account, { ...context, kind: 'import', draft })
      return (target ? 'QQ ' + target + ' · ' : '') + '档案预览 · 尚未保存\n' + summary(draft) + '\n' + (row ? '确认后会覆盖原档案。' : '') +
        '没问题的话，5 分钟内在这里回「' + prefix + '跑商导入 确认」保存。'
    }

    let p: TradeProfile
    try { p = row ? validateTradeProfile(JSON.parse(row.settings)) : createTradeProfile() }
    catch { return '档案数据不对应，请重新导入备份，或发「' + prefix + '跑商重置」删除旧档。' }
    if (edits.includes(command)) {
      try { p = parseTradeEdit(p, command, args) } catch (e) { return examples(e.message) }
      await save(p)
      const estimate = savedEstimate(p)
      const saved = short ? '已保存。\n' + estimate : '已保存 · ' + summary(p) + '\n' + estimate
      return (target ? 'QQ ' + target + ' · ' : '') + saved
    }
    if (command === '跑商商品' || command === '跑商乘员') {
      if (short && !groupOnly) return '这个群开了极简模式。私聊我发同一条指令，就能看完整列表。'
      try {
        const notice = target ? 'QQ ' + target + ' 还没建档，下面用的是默认设置。\n' : '你还没建档，下面用的是默认设置。\n'
        return (row ? '' : notice) + examples(formatTradeList(p, command, args))
      } catch (e) { return examples(e.message) }
    }
    if (!row) return target ? 'QQ ' + target + ' 还没有跑商档案。' : missingProfileMessage(editor, groupOnly)
    if (command === '跑商档案') return (target ? 'QQ ' + target + ' · ' : '') + (short ? summary(p) : profilePage(p, args, prefix))
    if (command === '跑商导出') {
      if (args && args !== '确认') return '跑商导出无需参数。'
      return '跑商导入 ' + encodeTradeCode(p)
    }
    let q: TradeQuery
    try { q = parseTradeQuery(args, command) } catch (e) { return examples(e.message) }
    // 查行情只读当前已保存的档案，不中断正在确认的导入或重置。
    const reply = query(p, cargo ? 'cargo' : detail ? 'detail' : 'current', q)
    const id = session.event?.message?.id
    return !short && id ? h('quote', { id }) + reply : reply
  }

  for (const command of commands) {
    ctx.command(`${command} [args:elements]`, { captureQuote: false }).action(async ({ session }, args = []) => {
      if (!session?.platform || !session.userId) return '未能识别账号，请联系管理员'
      const parsed = tradeTarget(session, args)
      if (!parsed) return '参数有误。管理员代操作请在指令开头@一位玩家。'
      if (parsed.uid && !isTradeOwner(session)) return '只有管理员能指定其他玩家。'
      const uid = parsed.uid ?? session.userId
      const account = accountKey(session.platform, uid)
      try {
        return await enqueue(account, tradeGroup(session), () => handle(session, uid, command, parsed.args))
      } catch (err) {
        ctx.logger('resonance-trade').warn('个人行情操作失败 (%s)', err?.name ?? 'Error')
        if (uid !== session.userId) return '代操作异常，请核对玩家档案。'
        return '处理异常，请核对档案。'
      }
    })
  }
}
