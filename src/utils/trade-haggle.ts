import { haggleBonuses } from '../data/trade-haggle-skills'
import { tradeStationPrestige, wulinyuan, type TradeProfile } from '../interfaces/trade-profile'

// 国服 ConfigFactory 99900016、99900062。幅度以千分数存储，概率加成以百分点存储。
export const haggleCost = 8
const maxQuota = 200
const baseRates = [67, 57, 47]

export function haggleRules(p: TradeProfile, city: string, bonus = haggleBonuses(p)) {
  const prestige = tradeStationPrestige(p, city)
  // HomeStationFactory 83000046 的声望会增加议价次数，但不增加成功率。
  const rate = city === wulinyuan ? 0 : prestige / 2
  const common = {
    firstRate: bonus.firstRate, afterFailRate: bonus.afterFailRate,
    failureCost: haggleCost - bonus.failDiscount,
  }
  return {
    buy: {
      ...common, target: Math.round(p.bargainPercent * 10), step: 30 + p.tradeLevel + bonus.buyStep,
      attempts: 2 + [2, 5, 9].filter(n => prestige >= n).length + bonus.buyCount,
      rateBonus: rate + bonus.buyRate,
    },
    sell: {
      ...common, target: Math.round(p.raisePercent * 10), step: 20 + p.tradeLevel + bonus.sellStep,
      attempts: 2 + [3, 6, 10].filter(n => prestige >= n).length + bonus.sellCount,
      rateBonus: rate + bonus.sellRate,
    },
  }
}

type Rule = ReturnType<typeof haggleRules>['buy']

export function successRate(rule: Rule, successes: number, first: boolean, lastFailed: boolean) {
  const base = baseRates[Math.min(successes, 2)]
  const extra = first ? rule.firstRate : lastFailed ? rule.afterFailRate : 0
  return Math.min(100, base + rule.rateBonus + extra)
}

export interface HagglePlan {
  attempts: number
  fatigue: number
  outcomes: { quota: number, probability: number }[]
}

// 枚举「最多尝试 N 次」。失败占一次机会，基础成功率只随成功次数下降。
// 达标后停止的分支保留原概率，不再消耗疲劳。每个上限都能单独参与路线比较。
export function hagglePlans(rule: Rule): HagglePlan[] {
  const plans: HagglePlan[] = [{ attempts: 0, fatigue: 0, outcomes: [{ quota: 0, probability: 1 }] }]
  if (!rule.target) return plans
  const goal = Math.ceil(Math.min(rule.target, maxQuota) / rule.step)
  const empty = () => Array<number>(goal + 1).fill(0)
  // 下标为已成功次数，两组概率分开保留「上一手失败」的条件。
  let won = empty(), lost = empty()
  won[0] = 1
  let fatigue = 0
  for (let attempts = 1; attempts <= rule.attempts; attempts++) {
    const nextWon = empty(), nextLost = empty()
    nextWon[goal] = won[goal]
    for (let n = 0; n < goal; n++) {
      const live = won[n] + lost[n]
      if (!live) continue
      const hit = (won[n] * successRate(rule, n, attempts === 1, false)
        + lost[n] * successRate(rule, n, false, true)) / 100
      const miss = live - hit
      nextWon[n + 1] += hit
      nextLost[n] += miss
      fatigue += hit * haggleCost + miss * rule.failureCost
    }
    won = nextWon
    lost = nextLost
    const outcomes: HagglePlan['outcomes'] = []
    for (let n = 0; n <= goal; n++) {
      const probability = won[n] + lost[n]
      // 最后一次成功允许超过玩家设置的目标，实际幅度只受游戏 20% 上限限制。
      if (probability > 0) outcomes.push({ quota: Math.min(n * rule.step, maxQuota), probability })
    }
    plans.push({ attempts, fatigue, outcomes })
    if (won[goal] >= 1) break
  }
  return plans
}
