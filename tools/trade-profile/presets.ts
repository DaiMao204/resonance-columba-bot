import { cityList } from '../../src/data/cicies'
import { graduateProfile } from '../../src/data/graduate-profile'
import { createTradeProfile, tradeCityMaster, type TradeProfile } from '../../src/interfaces/trade-profile'

// 主线 1-10 后七号自由港的交易所和前往曼德的路线都已开放。
const firstStations = ['修格里城', '七号自由港', '曼德矿场']
// 中档选一组主城及其附属站。共振、额外商品解锁和投资仍由玩家按账号补填。
const regularMasters = new Set([...firstStations, '澄明数据中心', '阿妮塔发射中心'])

// 预设只限制常驻站。活动站默认参与，是否开市由行情计算时判断。
export const tradePresets = {
  beginner: {
    ...createTradeProfile(),
    maxRestock: 3,
    excluded: cityList.filter(city => !firstStations.includes(city)),
    tradeLevel: 1,
  },
  regular: {
    ...createTradeProfile(),
    maxLot: 600,
    tradeLevel: 40,
    defaultPrestige: 10,
    excluded: cityList.filter(city => !regularMasters.has(tradeCityMaster[city])),
  },
  graduate: graduateProfile,
} satisfies Record<string, TradeProfile>
