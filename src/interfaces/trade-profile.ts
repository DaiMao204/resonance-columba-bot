import { cityList } from '../data/cicies'
import { cityattachlist_default, products_default, resonanceskills_default } from '../data/data'
import type { Product } from './product'

// 官服普通双城。声望归主城，解锁、投资和一批实测量属于具体交易站。
export const tradeCities = [...cityList]
export const tradeCityMaster: Record<string, string> = Object.fromEntries(
  tradeCities.map(city => [city, cityattachlist_default[city] ?? city]),
)
export const tradeMasters = [...new Set(Object.values(tradeCityMaster))]
export const tradeRoles = [...new Set([...Object.keys(resonanceskills_default), '波克士'])]
export const tradeGoods: Record<string, string[]> = Object.fromEntries(tradeCities.map(city => [
  city, (products_default as Product[]).filter(p => p.type !== 'Craft' && p.buyLot?.[city] > 0 && p.buyPrices[city] > 0).map(p => p.name),
]))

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
  globalBonus: number
  bargainPercent: number
  raisePercent: number
  bargainFatigue: number
  raiseFatigue: number
  redTea: boolean
}

export function createTradeProfile(): TradeProfile {
  return {
    maxLot: 600, maxRestock: 3, defaultPrestige: 10, prestige: {},
    maxRoles: false, roles: {}, allUnlocked: false, unlocked: {},
    buyLots: {}, investments: {}, excluded: [], globalBonus: 0,
    bargainPercent: 20, raisePercent: 20, bargainFatigue: 20, raiseFatigue: 20,
    redTea: false,
  }
}
