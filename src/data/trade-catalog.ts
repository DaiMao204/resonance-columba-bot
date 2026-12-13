import { cityList } from './cicies'
import { cityattachlist_default, products_default, resonanceskills_default } from './data'
import { PRODUCT_UNLOCK_CONDITIONS } from './products'
import { haggleSkills } from './trade-haggle-skills'
import type { Product } from '../interfaces/product'
import {
  getResonanceSkillBuyMorePercent, getResonanceSkillBuyMoreFlatAmount, getResonanceSkillTaxCutPercent,
} from '../utils/route-page-utils'

// 档案不随活动开关变化，以便休市时仍能编辑、导入和保留武林源的设置。
export const wulinyuan = '武林源'
export const tradeCities = [...cityList, wulinyuan]
export const tradeCityMaster: Record<string, string> = Object.fromEntries(
  tradeCities.map(city => [city, cityattachlist_default[city] ?? city]),
)
export const tradeMasters = [...new Set(Object.values(tradeCityMaster))]
const stationProducts = Object.fromEntries(tradeCities.map(city => [
  city, (products_default as Product[]).filter(p => p.type !== 'Craft' && p.buyLot?.[city] > 0 && p.buyPrices[city] > 0),
]))
export const tradeGoods: Record<string, string[]> = Object.fromEntries(tradeCities.map(city => [
  city, stationProducts[city].map(p => p.name),
]))

// 货量和税率按档位快照读取。仅解锁议价技能时，仍取此前的货量档位。
const cargoRoles = [...new Set([...Object.keys(resonanceskills_default), '波克士'])]
export const tradeCargoTiers: Record<string, number[]> = {}
for (const name of cargoRoles) {
  if (name === '波克士') {
    // HomeSkillFactory 83900156 由 findFatigue 单独计算。
    tradeCargoTiers[name] = [0, 1]
    continue
  }
  const tiers = [0]
  let previous: number[] = []
  for (const resonance of Object.keys(resonanceskills_default[name]).map(Number).sort((a, b) => a - b)) {
    const roles = { [name]: { resonance } }
    // 比较每站每件货的百分比和固定量，避免取整、仓容或当前报价掩盖技能差异。
    const effects = tradeCities.flatMap(city => [
      getResonanceSkillTaxCutPercent(roles, city, resonanceskills_default),
      ...stationProducts[city].flatMap(product => [
        getResonanceSkillBuyMorePercent(roles, product, city, resonanceskills_default),
        getResonanceSkillBuyMoreFlatAmount(roles, product, resonanceskills_default),
      ]),
    ])
    if (effects.some((value, i) => value !== (previous[i] ?? 0))) tiers.push(resonance)
    previous = effects
  }
  if (tiers.length > 1) tradeCargoTiers[name] = tiers
}

// 档案码保留旧乘员，表单只展示会影响跑商的档位。
export const tradeRoles = [...new Set([...cargoRoles, ...Object.keys(haggleSkills)])]
export const tradeRoleTiers: Record<string, number[]> = { ...tradeCargoTiers }
for (const [name, skills] of Object.entries(haggleSkills)) {
  const levels = new Set(tradeCargoTiers[name] ?? [0])
  for (const skill of skills) levels.add(skill.level)
  tradeRoleTiers[name] = [...levels].sort((a, b) => a - b)
}

// 只看个人投资和解锁任务。城市发展度与单纯增加货量的任务不属于个人解锁条件。
// 国服 HomeGoodsQuotationFactory.unlockedQuest：84707788→81003448、84706967→81003151、84707079→81003280。
const questUnlocks = new Set(['塔图站/全合成基础油', '武林源/龙井茶', '武林源/明前龙井'])
export const tradeUnlockGoods = tradeCities.flatMap(city => tradeGoods[city]
  .filter(name => PRODUCT_UNLOCK_CONDITIONS[tradeCityMaster[city]]?.[name]?.invest > 0
    || questUnlocks.has(city + '/' + name))
  .map(name => city + '/' + name))
