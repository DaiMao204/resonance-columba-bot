import { GOODS_UNLOCK_CONDITIONS } from 'resonance-data-columba/dist/columbabuild'
import { products_default, resonanceskills_default } from '../data/data'
import { findFatigue } from '../data/fatigue'
import { PRESTIGES } from '../data/prestige'
import type { GetPricesProducts } from '../interfaces/get-prices'
import { BotConfig, type PlayerConfigRoles } from '../interfaces/player-config'
import type { Product, ProductUnlockConditions } from '../interfaces/product'
import type { OnegraphBuyCombinationStats as Leg } from '../interfaces/route-page'
import { tradeCities, tradeCityMaster, tradeGoods, type TradeProfile } from '../interfaces/trade-profile'
import {
  calculateGeneralProfitIndex, getGameEventBuyMorePercent, getGameEventTaxVariation,
  getResonanceSkillBuyMoreFlatAmount, getResonanceSkillBuyMorePercent, getResonanceSkillTaxCutPercent,
  loadOneGraphCargo, ordinaryUnitProfit,
} from './route-page-utils'

export interface PersonalRoute {
  from: string
  to: string
  go: Leg
  back: Leg
  profit: number
  fatigue: number
  score: number
  returnBargain: boolean
}

interface PersonalPlan {
  routes: PersonalRoute[]
  question?: { city: string, product: string, alternative?: PersonalRoute }
}

const products = new Map((products_default as Product[]).map(product => [product.name, product]))
const publicUnlocks = { ...BotConfig.productUnlockStatus }
const unlockConditions = GOODS_UNLOCK_CONDITIONS as ProductUnlockConditions

// 各档是已解锁效果的完整快照。以朱利安为例，共振 5 仍用 4 档，不能叠加 1 档。
function effectiveRoles(profile: TradeProfile): PlayerConfigRoles {
  const roles: PlayerConfigRoles = {}
  for (const [name, skills] of Object.entries(resonanceskills_default)) {
    const level = profile.roles[name] ?? (profile.maxRoles ? 5 : 0)
    const resonance = Math.max(0, ...Object.keys(skills).map(Number).filter(tier => tier <= level))
    if (resonance) roles[name] = { resonance }
  }
  return roles
}

function compare(a: PersonalRoute, b: PersonalRoute) {
  return b.score - a.score || (a.go.restock + a.back.restock) - (b.go.restock + b.back.restock)
    || b.profit - a.profit || a.fatigue - b.fatigue
    || tradeCities.indexOf(a.from) - tradeCities.indexOf(b.from)
    || tradeCities.indexOf(a.to) - tradeCities.indexOf(b.to)
}

export function planPersonalRoutes(
  prices: GetPricesProducts,
  profile: TradeProfile,
  options: { from?: string, ask?: boolean } = {},
): PersonalPlan {
  const limit = Math.min(10, Math.max(0, Math.floor(profile.maxRestock)))
  const roles = effectiveRoles(profile)
  const driver = (profile.roles['波克士'] ?? (profile.maxRoles ? 1 : 0)) >= 1
    ? { 波克士: { resonance: 1 } } : {}
  const events = { 红茶战争: { activated: profile.redTea } }
  const bargain = profile.bargainPercent > 0 || profile.raisePercent > 0
  const bargainCost = (profile.bargainPercent ? profile.bargainFatigue : 0)
    + (profile.raisePercent ? profile.raiseFatigue : 0)

  // 每站只准备一次整批货量和税率。实测量已经包含所有加购，锁定商品始终排除。
  const stations = tradeCities.filter(city => !profile.excluded.includes(city)).map(city => {
    const master = tradeCityMaster[city]
    const prestige = PRESTIGES.find(p => p.level === (profile.prestige[master] ?? profile.defaultPrestige))!
    const baseTax = prestige.specialTax[master] ?? prestige.generalTax
    const roleTax = getResonanceSkillTaxCutPercent(roles, city, resonanceskills_default)
    const offers = tradeGoods[city].flatMap(name => {
      const key = city + '/' + name
      if (!(profile.unlocked[key] ?? (profile.allUnlocked || publicUnlocks[name] !== false))) return []
      const buyPrice = prices[name]?.buy?.[city]?.price
      if (!Number.isFinite(buyPrice) || buyPrice <= 0) return []
      const product = products.get(name)!
      let buyLot = profile.buyLots[key]
      if (buyLot == null) {
        // 全交易所和商品投资按加算估算，固定加购在百分比取整之后计入。
        const bonus = getResonanceSkillBuyMorePercent(roles, product, city, resonanceskills_default)
          + prestige.extraBuy * 100 + getGameEventBuyMorePercent(product, city, events)
          + profile.globalBonus + (profile.investments[key] ?? 0) * 5
        buyLot = Math.round(product.buyLot[city] * (100 + bonus) / 100)
          + getResonanceSkillBuyMoreFlatAmount(roles, product, resonanceskills_default)
      }
      const buyTax = baseTax + (getGameEventTaxVariation(product, city, events) + roleTax)
      return [{ name, buyPrice, buyTax, buyLot }]
    })
    return { city, offers, sellTax: baseTax + roleTax }
  }).filter(station => station.offers.length)
  type Station = typeof stations[number]

  function legs(from: Station, to: Station, travel: number, haggle: boolean, blocked?: string) {
    const cargo = from.offers.flatMap(offer => {
      const { name, buyTax, buyLot } = offer
      if (blocked === from.city + '/' + name) return []
      const quote = prices[name].sell?.[to.city]?.price
      if (!Number.isFinite(quote) || quote <= 0) return []
      const buyPrice = Math.round(offer.buyPrice * (haggle ? 1 - profile.bargainPercent / 100 : 1))
      const sellPrice = Math.round(quote * (haggle ? 1 + profile.raisePercent / 100 : 1))
      const singleProfit = ordinaryUnitProfit(buyPrice, sellPrice, buyTax, to.sellTax)
      return singleProfit > 0 ? [{ name, buyLot, singleProfit }] : []
    }).sort((a, b) => b.singleProfit - a.singleProfit)
    const result: Leg[] = []
    if (!cargo.length) return result
    const fatigue = travel + (haggle ? bargainCost : 0)
    for (let n = 0; n <= limit; n++) {
      result.push(loadOneGraphCargo(cargo, profile.maxLot, fatigue, n, result[n - 1]))
    }
    return result
  }

  function bestForPair(a: Station, b: Station, blocked?: string) {
    const fatigue = findFatigue(a.city, b.city, driver)
    if (!fatigue) return
    const forward = legs(a, b, fatigue, bargain, blocked)
    const backward = legs(b, a, fatigue, bargain, blocked)
    if (!forward.length || !backward.length) return
    let best: PersonalRoute | undefined
    function consider(from: string, to: string, outgoing: Leg[], returning: Leg[], returnBargain: boolean) {
      for (const go of outgoing) {
        for (const back of returning) {
          const books = go.restock + back.restock
          if (books > limit) break
          const profit = go.profit + back.profit
          const fatigue = go.fatigue + back.fatigue
          const score = calculateGeneralProfitIndex(profit, fatigue, books)
          if (best && score < best.score) continue
          const route = { from, to, go, back, profit, fatigue, score, returnBargain }
          if (!best || compare(route, best) < 0) best = route
        }
      }
    }
    // 先比较双向抬砍，再比较回程不抬砍。指定起点时不可对调去回程。
    consider(a.city, b.city, forward, backward, bargain)
    if (bargain) {
      consider(a.city, b.city, forward, legs(b, a, fatigue, false, blocked), false)
      if (!options.from) consider(b.city, a.city, backward, legs(a, b, fatigue, false, blocked), false)
    }
    return best
  }

  const pairs: { a: Station, b: Station, best: PersonalRoute }[] = []
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      let a = stations[i], b = stations[j]
      if (options.from === b.city) [a, b] = [b, a]
      if (options.from && options.from !== a.city) continue
      const best = bestForPair(a, b)
      if (best) pairs.push({ a, b, best })
    }
  }
  pairs.sort((x, y) => compare(x.best, y.best))
  const routes = pairs.slice(0, 3).map(pair => pair.best)
  const first = routes[0]
  if (!options.ask || profile.allUnlocked || !first) return { routes }

  // 只试算首选实际装车、未确认且有解锁门槛的商品。移除一件货只会影响经过该站的线路。
  const unknown = [first.go, first.back].flatMap((leg, i) => {
    const city = i ? first.to : first.from
    return leg.combinations.flatMap(({ name, profit }) => {
      const key = city + '/' + name
      if (profile.unlocked[key] != null || profile.buyLots[key] != null) return []
      if (!unlockConditions[city]?.[name] && !unlockConditions[tradeCityMaster[city]]?.[name] && !publicUnlocks[name]) return []
      return [{ city, product: name, profit, key }]
    })
  }).sort((x, y) => y.profit - x.profit)
  for (const { city, product, key } of unknown) {
    let alternative: PersonalRoute | undefined
    for (const { a, b, best } of pairs) {
      if (alternative && compare(alternative, best) <= 0) break
      const next = a.city === city || b.city === city ? bestForPair(a, b, key) : best
      if (next && (!alternative || compare(next, alternative) < 0)) alternative = next
    }
    if (!alternative || alternative.from !== first.from || alternative.to !== first.to
      || alternative.go.restock !== first.go.restock || alternative.back.restock !== first.back.restock) {
      return { routes, question: { city, product, alternative } }
    }
  }
  return { routes }
}
