import { products_default, resonanceskills_default } from '../data/data'
import { haggleSkills } from '../data/trade-haggle-skills'
import type { ResonanceSkill } from '../interfaces/role-skill'
import {
  type TradeProfile, needsTradeUnlock, tradeCities, tradeCityMaster, tradeMasters, tradeRoles, tradeGoods,
  isTradeUnlockEnabled, tradeGoodPrestige, tradeRoleTier, tradeRoleTiers, wulinyuan,
} from '../interfaces/trade-profile'
import { toSimplified } from './chinese'
import { personalMixedCommands, tradeHelpFor } from './trade-help'
import { prepareTradeStations } from './trade-lot'

const aliases: Record<string, string> = {
  修: '修格里城', 修城: '修格里城', 修格里: '修格里城', 铁盟: '铁盟哨站', 哨站: '铁盟哨站',
  '7港': '七号自由港', 七港: '七号自由港', '7号自由港': '七号自由港', 自由港: '七号自由港',
  澄明: '澄明数据中心', 数据中心: '澄明数据中心', 战备: '阿妮塔战备工厂', 战备工厂: '阿妮塔战备工厂',
  研究所: '阿妮塔能源研究所', 能源: '阿妮塔能源研究所', 能源研究所: '阿妮塔能源研究所',
  荒原: '荒原站', 曼德: '曼德矿场', 矿场: '曼德矿场', 淘金: '淘金乐园', 发射: '阿妮塔发射中心',
  发射中心: '阿妮塔发射中心', 海角: '海角城', 云岫: '云岫桥基地', 云岫桥: '云岫桥基地',
  汇流: '汇流塔', 远星: '远星大桥', 栖羽: '栖羽站', 岚心: '岚心城', 塔图: '塔图站',
  黑月: '黑月游乐城', 游乐城: '黑月游乐城', 贡露: '贡露城', 维蒂: '维蒂林场',
  林场: '维蒂林场', 铁山: '铁山城', 雪金: '雪金城', 武林: wulinyuan,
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
  for (const role of Object.keys(tradeRoleTiers)) {
    const links = new Set<string>()
    if (role === '波克士') links.add('行车疲劳')
    const skills: ResonanceSkill[] = Object.values(resonanceskills_default[role] ?? {})
    for (const skill of skills) {
      if (skill.buyMore?.all) links.add('所有商品加购')
      if (special && skill.buyMore?.city?.[city]) links.add('特产')
      if (skill.taxCut?.city?.[city]) links.add('减税')
      for (const name of goods) {
        if (skill.buyMore?.product?.[name] || skill.buyMoreFlat?.product?.[name]) links.add(name)
      }
    }
    const level = tradeRoleTier(role, p.roles[role] ?? (p.maxRoles ? 5 : 0))
    if (links.size) rows.push(role + level + ' · ' + [...links].join('、'))
  }
  return rows
}

export function formatTradeList(p: TradeProfile, command: string, args: string): string {
  if (command !== '跑商商品' && command !== '跑商乘员') throw new Error('没认出这条指令。发「跑商配置帮助」看用法。')
  const words = tokens(args)
  if (command === '跑商乘员' && words.length === 1 && words[0] === '议价') {
    const haggleNames = (key: keyof (typeof haggleSkills)[string][number]) => Object.entries(haggleSkills)
      .filter(([, skills]) => skills.some(skill => key in skill))
      .map(([name]) => name + tradeRoleTier(name, p.roles[name] ?? (p.maxRoles ? 5 : 0))).join('、')
    return '议价乘员 · 名字后是当前跑商档位' +
      '\n砍价幅度　' + haggleNames('buyStep') +
      '\n抬价幅度　' + haggleNames('sellStep') +
      '\n砍价成功率　' + haggleNames('buyRate') +
      '\n抬价成功率　' + haggleNames('sellRate') +
      '\n砍价次数　' + haggleNames('buyCount') +
      '\n抬价次数　' + haggleNames('sellCount') +
      '\n首次成功率　' + haggleNames('firstRate') +
      '\n失败后成功率　' + haggleNames('afterFailRate') +
      '\n失败减耗　' + haggleNames('failDiscount')
  }
  if (!words.length) return '想查哪个交易站？\n' + tradeCities.join('、') + '\n查七号自由港就发「' + command + ' 7港」。'
  if (words.length !== 1) throw new Error('一次查一个站，比如「' + command + ' 7港」。')
  const city = station(words[0])
  if (command === '跑商乘员') {
    const roleList = relatedRoles(p, city).join('\n')
    return city + '相关乘员 · 名字后面是已生效的跑商档位\n' + roleList +
      '\n各档技能都列在这里。议价另查「跑商乘员 议价」。'
  }
  const { prestige, lot } = prepareTradeStations(p)(city)
  const goodsList = tradeGoods[city].map((name, i) => {
    const key = city + '/' + name
    const required = tradeGoodPrestige[key]
    const manual = needsTradeUnlock(city, name)
    const missing = []
    if (!isTradeUnlockEnabled(p, key)) missing.push('未解锁')
    if (required > prestige.level) missing.push('需声望' + required + '级')
    const state = missing.length ? missing.join('，') : manual || required ? '已解锁' : '常驻'
    const investment = p.investments[key] ?? 0
    const measured = p.buyLots[key]
    const measuredLabel = measured == null ? '' : '（实测）'
    const amount = missing.length
      ? (measured == null ? '' : ` · 档案实测${measured}件`)
      : ` · ${lot(name)}件${measuredLabel}`
    return `${i + 1}. ${name} · ${state} · 投资${investment}${amount}`
  }).join('\n')
  return city + '商品 · 单批可购买量\n' + goodsList
}

function numberIn(value: string, min: number, max: number, label: string) {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error(`${label}只能填 ${min} 到 ${max} 之间的整数。`)
  return Number(value)
}

function books(token: string) {
  const match = /^(?:(\d+)书|(?:书|书数|进货书)(\d+))$/.exec(token)
  if (match) return numberIn(match[1] ?? match[2], 0, 10, '进货书数量')
}

export interface TradeQuery {
  from?: string
  maxRestock?: number
  mixed?: { name: '交子' | '修武'; mode: '0' | '1' | '2' }
}

export function parseTradeQuery(args: string, command = '我的行情'): TradeQuery {
  const result: TradeQuery = {}
  const mixed = personalMixedCommands.includes(command)
  let mode = mixed ? command.match(/[012]$/)?.[0] : undefined
  for (const token of tokens(args)) {
    const count = books(token)
    if (count !== undefined) {
      if (result.maxRestock !== undefined) throw new Error('用书数写了两次，留一个就行。')
      result.maxRestock = count
    } else if (mixed) {
      if (mode || !/^[012]$/.test(token)) throw new Error('优先级只填一个数字，0 看综合收益，1 优先赚交子，2 优先赚铁盟币。用书数另写，比如 3书。')
      mode = token
    } else {
      if (result.from) throw new Error('一次只能选一个起点，比如「' + command + ' 7港 3书」。')
      result.from = station(token.replace(/^从|出发$/g, ''))
    }
  }
  if (mixed) {
    result.mixed = { name: command.includes('修武') ? '修武' : '交子', mode: mode === '0' || mode === '2' ? mode : '1' }
  }
  return result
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
  const role = tradeRoles.find(role => role.replace(/·/g, '') === name.replace(/·/g, ''))
  if (role && !tradeRoleTiers[role]) throw new Error(role + '的共振目前不影响跑商，无需设置。这条指令没有保存。')
  return role
}

function editSetting(profile: TradeProfile, word: string, rolesOnly: boolean) {
  if (word === '满共振' || word === '零共振') {
    profile.maxRoles = word === '满共振'
    profile.roles = {}
    return
  }
  const match = /^(.+?)(\d+(?:\.\d+)?)(%|级)?$/.exec(word)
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
  if (rolesOnly) throw new Error('几振就在乘员名后面写几，比如「跑商共振 朱利安3」。')
  if (/^(排除|恢复)/.test(word)) return editExcluded(profile, word)
  const count = books(word)
  if (count !== undefined) { profile.maxRestock = count; return }
  if (/^红茶(?:战争)?[开关]$/.test(word)) { profile.redTea = word.endsWith('开'); return }
  if (match) {
    const [, name, raw, unit] = match
    if (unit !== '%') {
      if (['仓', '货仓', '货舱', '容量'].includes(name) && !unit) { profile.maxLot = numberIn(raw, 1, 9999, '货仓'); return }
      if (name === '贸易' || name === '贸易等级') { profile.tradeLevel = numberIn(raw, 1, 80, '贸易等级'); return }
      if (name === '全城') {
        profile.defaultPrestige = numberIn(raw, 0, 20, '声望')
        profile.prestige = {}
        return
      }
      const city = cityName(name.replace(/声望$/, ''))
      const master = tradeCityMaster[city] ?? city
      if (tradeMasters.includes(master)) { profile.prestige[master] = numberIn(raw, 0, 20, '声望'); return }
    }
    if (unit !== '级') {
      const percent = () => {
        if (!/^\d+(?:\.\d)?$/.test(raw) || Number(raw) > 20)
          throw new Error('议价目标填 0 到 20，最多保留一位小数。')
        return Number(raw)
      }
      switch (name) {
        case '砍': case '砍价': profile.bargainPercent = percent(); return
        case '抬': case '抬价': profile.raisePercent = percent(); return
        case '议价': profile.bargainPercent = profile.raisePercent = percent(); return
        case '砍疲劳': case '砍价疲劳': case '抬疲劳': case '抬价疲劳':
          throw new Error('议价疲劳已按乘员共振自动计算。这条没保存，去掉疲劳再发一次，比如「跑商设置 贸易60 砍15 抬20」。')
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
  if (command === '跑商排除') words.forEach(word => editExcluded(draft, word))
  else if (command === '跑商设置' || command === '跑商共振') {
    for (let i = 0; i < words.length; i++) {
      let word = words[i]
      if (/^\d+(?:\.\d+)?(?:%|级)?$/.test(words[i + 1])) word += words[++i]
      editSetting(draft, word, command === '跑商共振')
    }
  } else throw new Error('没认出这条指令。发「跑商配置帮助」看用法。')
  return draft
}
