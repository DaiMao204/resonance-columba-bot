import {
  createTradeProfile, tradeCities, tradeCityMaster, tradeGoods, tradeInvestment, tradeMasters,
  tradeRoles, tradeUnlockGoods, type TradeProfile,
} from '../../src/interfaces/trade-profile'

type Config = Record<string, unknown>
const invalid = () => new Error('没读到科伦巴的跑商设置。请检查同步 ID 或复制的配置是否完整。')

function object(value: unknown = {}): Config {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Config
}

function flag(value: unknown = false): boolean {
  if (typeof value !== 'boolean') throw invalid()
  return value
}

const cityName = (city: string) => city === '7号自由港' ? '七号自由港' : city

// 接受科伦巴本地 playerConfig 和同步接口的 { data: playerConfig }。
// 只从本站字典中取键，身份字段、同步 ID 和不认识的数据都不进入档案或提示。
export function readColumbaConfig(input: unknown): { profile: TradeProfile, notes: string[] } {
  const root = object(input)
  const config = 'data' in root ? object(root.data) : root
  const roles = object(config.roles)
  const markers = ['bargain', 'onegraph', 'productUnlockStatus', 'productsBuyMorePercent', 'allExchangesBuyMorePercent', 'excludedCities']
  if (!markers.some(key => key in config) && !tradeRoles.some(name => 'resonance' in object(roles[name]))) throw invalid()

  const profile = createTradeProfile()
  const notes = new Set<string>()
  function number(value: unknown, min: number, max: number, label: string, precision = 1): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid()
    const limited = Math.max(min, Math.min(max, value))
    const result = Math.round(limited * precision) / precision
    if (limited !== value) notes.add(label + '超出范围，已按 ' + limited + ' 填写。')
    else if (result !== limited) notes.add(label + '已按页面支持的精度取整。')
    return result
  }

  // 缺项按科伦巴载入旧配置时的初始值补齐。
  profile.maxLot = number(config.maxLot, 1, 9999, '货仓容量')
  profile.tradeLevel = number(config.tradeLevel === undefined ? 20 : config.tradeLevel, 1, 80, '贸易等级')
  profile.defaultPrestige = 1
  const prestige = object(config.prestige)
  for (const city of [...tradeMasters, ...tradeCities]) {
    const master = tradeCityMaster[city] ?? city
    const value = prestige[city] === undefined && city === '七号自由港' ? prestige['7号自由港'] : prestige[city]
    if (value !== undefined && profile.prestige[master] === undefined) {
      profile.prestige[master] = number(value, 0, 20, '城市声望')
    }
  }
  for (const name of tradeRoles) {
    if (roles[name] !== undefined) profile.roles[name] = number(object(roles[name]).resonance, 0, 5, '乘员共振')
  }
  if (config.excludedCities !== undefined) {
    const cities = config.excludedCities
    if (!Array.isArray(cities) || cities.some(city => typeof city !== 'string')) throw invalid()
    const excluded = new Set(cities.map(cityName))
    profile.excluded = tradeCities.filter(city => excluded.has(city))
  }
  profile.redTea = flag(object(object(config.events).红茶战争).activated)

  // 科伦巴用商品名共用解锁和投资，未列出的商品均可购买。本页按交易站分别保存。
  profile.allUnlocked = true
  const status = object(config.productUnlockStatus)
  for (const key of tradeUnlockGoods) {
    const name = key.split('/')[1]
    if (status[name] !== undefined && !flag(status[name])) profile.unlocked[key] = false
  }
  if (config.allExchangesBuyMorePercent !== undefined) {
    profile.globalBonus = number(config.allExchangesBuyMorePercent, 0, tradeInvestment.maxGlobalPercent, '全交易所进货量提升（%）')
  }
  const products = object(config.productsBuyMorePercent)
  for (const city of tradeCities) {
    for (const name of tradeGoods[city]) {
      const value = products[name]
      if (value === undefined) continue
      if (typeof value !== 'number') throw invalid()
      const level = number(value / tradeInvestment.percentPerLevel, 0, tradeInvestment.maxLevel, '商品投资等级')
      if (level) profile.investments[city + '/' + name] = level
    }
  }

  const graph = object(config.onegraph)
  if (flag(graph.goAndReturn)) {
    profile.maxRestock = number(graph.maxRestock === undefined ? 5 : graph.maxRestock, 0, 10, '往返用书上限')
  } else {
    notes.add('科伦巴用的是单程设置，往返用书上限先按 6 本填写。')
  }
  // 只带入目标幅度。单次疲劳和尝试次数由本站按账号计算。
  function targets(bargain: Config) {
    const disabled = flag(bargain.disabled)
    const target = (value: unknown = 0) => disabled ? 0 : number(value, 0, 20, '议价目标（%）', 10)
    return [target(bargain.bargainPercent), target(bargain.raisePercent)]
  }
  const [buy, sell] = targets(object(config.bargain))
  profile.bargainPercent = buy
  profile.raisePercent = sell
  const back = object(config.returnBargain)
  if (flag(graph.enableMultiConfig)) {
    const [backBuy, backSell] = targets(back)
    if (buy !== backBuy || sell !== backSell) notes.add('去回程的议价设置不同，往返都按去程的目标计算。')
  }
  return { profile, notes: [...notes] }
}
