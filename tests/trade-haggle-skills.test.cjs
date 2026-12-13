const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: `
      export { haggleBonuses, haggleSkills } from './trade-haggle-skills'
      export { tradeCargoTiers, tradeRoleTiers } from './trade-catalog'
    `,
    resolveDir: path.resolve(__dirname, '../src/data'), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text
const entry = { exports: {} }
new Function('module', 'require', source)(entry, require)
const { haggleBonuses, haggleSkills, tradeCargoTiers, tradeRoleTiers } = entry.exports
const bonus = (roles, maxRoles = false) => haggleBonuses({ roles, maxRoles })
const zero = {
  buyStep: 0, sellStep: 0, buyRate: 0, sellRate: 0, buyCount: 0, sellCount: 0,
  firstRate: 0, afterFailRate: 0, failDiscount: 0,
}

test('26 名图鉴乘员提供议价加成，满振档可对单个乘员单独设为 0 振', () => {
  assert.equal(Object.keys(haggleSkills).length, 26)
  assert.deepEqual(bonus({}), zero)
  const full = {
    buyStep: 20, sellStep: 15, buyRate: 7, sellRate: 9, buyCount: 3, sellCount: 3,
    firstRate: 5, afterFailRate: 10, failDiscount: 3,
  }
  assert.deepEqual(bonus({}, true), full)
  assert.deepEqual(bonus({ 莉薇娅: 0, 约书亚: 2 }, true), {
    ...full, buyStep: 15, sellStep: 13, sellRate: 8, failDiscount: 2,
  })
  assert.deepEqual(bonus({ '伊洛娜·暮光': 5, '马吉拉·星仪': 5 }), zero)
})

test('达到新共振后保留原增量，首次和失败后的成功率分别计算', () => {
  assert.deepEqual(bonus({ 卡塔斯: 3, 马吉拉: 4 }), { ...zero, buyStep: 3, sellStep: 3, sellCount: 1 })
  assert.deepEqual(bonus({ 卡塔斯: 5, 马吉拉: 5 }), { ...zero, buyStep: 5, sellStep: 5, buyCount: 1, sellCount: 1 })
  assert.deepEqual(bonus({ 霖: 4, 嘉尔: 4 }), { ...zero, firstRate: 2, afterFailRate: 2, buyCount: 1 })
  assert.deepEqual(bonus({ 霖: 5, 嘉尔: 5 }), { ...zero, firstRate: 3, afterFailRate: 3, buyCount: 1 })
  assert.deepEqual(bonus({ 莉薇娅: 4, 闻笙: 1, 阿尔喀娜: 4 }), { ...zero, buyStep: 3, failDiscount: 3 })
})

test('议价档和货量档分开保存，另计武林源的蓝鹊儿和美琪', () => {
  assert.equal(Object.keys(tradeCargoTiers).length, 66)
  assert.equal(Object.keys(tradeRoleTiers).length, 84)
  assert.deepEqual(tradeCargoTiers.蓝鹊儿, [0, 1, 4, 5])
  assert.deepEqual(tradeCargoTiers.美琪, [0, 4])
  assert.deepEqual(tradeCargoTiers.奈弥, [0, 1, 5])
  assert.deepEqual(tradeRoleTiers.奈弥, [0, 1, 4, 5])
  assert.deepEqual(tradeCargoTiers.嘉尔, [0, 4])
  assert.deepEqual(tradeRoleTiers.嘉尔, [0, 1, 4, 5])
  assert.equal(tradeCargoTiers.卡塔斯, undefined)
})
