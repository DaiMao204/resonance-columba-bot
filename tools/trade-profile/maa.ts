import { createTradeProfile, needsTradeUnlock, tradeCityMaster, tradeCities, tradeMasters, tradeRoles, tradeGoods, wulinyuan } from '../../src/interfaces/trade-profile'

type Bag = Record<string, unknown>
const bag = (value: unknown): Bag =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Bag : {}
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const normalize = (city: string) => city === '7号自由港' ? '七号自由港' : city
const byCity = (source: unknown): Bag =>
  Object.fromEntries(Object.entries(bag(source)).map(([city, value]) => [normalize(city), value]))

// Only return validated catalog keys and numbers. In particular no UID, identity
// probe, raw OCR text, error logs or file metadata enters the editor or the code.
export function readMaaAccount(text: string) {
  let account: Bag
  try {
    account = bag(JSON.parse(text.replace(/^\uFEFF/, '')))
  } catch {
    throw new Error('这个文件读不出来。检查一下选的是不是 MaaResonance 的账号 JSON。')
  }
  if (account.version !== 1 || !account.trade || account.source === 'manual_trade_default_fallback') {
    throw new Error('请从 MaaResonance 的 config/accounts 里选账号 JSON，目前只支持版本 1。')
  }
  const trade = bag(account.trade)
  const profile = createTradeProfile()
  profile.maxRoles = false
  profile.allUnlocked = false
  const suggestions: Record<string, number> = {}
  const hasCapacity = integer(trade.cargo_capacity, 1, 9999)
  if (hasCapacity) profile.maxLot = trade.cargo_capacity as number

  const prestige = byCity(trade.prestige_by_city)
  // The master always wins. Use a station entry only if its master was absent.
  for (const city of [...tradeMasters, ...tradeCities]) {
    const master = tradeCityMaster[city] ?? city
    const level = prestige[city]
    if (tradeMasters.includes(master) && profile.prestige[master] == null && integer(level, 0, 20)) {
      profile.prestige[master] = level
    }
  }
  const roles = bag(trade.role_resonance)
  for (const role of tradeRoles) {
    const level = roles[role]
    if (integer(level, 0, 5)) profile.roles[role] = level
  }
  // 武林源休市时扫描到的「不可用」只代表当时的状态，不能当成玩家永久排除。
  const unavailable = Array.isArray(trade.unavailable_cities) ? trade.unavailable_cities : []
  const blocked = new Set(unavailable.filter(value => typeof value === 'string').map(normalize))
  const manual = bag(account.planner).exclude_cities
  profile.excluded = tradeCities.filter(city => city === wulinyuan
    ? Array.isArray(manual) && manual.includes(city) : blocked.has(city))

  const statuses = byCity(trade.product_status_by_city)
  const unlocks = byCity(trade.product_unlock_status_by_city)
  const taxes = byCity(trade.city_tax_rate_by_city)
  const lots = byCity(trade.product_buy_lot_by_city)
  const scans = byCity(trade.city_trade_read)
  let missing = 0
  for (const city of tradeCities) {
    const states = bag(statuses[city])
    const locks = bag(unlocks[city])
    const stock = bag(lots[city])
    const normal = []
    for (const good of tradeGoods[city] ?? []) {
      const state = states[good] ?? locks[good]
      const available = state === 'normal' || state === true
      // 常驻商品仍参与整站货量校验，扫描缺失不代表玩家未解锁。
      if (available) normal.push(good)
      if (!needsTradeUnlock(city, good)) continue
      const key = city + '/' + good
      if (available) {
        profile.unlocked[key] = true
      } else if (state === 'locked' || state === 'missing' || state === false) {
        profile.unlocked[key] = false
        if (state === 'missing') missing++
      }
      // never_scanned remains unknown. Do not mistake it for a confirmed lock.
    }

    // Maa checks the tax read and every normal good in that city as a unit.
    // Even a complete scan may contain remaining inventory, never auto-apply it.
    const tax = taxes[city]
    const meta = bag(scans[city])
    const count = meta.product_buy_lot_count
    if (typeof tax !== 'number' || !(tax >= 0 && tax <= 100) || meta.tax_rate_read === false ||
        (count != null && !integer(count, normal.length, 9999)) ||
        !normal.every(good => integer(stock[good], 1, 9999))) continue
    for (const good of normal) suggestions[city + '/' + good] = stock[good] as number
  }
  if (!hasCapacity && !profile.excluded.length && ![profile.prestige, profile.roles, profile.unlocked, suggestions].some(x => Object.keys(x).length)) {
    throw new Error('文件里没找到跑商数据。先用 MaaResonance 读取账号，再选一次文件。')
  }
  return { profile, suggestions, missing, hasCapacity }
}
