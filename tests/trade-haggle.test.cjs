const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: 'export * from "./utils/trade-haggle"; export * from "./interfaces/trade-profile"',
    resolveDir: path.resolve(__dirname, '../src'), loader: 'ts',
  },
  platform: 'node', bundle: true, write: false, format: 'cjs',
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'require', source)(entry, require)
const { createTradeProfile, haggleRules, hagglePlans, successRate } = entry.exports
const rules = (overrides, city = '修格里城') => haggleRules({ ...createTradeProfile(), ...overrides }, city)
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-10, x + ' vs ' + y)

test('失败占次数，但成功率按成功次数降档，两次机会的成败分布可手算', () => {
  const { buy, sell } = rules({})
  assert.deepEqual([buy.step, sell.step], [31, 21])
  const plans = hagglePlans(buy)
  assert.deepEqual(plans.map(p => p.attempts), [0, 1, 2])
  const two = plans[2]
  assert.deepEqual(two.outcomes.map(o => o.quota), [0, 31, 62])
  close(two.outcomes[0].probability, 0.33 * 0.33)
  close(two.outcomes[1].probability, 0.67 * 0.43 + 0.33 * 0.67)
  close(two.outcomes[2].probability, 0.67 * 0.57)
  close(two.fatigue, 16)
  assert.deepEqual([0, 1, 2, 3].map(n => successRate(buy, n, false, false)), [67, 57, 47, 47])
})

test('提前达标不再花疲劳，允许超过目标，只在实际幅度 20% 时截断', () => {
  const { buy, sell } = rules({ bargainPercent: 3, raisePercent: 0 })
  assert.equal(hagglePlans(sell).length, 1)
  const two = hagglePlans(buy)[2]
  assert.deepEqual(two.outcomes.map(o => o.quota), [0, 31])
  close(two.outcomes[1].probability, 1 - 0.33 ** 2)
  close(two.fatigue, 8 + 0.33 * 8)
  const capped = hagglePlans(rules({ tradeLevel: 80 }).buy)[2]
  assert.deepEqual(capped.outcomes.map(o => o.quota), [0, 110, 200])
})

test('首次和上一手失败的加成互斥，失败减耗只扣在失败分支上', () => {
  const { buy } = rules({ roles: { 霖: 5, 卡莲: 1, 莉薇娅: 4 } })
  assert.equal(buy.attempts, 3)
  assert.equal(successRate(buy, 0, true, false), 70)
  assert.equal(successRate(buy, 0, false, true), 69)
  const plans = hagglePlans(buy)
  close(plans[1].fatigue, 0.70 * 8 + 0.30 * 7)
  close(plans[2].fatigue, 7.70 + 7 + 0.70 * 0.57 + 0.30 * 0.69)
  close(plans[3].outcomes[0].probability, 0.30 * 0.31 ** 2)
})

test('主城和附属站共享声望，塔图站无声望加成，满共振也有次数上限', () => {
  const p = { defaultPrestige: 20, tradeLevel: 80, maxRoles: true }
  const { buy, sell } = rules(p)
  assert.deepEqual([buy.step, sell.step, buy.attempts, sell.attempts, buy.failureCost], [130, 115, 8, 8, 5])
  assert.deepEqual([buy, sell].map(r => successRate(r, 0, true, false)), [89, 91])
  for (const [level, b, s] of [[0, 2, 2], [2, 3, 2], [3, 3, 3], [5, 4, 3], [6, 4, 4], [9, 5, 4], [10, 5, 5]]) {
    const station = rules({ defaultPrestige: 20, prestige: { 修格里城: level } }, '铁盟哨站')
    assert.deepEqual([station.buy.attempts, station.sell.attempts, station.sell.rateBonus], [b, s, level / 2])
  }
  assert.deepEqual(rules(p, '塔图站'), rules({ ...p, defaultPrestige: 0 }))
})
