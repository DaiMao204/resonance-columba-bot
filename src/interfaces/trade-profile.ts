import { tradeCityMaster, tradeRoleTiers, tradeUnlockGoods } from '../data/trade-catalog'
export * from '../data/trade-catalog'

const unlockKeys = new Set(tradeUnlockGoods)
export function needsTradeUnlock(city: string, name: string): boolean {
  return unlockKeys.has(city + '/' + name)
}

export function tradeStationPrestige(profile: TradeProfile, city: string) {
  const master = tradeCityMaster[city]
  // HomeStationFactory 83000015 各档税率、货量、议价次数与成功率都和 0 级相同。
  return master === '塔图站' ? 0 : (profile.prestige[master] ?? profile.defaultPrestige)
}

// 常驻品始终可买。其余商品优先使用本站记录，未记录的只在全开时可买。
export function isTradeGoodUnlocked(profile: Pick<TradeProfile, 'allUnlocked' | 'unlocked'>, key: string): boolean {
  return !unlockKeys.has(key) || (profile.unlocked[key] ?? profile.allUnlocked)
}

// 国服 ConfigFactory 99900219 TradeUpgradeConfig，当前普通交易站使用铁盟币 11400001。
export const tradeInvestment = {
  maxLevel: 20,          // levelLock
  percentPerLevel: 5,    // purchaseMag = 0.05
  maxGlobalPercent: 56,  // BuffFloorNew[11400001].num = 0.56
} as const

// 档案保存实际共振等级。展示和计算时取已达到的最高跑商档位。
export function tradeRoleTier(name: string, level: number): number {
  let tier = 0
  for (const n of tradeRoleTiers[name] ?? []) {
    if (n > level) break
    tier = n
  }
  return tier
}

export function visibleRoleLevels(roles: Record<string, number>) {
  return Object.fromEntries(Object.entries(roles)
    .filter(([name]) => tradeRoleTiers[name])
    .map(([name, level]) => [name, tradeRoleTier(name, level)]))
}

export interface TradeProfile {
  maxLot: number
  maxRestock: number
  defaultPrestige: number
  prestige: Record<string, number>
  maxRoles: boolean
  roles: Record<string, number>
  allUnlocked: boolean
  // 以下三个字典的键统一为「交易站/商品」。缺项与显式 false、0 含义不同。
  unlocked: Record<string, boolean>
  buyLots: Record<string, number>
  investments: Record<string, number>
  excluded: string[]
  // 交易品投资界面的「全交易所进货量提升」百分数，不含声望、乘员或单品加成。
  globalBonus: number
  tradeLevel: number
  // 累计议价目标（百分数）。单次幅度和疲劳由贸易等级、站点和共振计算。
  bargainPercent: number
  raisePercent: number
  redTea: boolean
}

export function createTradeProfile(): TradeProfile {
  return {
    // 国服 ConfigFactory 99900007 初始四节车厢，和「刚入坑」预设共用。
    maxLot: 25 + 50 + 50 + 100, maxRestock: 6, defaultPrestige: 0, prestige: {},
    maxRoles: false, roles: {}, allUnlocked: false, unlocked: {},
    buyLots: {}, investments: {}, excluded: [], globalBonus: 0,
    tradeLevel: 1, bargainPercent: 20, raisePercent: 20,
    redTea: false,
  }
}
