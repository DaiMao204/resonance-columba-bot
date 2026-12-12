import { products_default, resonanceskills_default } from '../data/data'
import { BotConfig } from '../interfaces/player-config'
import type { ResonanceSkill } from '../interfaces/role-skill'
import { TradeProfile, tradeCities, tradeCityMaster, tradeMasters, tradeRoles, tradeGoods } from '../interfaces/trade-profile'
import { toSimplified } from './chinese'
import { tradeHelpFor } from './trade-help'

const aliases: Record<string, string> = {
  修: '修格里城', 修城: '修格里城', 修格里: '修格里城', 铁盟: '铁盟哨站', 哨站: '铁盟哨站',
  '7港': '七号自由港', 七港: '七号自由港', '7号自由港': '七号自由港', 自由港: '七号自由港',
  澄明: '澄明数据中心', 数据中心: '澄明数据中心', 战备: '阿妮塔战备工厂', 战备工厂: '阿妮塔战备工厂',
  研究所: '阿妮塔能源研究所', 能源: '阿妮塔能源研究所', 能源研究所: '阿妮塔能源研究所',
  荒原: '荒原站', 曼德: '曼德矿场', 矿场: '曼德矿场', 淘金: '淘金乐园', 发射: '阿妮塔发射中心',
  发射中心: '阿妮塔发射中心', 海角: '海角城', 云岫: '云岫桥基地', 云岫桥: '云岫桥基地',
  汇流: '汇流塔', 远星: '远星大桥', 栖羽: '栖羽站', 岚心: '岚心城', 塔图: '塔图站',
  黑月: '黑月游乐城', 游乐城: '黑月游乐城', 贡露: '贡露城', 维蒂: '维蒂林场',
  林场: '维蒂林场', 铁山: '铁山城', 雪金: '雪金城',
}

function tokens(args: string) {
  if (args.length > 2000) throw new Error('这条消息太长了，分几次发吧。')
  return toSimplified(args.normalize('NFKC')).split(/[\s,、;:/=]+/).filter(Boolean)
}

function cityName(name: string) {
  return Object.hasOwn(aliases, name) ? aliases[name] : name
}

function station(name: string) {
  const city = cityName(name)
  if (!tradeCities.includes(city)) throw new Error('没找到这个交易站。试试「修格里城」这样的全名，也可以用「7港」这样的简称。')
  return city
}

// 按所有技能档位列出潜在关联，方便玩家补录目前还没填的乘员。
function relatedRoles(p: TradeProfile, city: string) {
  const goods = tradeGoods[city]
  const special = products_default.some(item => item.type === 'Special' && goods.includes(item.name))
  const rows: string[] = []
  for (const role of tradeRoles) {
    const links = new Set<string>()
    if (role === '波克士') links.add('行车疲劳')
    const skills: ResonanceSkill[] = Object.values(resonanceskills_default[role] ?? {})
    for (const skill of skills) {
      if (skill.buyMore?.all) links.add('全局加购')
      if (special && skill.buyMore?.city?.[city]) links.add('特产')
      if (skill.taxCut?.city?.[city]) links.add('减税')
      for (const name of goods) {
        if (skill.buyMore?.product?.[name] || skill.buyMoreFlat?.product?.[name]) links.add(name)
      }
    }
    if (links.size) rows.push(role + (p.roles[role] ?? (p.maxRoles ? 5 : 0)) + ' · ' + [...links].join('、'))
  }
  return rows
}

export function formatTradeList(p: TradeProfile, command: string, args: string): string {
  if (command !== '跑商商品' && command !== '跑商乘员') throw new Error('没认出这条指令。发「跑商帮助」看用法。')
  const words = tokens(args)
  if (!words.length) return '想查哪个交易站？\n' + tradeCities.join('、') + '\n查七号自由港就发「' + command + ' 7港」。'
  if (words.length !== 1) throw new Error('一次查一个站，比如「' + command + ' 7港」。')
  const city = station(words[0])
  if (command === '跑商乘员') {
    return [city + '相关乘员 · 名字后面是共振等级', ...relatedRoles(p, city),
      '还没生效的技能也列在这里。发「跑商共振」看填法，等级填 0～5。'].join('\n')
  }
  const rows = tradeGoods[city].map((name, i) => {
    const key = city + '/' + name
    const unlocked = p.unlocked[key] ?? (p.allUnlocked || BotConfig.productUnlockStatus[name] !== false)
    const assumed = p.unlocked[key] == null && !p.allUnlocked
    const state = (assumed ? '估' : '') + (unlocked ? '开' : '锁')
    return `${i + 1}. ${name} · ${state} · 投资${p.investments[key] ?? '—'} · 实测${p.buyLots[key] ?? '—'}`
  })
  return [city + '商品 · 带「估」的沿用公共设置，— 表示没填', ...rows,
    '按上面的编号改，比如「跑商解锁 ' + city + ' 1 2 -3」。'].join('\n')
}

function numberIn(value: string, min: number, max: number, label: string) {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error(`${label}只能填 ${min} 到 ${max} 之间的整数。`)
  return Number(value)
}

function books(token: string) {
  const match = /^(?:(\d+)书|(?:书|书数|进货书)(\d+))$/.exec(token)
  if (match) return numberIn(match[1] ?? match[2], 0, 10, '进货书上限')
}

export function parseTradeQuery(args: string): { from?: string; maxRestock?: number } {
  const result: { from?: string; maxRestock?: number } = {}
  for (const token of tokens(args)) {
    const count = books(token)
    if (count !== undefined) {
      if (result.maxRestock !== undefined) throw new Error('用书上限写了两次，留一个就行。')
      result.maxRestock = count
    } else {
      if (result.from) throw new Error('一次只能选一个起点，比如「我的行情 7港 3书」。')
      result.from = station(token.replace(/^从|出发$/g, ''))
    }
  }
  return result
}

function editGoods(profile: TradeProfile, command: string, words: string[]) {
  const unlock = command === '跑商解锁'
  const investment = command === '跑商投资'
  const field = unlock ? profile.unlocked : investment ? profile.investments : profile.buyLots
  let city = ''
  let needsGoods = false
  const missingGoods = () => new Error(city + '后面还要填' + (unlock ? '商品名或编号。' : investment ? '商品名和投资等级。' : '商品名和实测货量。'))
  for (let i = 0; i < words.length; i++) {
    let word = words[i]
    const nextCity = cityName(word)
    if (tradeCities.includes(nextCity)) {
      if (needsGoods) throw missingGoods()
      city = nextCity
      needsGoods = true
      continue
    }
    if (unlock && (word === '全商品解锁' || word === '默认商品')) {
      profile.allUnlocked = word === '全商品解锁'
      for (const key of Object.keys(profile.unlocked)) delete profile.unlocked[key]
      continue
    }
    if (!city) {
      const example = unlock ? '7港 1 2 -3' : investment ? '修格里 红茶5' : '修格里 红茶120'
      throw new Error(`先写交易站，再写商品，比如「${command} ${example}」。`)
    }
    if (words[i + 1] === '默认' || (!unlock && /^\d+$/.test(words[i + 1]))) word += words[++i]
    const reset = word.endsWith('默认')
    const match = /^(.*?)(\d+)$/.exec(word)
    const inputName = reset ? word.slice(0, -2) : unlock ? word.replace(/^(?:未解锁|锁定|解锁|[+-])/, '') : match?.[1]
    // 简繁表会将“混凝土”的“混”转为“溷”。两边统一转换，落库始终用原名。
    const list = tradeGoods[city]
    const goods = unlock && /^\d+$/.test(inputName)
      ? list[numberIn(inputName, 1, list.length, city + '商品编号') - 1]
      : list.find(name => name === inputName || toSimplified(name) === inputName)
    if (!goods)
      throw new Error(`检查一下商品名${unlock ? '' : '和数值'}。发「跑商商品 ${city}」看本站卖哪些货。`)
    const key = city + '/' + goods
    if (reset) delete field[key]
    else if (unlock) profile.unlocked[key] = !/^(?:未解锁|锁定|-)/.test(word)
    else if (investment) profile.investments[key] = numberIn(match[2], 0, 20, '投资等级')
    else profile.buyLots[key] = numberIn(match[2], 1, 9999, '实测货量')
    needsGoods = false
  }
  if (needsGoods) throw missingGoods()
}

function editExcluded(profile: TradeProfile, word: string) {
  if (word === '清空') {
    profile.excluded = []
    return
  }
  const city = station(word.replace(/^(?:排除|恢复|[+-])/, ''))
  if (/^(?:恢复|-)/.test(word)) profile.excluded = profile.excluded.filter(value => value !== city)
  else if (!profile.excluded.includes(city)) profile.excluded.push(city)
}

function roleName(name: string) {
  return tradeRoles.find(role => role.replace(/·/g, '') === name.replace(/·/g, ''))
}

function editSetting(profile: TradeProfile, word: string, rolesOnly: boolean) {
  if (word === '满共振' || word === '零共振') {
    profile.maxRoles = word === '满共振'
    profile.roles = {}
    return
  }
  const match = /^(.+?)(\d+)(%|级)?$/.exec(word)
  if (match && match[3] !== '%') {
    const role = roleName(match[1])
    if (role) {
      profile.roles[role] = numberIn(match[2], 0, 5, '共振')
      return
    }
  }
  const absent = word.startsWith('无') && roleName(word.slice(1))
  if (absent) {
    profile.roles[absent] = 0
    return
  }
  if (rolesOnly) throw new Error('把共振等级写在乘员名后面，比如「跑商共振 朱利安3」。')
  if (/^(排除|恢复)/.test(word)) return editExcluded(profile, word)
  const count = books(word)
  if (count !== undefined) { profile.maxRestock = count; return }
  if (word === '全商品解锁' || word === '默认商品') return editGoods(profile, '跑商解锁', [word])
  if (/^红茶(?:战争)?[开关]$/.test(word)) { profile.redTea = word.endsWith('开'); return }
  if (match) {
    const [, name, raw, unit] = match
    if (unit !== '%') {
      if (['仓', '货仓', '货舱', '容量'].includes(name) && !unit) { profile.maxLot = numberIn(raw, 1, 9999, '货仓'); return }
      if (name === '全城') {
        profile.defaultPrestige = numberIn(raw, 1, 20, '声望')
        profile.prestige = {}
        return
      }
      const city = cityName(name.replace(/声望$/, ''))
      const master = tradeCityMaster[city] ?? city
      if (tradeMasters.includes(master)) { profile.prestige[master] = numberIn(raw, 1, 20, '声望'); return }
    }
    if (unit !== '级') {
      const value = () => numberIn(raw, 0, 100, name)
      switch (name) {
        case '加购': case '全局加购': profile.globalBonus = numberIn(raw, 0, 60, '全局加购'); return
        case '砍': case '砍价': profile.bargainPercent = value(); return
        case '抬': case '抬价': profile.raisePercent = value(); return
        case '议价': profile.bargainPercent = profile.raisePercent = value(); return
        case '砍疲劳': case '砍价疲劳': if (!unit) { profile.bargainFatigue = value(); return } break
        case '抬疲劳': case '抬价疲劳': if (!unit) { profile.raiseFatigue = value(); return } break
      }
    }
  }
  throw new Error('没认出这条设置，整条都没保存。检查一下名称和数字，比如「跑商设置 仓600 全城10 7港20 3书」。')
}

export function parseTradeEdit(profile: TradeProfile, command: string, args: string): TradeProfile {
  const words = tokens(args)
  if (!words.length) throw new Error(tradeHelpFor(command))
  // Each edit is applied to a draft. A rejected token never changes the saved profile.
  const draft = {
    ...profile, prestige: { ...profile.prestige }, roles: { ...profile.roles }, excluded: [...profile.excluded],
    unlocked: { ...profile.unlocked }, investments: { ...profile.investments }, buyLots: { ...profile.buyLots },
  }
  if (['跑商解锁', '跑商投资', '跑商货量'].includes(command)) editGoods(draft, command, words)
  else if (command === '跑商排除') words.forEach(word => editExcluded(draft, word))
  else if (command === '跑商设置' || command === '跑商共振') {
    for (let i = 0; i < words.length; i++) {
      let word = words[i]
      if (/^\d+(?:%|级)?$/.test(words[i + 1])) word += words[++i]
      editSetting(draft, word, command === '跑商共振')
    }
  } else throw new Error('没认出这条指令。发「跑商帮助」看用法。')
  return draft
}
