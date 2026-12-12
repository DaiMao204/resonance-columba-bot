import { products_default, resonanceskills_default } from '../data/data'
import { findFatigue } from '../data/fatigue'
import { PRESTIGES } from '../data/prestige'
import type { GetPricesProducts } from '../interfaces/get-prices'
import type { PlayerConfigRoles } from '../interfaces/player-config'
import type { Product } from '../interfaces/product'
import type { OnegraphBuyCombinationStats as Leg } from '../interfaces/route-page'
import {
  isTradeGoodUnlocked, tradeCargoTiers, tradeCities, tradeCityMaster, tradeGoods, tradeInvestment,
  tradeRoleTier, tradeStationPrestige, type TradeProfile,
} from '../interfaces/trade-profile'
import { haggleBonuses } from '../data/trade-haggle-skills'
import { hagglePlans, haggleRules, type HagglePlan } from './trade-haggle'
import {
  calculateGeneralProfitIndex, GENERAL_PROFIT_INDEX_RESTOCK_FATIGUE_CONSTANT, getGameEventBuyMorePercent, getGameEventTaxVariation,
  getResonanceSkillBuyMoreFlatAmount, getResonanceSkillBuyMorePercent, getResonanceSkillTaxCutPercent,
  loadOneGraphCargo, ordinaryUnitProfit,
} from './route-page-utils'

interface PersonalLeg extends Leg {
  buyAttempts: number
  sellAttempts: number
}

export interface PersonalRoute {
  from: string
  to: string
  go: PersonalLeg
  back: PersonalLeg
  profit: number
  fatigue: number
  score: number
  efficiency: number
}

interface PersonalPlan {
  routes: PersonalRoute[]
  // 下标是去回程实际使用的书数。同一对城市可在不同档位胜出。
  bestByRestock: PersonalRoute[]
}

const products = new Map((products_default as Product[]).map(product => [product.name, product]))

interface PricedCargo {
  name: string
  buyPrice: number
  quote: number
  buyTax: number
  buyLot: number
  singleProfit: number
}

// 议价失败时有可能整车倒挂。卖出税按整车差价计，亏损时不退税。
// 先用未议价的价差判断最坏情形，正常顺差的车次无需再遍历概率分支。
function correctLossTax(leg: Leg, cargo: PricedCargo[], buy: HagglePlan, sell: HagglePlan, tax: number) {
  const goods = leg.combinations
  let spread = 0
  for (let i = 0; i < goods.length; i++) spread += (cargo[i].quote - cargo[i].buyPrice) * goods[i].buyLot
  if (spread >= 0) return
  for (const b of buy.outcomes) {
    for (const s of sell.outcomes) {
      let difference = 0
      const corrections = goods.map((item, i) => {
        const buyPrice = Math.round(cargo[i].buyPrice * (1000 - b.quota) / 1000)
        const sellPrice = Math.round(cargo[i].quote * (1000 + s.quota) / 1000)
        difference += (sellPrice - buyPrice) * item.buyLot
        return (ordinaryUnitProfit(buyPrice, sellPrice, cargo[i].buyTax, 0)
          - ordinaryUnitProfit(buyPrice, sellPrice, cargo[i].buyTax, tax)) * item.buyLot * b.probability * s.probability
      })
      if (difference >= 0) continue
      for (let i = 0; i < goods.length; i++) {
        goods[i].profit += corrections[i]
        leg.profit += corrections[i]
      }
    }
  }
  leg.profitPerFatigue = Math.round(leg.profit / leg.fatigue)
  leg.generalProfitIndex = calculateGeneralProfitIndex(leg.profit, leg.fatigue, leg.restock)
}

// 各档是已解锁效果的完整快照。以朱利安为例，共振 5 仍用 4 档，不能叠加 1 档。
function effectiveRoles(profile: TradeProfile): PlayerConfigRoles {
  const roles: PlayerConfigRoles = {}
  for (const name of Object.keys(resonanceskills_default)) {
    const level = profile.roles[name] ?? (profile.maxRoles ? 5 : 0)
    // 议价有独立的技能档位，不能用它覆盖上一档货量或减税技能。
    const resonance = tradeCargoTiers[name]?.filter(n => n <= level).at(-1)
    if (resonance) roles[name] = { resonance }
  }
  return roles
}

function compare(a: PersonalRoute, b: PersonalRoute) {
  return b.efficiency - a.efficiency || (a.go.restock + a.back.restock) - (b.go.restock + b.back.restock)
    || a.fatigue - b.fatigue
    || tradeCities.indexOf(a.from) - tradeCities.indexOf(b.from)
    || tradeCities.indexOf(a.to) - tradeCities.indexOf(b.to)
}

export function planPersonalRoutes(
  prices: GetPricesProducts,
  profile: TradeProfile,
  options: { from?: string } = {},
): PersonalPlan {
  const limit = Math.min(10, Math.max(0, Math.floor(profile.maxRestock)))
  const roles = effectiveRoles(profile)
  const globalBonus = Math.min(profile.globalBonus, tradeInvestment.maxGlobalPercent)
  const driver = tradeRoleTier('波克士', profile.roles['波克士'] ?? (profile.maxRoles ? 5 : 0))
    ? { 波克士: { resonance: 1 } } : {}
  const events = { 红茶战争: { activated: profile.redTea } }
  const bonuses = haggleBonuses(profile)

  // 每站只准备一次整批货量和税率。实测量已经包含所有加购，锁定商品始终排除。
  const stations = tradeCities.filter(city => !profile.excluded.includes(city)).map(city => {
    const master = tradeCityMaster[city]
    const stationLevel = tradeStationPrestige(profile, city)
    const prestige = PRESTIGES.find(p => p.level === stationLevel)!
    const baseTax = prestige.specialTax[master] ?? prestige.generalTax
    const roleTax = getResonanceSkillTaxCutPercent(roles, city, resonanceskills_default)
    const offers = tradeGoods[city].flatMap(name => {
      const key = city + '/' + name
      if (!isTradeGoodUnlocked(profile, key)) return []
      const buyPrice = prices[name]?.buy?.[city]?.price
      if (!Number.isFinite(buyPrice) || buyPrice <= 0) return []
      const product = products.get(name)!
      let buyLot = profile.buyLots[key]
      if (buyLot == null) {
        // 国服交易品投资帮助 80611850、TradeUpgradeConfig 99900219。
        // 累计消费的全交易所增益由玩家照抄，单品等级只影响本站。固定加购在百分比取整后计入。
        const bonus = getResonanceSkillBuyMorePercent(roles, product, city, resonanceskills_default)
          + prestige.extraBuy * 100 + getGameEventBuyMorePercent(product, city, events)
          + globalBonus + (profile.investments[key] ?? 0) * tradeInvestment.percentPerLevel
        buyLot = Math.round(product.buyLot[city] * (100 + bonus) / 100)
          + getResonanceSkillBuyMoreFlatAmount(roles, product, resonanceskills_default)
      }
      const buyTax = baseTax + (getGameEventTaxVariation(product, city, events) + roleTax)
      return [{ name, buyPrice, buyTax, buyLot }]
    })
    const rules = haggleRules(profile, city, bonuses)
    return { city, offers, sellTax: baseTax + roleTax, buy: hagglePlans(rules.buy), sell: hagglePlans(rules.sell) }
  }).filter(station => station.offers.length)
  type Station = typeof stations[number]

  // 先枚举单程买、卖各自的尝试上限，再按用书数保留可能成为最优解的方案。
  function legs(from: Station, to: Station, travel: number) {
    const offers = from.offers.flatMap(offer => {
      const quote = prices[offer.name].sell?.[to.city]?.price
      if (!Number.isFinite(quote) || quote <= 0) return []
      return [{ ...offer, quote }]
    })
    const groups: PersonalLeg[][] = Array.from({ length: limit + 1 }, () => [])
    if (!offers.length) return groups
    const plans = from.buy.flatMap(buy => to.sell.map(sell => ({
      buy, sell, fatigue: travel + buy.fatigue + sell.fatigue,
    }))).sort((a, b) => a.fatigue - b.fatigue ||
      a.buy.attempts + a.sell.attempts - b.buy.attempts - b.sell.attempts)
    for (const { buy, sell, fatigue } of plans) {
      const cargo: PricedCargo[] = []
      for (const offer of offers) {
        // 每种结果按实际成交价、税额依次取整，再按概率加权。装货时不预知卖出结果。
        let singleProfit = 0
        for (const b of buy.outcomes) {
          const buyPrice = Math.round(offer.buyPrice * (1000 - b.quota) / 1000)
          for (const s of sell.outcomes) {
            const sellPrice = Math.round(offer.quote * (1000 + s.quota) / 1000)
            singleProfit += ordinaryUnitProfit(buyPrice, sellPrice, offer.buyTax, to.sellTax) * b.probability * s.probability
          }
        }
        if (singleProfit > 0) cargo.push({ ...offer, singleProfit })
      }
      if (!cargo.length) continue
      cargo.sort((a, b) => b.singleProfit - a.singleProfit)
      let previous: Leg | undefined
      for (let n = 0; n <= limit; n++) {
        previous = loadOneGraphCargo(cargo, profile.maxLot, fatigue, n, previous)
        correctLossTax(previous, cargo, buy, sell, to.sellTax)
        if (previous.profit <= 0) continue
        // 相同用书数下，如果更省疲劳的方案已经赚得一样多或更多，就无需参与往返组合。
        const group = groups[n]
        const last = group.at(-1)
        if (last && previous.profit <= last.profit) continue
        if (last && last.fatigue === fatigue) group.pop()
        group.push({ ...previous, buyAttempts: buy.attempts, sellAttempts: sell.attempts })
      }
    }
    return groups
  }

  const bestByRestock: PersonalRoute[] = []
  function bestForPair(a: Station, b: Station) {
    const travel = findFatigue(a.city, b.city, driver)
    if (!travel) return
    const forward = legs(a, b, travel)
    if (!forward.some(group => group.length)) return
    const backward = legs(b, a, travel)
    if (!backward.some(group => group.length)) return
    let best: PersonalRoute | undefined
    for (let books = 0; books <= limit; books++) {
      let leader: PersonalRoute | undefined
      for (let n = 0; n <= books; n++) {
        for (const go of forward[n]) {
          for (const back of backward[books - n]) {
            const profit = go.profit + back.profit
            const fatigue = go.fatigue + back.fatigue
            const efficiency = profit / (fatigue + books * GENERAL_PROFIT_INDEX_RESTOCK_FATIGUE_CONSTANT)
            if (leader && (efficiency < leader.efficiency ||
              (efficiency === leader.efficiency && fatigue >= leader.fatigue))) continue
            leader = { from: a.city, to: b.city, go, back, profit, fatigue, efficiency, score: Math.round(efficiency) }
          }
        }
      }
      if (!leader) continue
      if (!bestByRestock[books] || compare(leader, bestByRestock[books]) < 0) bestByRestock[books] = leader
      if (!best || compare(leader, best) < 0) best = leader
    }
    return best
  }

  const routes: PersonalRoute[] = []
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      let a = stations[i], b = stations[j]
      if (options.from === b.city) [a, b] = [b, a]
      if (options.from && options.from !== a.city) continue
      const best = bestForPair(a, b)
      if (best) routes.push(best)
    }
  }
  return { routes: routes.sort(compare).slice(0, 3), bestByRestock }
}
