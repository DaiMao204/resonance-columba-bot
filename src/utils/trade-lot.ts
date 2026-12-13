import { products_default, resonanceskills_default } from '../data/data'
import { PRESTIGES } from '../data/prestige'
import type { PlayerConfigRoles } from '../interfaces/player-config'
import type { Product } from '../interfaces/product'
import {
  tradeCargoTiers, tradeInvestment, tradeStationPrestige, wulinyuan, wulinyuanGoodsClass, type TradeProfile,
} from '../interfaces/trade-profile'
import {
  getGameEventBuyMorePercent, getGameEventTaxVariation, getResonanceSkillBuyMoreFlatAmount,
  getResonanceSkillBuyMorePercent, getResonanceSkillTaxCutPercent,
} from './route-page-utils'

const products = new Map((products_default as Product[]).map(product => [product.name, product]))

// 每份档案只选一次乘员档位。议价档位不同，不能用它覆盖上一档货量或减税技能。
export function prepareTradeStations(profile: TradeProfile) {
  const roles: PlayerConfigRoles = {}
  for (const name of Object.keys(resonanceskills_default)) {
    const level = profile.roles[name] ?? (profile.maxRoles ? 5 : 0)
    const resonance = tradeCargoTiers[name]?.filter(n => n <= level).at(-1)
    if (resonance) roles[name] = { resonance }
  }
  const events = { 红茶战争: { activated: profile.redTea } }
  const globalBonus = Math.min(profile.globalBonus, tradeInvestment.maxGlobalPercent)
  const upgrades = profile.wulinyuan ?? {}

  return (city: string) => {
    const level = tradeStationPrestige(profile, city)
    const prestige = PRESTIGES.find(p => p.level === level)!
    const roleTax = getResonanceSkillTaxCutPercent(roles, city, resonanceskills_default)
    const eventTax = (name: string) => getGameEventTaxVariation(products.get(name)!, city, events)

    // 仅对已解锁商品计算单批货量，不受行情、仓容和用书数量影响。
    function lot(name: string) {
      const key = city + '/' + name
      const measured = profile.buyLots[key]
      if (measured != null) return measured
      const product = products.get(name)!
      const bonus = getResonanceSkillBuyMorePercent(roles, product, city, resonanceskills_default)
        + getGameEventBuyMorePercent(product, city, events)
        + (profile.investments[key] ?? 0) * tradeInvestment.percentPerLevel
      const flat = getResonanceSkillBuyMoreFlatAmount(roles, product, resonanceskills_default)
      if (city === wulinyuan) {
        // 武林源不叠加声望和铁盟币投资。龙井增产先加基础量，再算分类任务和其他百分比。
        const extra = name === '龙井茶' ? upgrades.longjing : name === '明前龙井' ? upgrades.mingqian : 0
        const category = upgrades[wulinyuanGoodsClass[name]] ?? 0
        const percent = bonus + (upgrades.bonus ?? 0) + category * 10
        return Math.round((product.buyLot[city] + (extra ?? 0) + flat) * (100 + percent) / 100)
      }
      return Math.round(product.buyLot[city] * (100 + bonus + prestige.extraBuy * 100 + globalBonus) / 100) + flat
    }
    return { prestige, lot, roleTax, eventTax }
  }
}
