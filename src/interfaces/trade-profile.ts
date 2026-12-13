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

// HomeGoodsQuotationFactory.needRepNum 1000 / 2000 / 4500 / 7500 对应的武林源声望等级。
export const tradeGoodPrestige: Record<string, number> = {
  '武林源/临安山核桃': 2, '武林源/武林丝绸': 4, '武林源/龙井茶': 7, '武林源/家用机器人': 10,
}

// 单独保留任务和投资解锁记录，修改声望时不覆盖玩家已经完成的任务。
export function isTradeUnlockEnabled(profile: Pick<TradeProfile, 'allUnlocked' | 'unlocked'>, key: string): boolean {
  return !unlockKeys.has(key) || (profile.unlocked[key] ?? profile.allUnlocked)
}

export function isTradeGoodUnlocked(profile: TradeProfile, key: string): boolean {
  const required = tradeGoodPrestige[key]
  return isTradeUnlockEnabled(profile, key) && (!required || tradeStationPrestige(profile, key.split('/')[0]) >= required)
}

// 国服 ConfigFactory 99900219 TradeUpgradeConfig，当前普通交易站使用铁盟币 11400001。
export const tradeInvestment = {
  maxLevel: 20,          // levelLock
  percentPerLevel: 5,    // purchaseMag = 0.05
  maxGlobalPercent: 56,  // BuffFloorNew[11400001].num = 0.56
} as const

// 武林源 HomeStationFactory 83000046 的减税、分类加购与两种龙井的增产任务。
// 交子投资的进货量加成单独填写，不与铁盟币投资合并。
export const wulinyuanUpgrades = {
  tax: { label: '减税任务等级', max: 20 },
  bonus: { label: '交子全交易所进货量提升 (%)', max: 8 },
  longjing: { label: '龙井茶额外基础量', max: 9 },
  mingqian: { label: '明前龙井额外基础量', max: 6 },
  class1: { label: '机械产品加购等级', max: 20 },
  class2: { label: '布料加购等级', max: 20 },
  class3: { label: '嗜好品加购等级', max: 20 },
  class4: { label: '食品加购等级', max: 20 },
  class5: { label: '工艺品加购等级', max: 20 },
} as const
export type WulinyuanUpgrade = keyof typeof wulinyuanUpgrades

// HomeStationFactory.goodList 对应的标签依次为 12601845、12601848、12601849、12601851、12601857。
export const wulinyuanGoodsClass: Record<string, WulinyuanUpgrade> = {
  家用机器人: 'class1',
  武林丝绸: 'class2',
  龙井茶: 'class3', 临安山核桃: 'class3', 西湖藕粉: 'class3', 杭白菊: 'class3', 明前龙井: 'class3',
  西湖醋鱼: 'class4', 叫化童鸡: 'class4', 笋干: 'class4',
  羽纸扇: 'class5',
}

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
  // 缺省表示没有相应加成。旧档不需要补充这个字段。
  wulinyuan?: Partial<Record<WulinyuanUpgrade, number>>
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
