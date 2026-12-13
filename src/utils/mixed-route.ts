import type { GetPricesProducts } from '../interfaces/get-prices'
import { wulinyuan } from '../interfaces/trade-profile'
import type { PersonalLeg, PersonalRoute, Station } from './personal-route'
import { calculateGeneralProfitIndex, GENERAL_PROFIT_INDEX_RESTOCK_FATIGUE_CONSTANT, loadOneGraphCargo } from './route-page-utils'

// 国服 ListFactory 80308922。行情以铁盟币标价，按交易站货币折算。
export const jiaoziDivisor = 20
export const xiuwuCityName = '修格里城'

// ConfigFactory 99900062，连续无交易时第六批强制刷新。
export const wulinyuanQuoteCycles = 6

// 关闭后服务器仍返回上一次开市的报价。只清理单独转换的活动行情，
// 不拿其他城市收购武林源商品的时间当作武林源开市的依据。
export function filterWulinyuanQuotes(prices: GetPricesProducts, latest: number, interval: number) {
  const maxAge = wulinyuanQuoteCycles * interval
  let lastBuy = 0
  let open = false
  for (const item of Object.values(prices)) {
    for (const side of [item.buy, item.sell]) {
      const quote = side?.[wulinyuan]
      if (!quote) continue
      const valid = quote.price > 0 && Number.isFinite(quote.price) && quote.time > 0 && Number.isFinite(quote.time)
      if (side === item.buy && valid && quote.time <= latest + maxAge) {
        lastBuy = Math.max(lastBuy, quote.time)
      }
      if (!valid || Math.abs(latest - quote.time) > maxAge) {
        delete side[wulinyuan]
      } else if (side === item.buy) open = true
    }
  }
  return { prices: open ? prices : {}, lastBuy }
}

interface MixedLeg extends PersonalLeg {
  cost: number
  income: number
}

export interface MixedRoute extends PersonalRoute {
  go: MixedLeg
  back: MixedLeg
  mixed: {
    jiaozi: number
    tiemeng: number
    jiaoziScore: number
    tiemengScore: number
  }
}

export interface MixedPair {
  from: string
  to: string
  byRestock: MixedRoute[]
  jiaozi: MixedRoute[]
  tiemeng: MixedRoute[]
}

export type MixedPriority = 'byRestock' | 'jiaozi' | 'tiemeng'

// 三个目标各自有一套装货、用书和议价方案。先按目标取方案，再比较未取整的收益指数。
function mixedIndex(route: MixedRoute, priority: MixedPriority) {
  if (priority === 'byRestock') return route.efficiency
  const books = route.go.restock + route.back.restock
  return route.mixed[priority] / (route.fatigue + books * GENERAL_PROFIT_INDEX_RESTOCK_FATIGUE_CONSTANT)
}

export function rankMixedRoutes(pairs: MixedPair[], priority: MixedPriority, from?: string) {
  function better(route: MixedRoute, best?: MixedRoute) {
    if (!best) return true
    const diff = mixedIndex(route, priority) - mixedIndex(best, priority)
    return diff > 0 || (diff === 0 && route.efficiency > best.efficiency)
  }
  const byRestock: MixedRoute[] = []
  for (const pair of pairs) {
    if (from && pair.from !== from) continue
    for (const [books, route] of pair[priority].entries()) {
      if (route && better(route, byRestock[books])) byRestock[books] = route
    }
  }
  let best: MixedRoute | undefined
  for (const route of byRestock) {
    if (route && better(route, best)) best = route
  }
  return { best, byRestock }
}

// 买入时按本站币种逐件取整，入库成本另外保留原币的未税单价。
// 卖出时将入库成本换成目的地货币，整车有正差价才收卖出税。
function mixedLegs(from: Station, to: Station, prices: GetPricesProducts, travel: number, maxLot: number, limit: number) {
  const groups: MixedLeg[][] = Array.from({ length: limit + 1 }, () => [])
  const buyDivisor = from.city === wulinyuan ? jiaoziDivisor : 1
  const sellDivisor = to.city === wulinyuan ? jiaoziDivisor : 1
  const offers = from.offers.flatMap(offer => {
    const quote = prices[offer.name]?.sell?.[to.city]?.price
    if (!Number.isFinite(quote) || quote <= 0) return []
    const buys = from.buy.map(plan => plan.outcomes.map(({ quota }) => {
      const raw = offer.buyPrice * (1000 - quota)
      const cost = Math.round(raw / (1000 * buyDivisor))
      const basis = Math.round(Math.round(raw / 1000) / sellDivisor)
      return { cost, basis }
    }))
    const sells = to.sell.map(plan => plan.outcomes.map(({ quota }) => Math.round(quote * (1000 + quota) / (1000 * sellDivisor))))
    // 商品活动的负税率仅在卖出时抵扣，买入时不能冲抵本站税。
    const buyTax = from.sellTax + Math.max(0, from.eventTax(offer.name))
    return [{ ...offer, buyTax, buys, sells, eventTax: to.eventTax(offer.name) }]
  })
  if (!offers.length) return groups
  for (const [i, buy] of from.buy.entries()) {
    for (const [j, sell] of to.sell.entries()) {
      // 同一车货共享议价结果。先按单件期望净收益装车，再逐个结果结算整车的税。
      const cargo = offers.map(({ name, buyLot, buyTax, eventTax, buys, sells }) => {
        let singleProfit = 0
        const outcomes = buy.outcomes.flatMap((b, k) => sell.outcomes.map((s, m) => {
          const { cost, basis } = buys[i][k]
          const income = sells[j][m]
          const spread = income - basis
          const probability = b.probability * s.probability
          singleProfit += probability * ((income - Math.max(0, spread) * (to.sellTax + eventTax)) * sellDivisor
            - cost * (1 + buyTax) * buyDivisor)
          return { cost, income, spread, buyTax: cost * buyTax, eventTax: Math.max(0, spread) * eventTax, probability }
        }))
        return { name, buyLot, singleProfit, outcomes }
      }).sort((a, b) => b.singleProfit - a.singleProfit)
      const fatigue = travel + buy.fatigue + sell.fatigue
      let previous: MixedLeg | undefined
      for (let n = 0; n <= limit; n++) {
        const leg = loadOneGraphCargo(cargo, maxLot, fatigue, n, previous)
        let cost = 0, income = 0
        for (let k = 0; k < cargo[0].outcomes.length; k++) {
          let paid = 0, received = 0, spread = 0, buyTax = 0, eventTax = 0
          for (let m = 0; m < leg.combinations.length; m++) {
            const lot = leg.combinations[m].buyLot
            const item = cargo[m].outcomes[k]
            paid += item.cost * lot
            received += item.income * lot
            spread += item.spread * lot
            buyTax += item.buyTax * lot
            eventTax += item.eventTax * lot
          }
          const probability = cargo[0].outcomes[k].probability
          cost += (paid + Math.max(0, Math.round(buyTax + 1e-9))) * probability
          const tax = spread > 0 ? Math.max(0, Math.round(spread * to.sellTax + eventTax + 1e-9)) : 0
          income += (received - tax) * probability
        }
        // 单程可以折亏，只在合并往返后判断两种货币各自的净收益。
        const profit = income * sellDivisor - cost * buyDivisor
        previous = {
          ...leg, cost, income, profit, profitPerFatigue: Math.round(profit / fatigue),
          generalProfitIndex: calculateGeneralProfitIndex(profit, fatigue, n),
          buyAttempts: buy.attempts, sellAttempts: sell.attempts,
        }
        groups[n].push(previous)
      }
    }
  }
  return groups
}

export function mixedPair(a: Station, b: Station, prices: GetPricesProducts, travel: number, maxLot: number, limit: number): MixedPair {
  const reverse = a.city === wulinyuan
  const [city, wu] = reverse ? [b, a] : [a, b]
  const outward = mixedLegs(city, wu, prices, travel, maxLot, limit)
  const inward = mixedLegs(wu, city, prices, travel, maxLot, limit)
  const result: MixedPair = { from: a.city, to: b.city, byRestock: [], jiaozi: [], tiemeng: [] }
  for (let books = 0; books <= limit; books++) {
    let best = 0, bestJiaozi = 0, bestTiemeng = 0
    for (let n = 0; n <= books; n++) {
      for (const out of outward[n]) {
        for (const back of inward[books - n]) {
          const jiaozi = out.income - back.cost
          const converted = jiaozi * jiaoziDivisor
          const tiemeng = back.income - out.cost
          if (jiaozi <= 1e-9 || tiemeng <= 1e-9) continue
          const fatigue = out.fatigue + back.fatigue
          const denominator = fatigue + books * GENERAL_PROFIT_INDEX_RESTOCK_FATIGUE_CONSTANT
          const profit = converted + tiemeng
          const efficiency = profit / denominator
          const j = converted / denominator, t = tiemeng / denominator
          const better = efficiency > best || (efficiency === best && fatigue < result.byRestock[books].fatigue)
          const betterJ = j > bestJiaozi || (j === bestJiaozi && efficiency > result.jiaozi[books].efficiency)
          const betterT = t > bestTiemeng || (t === bestTiemeng && efficiency > result.tiemeng[books].efficiency)
          if (!better && !betterJ && !betterT) continue
          const route: MixedRoute = {
            from: a.city, to: b.city, go: reverse ? back : out, back: reverse ? out : back,
            profit, fatigue, efficiency, score: Math.round(efficiency),
            mixed: { jiaozi, tiemeng, jiaoziScore: Math.round(j), tiemengScore: Math.round(t) },
          }
          if (better) { best = efficiency; result.byRestock[books] = route }
          if (betterJ) { bestJiaozi = j; result.jiaozi[books] = route }
          if (betterT) { bestTiemeng = t; result.tiemeng[books] = route }
        }
      }
    }
  }
  return result
}
