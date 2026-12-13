import { BotConfig } from '../../src/interfaces/player-config'
import {
  createTradeProfile, tradeCities, tradeCityMaster, type TradeProfile,
} from '../../src/interfaces/trade-profile'

// 主线 1-10 后七号自由港的交易所和前往曼德的路线都已开放。
const firstStations = ['修格里城', '七号自由港', '曼德矿场']
// 中档选一组主城及其附属站。共振、额外商品解锁和投资仍由玩家按账号补填。
const regularMasters = new Set([...firstStations, '澄明数据中心', '阿妮塔发射中心'])

// 构建时生成独立档案。表单只读取这些初值，修改和导出均走普通档案流程。
export const tradePresets = {
  beginner: {
    ...createTradeProfile(),
    maxRestock: 3,
    excluded: tradeCities.filter(city => !firstStations.includes(city)),
    tradeLevel: 1,
  },
  regular: {
    ...createTradeProfile(),
    maxLot: 600,
    tradeLevel: 40,
    defaultPrestige: 10,
    excluded: tradeCities.filter(city => !regularMasters.has(tradeCityMaster[city])),
  },
  graduate: {
    ...createTradeProfile(),
    // 和官服公共行情共用配置。只开通商品，不填单品投资或实测货量。
    maxLot: BotConfig.maxLot, maxRestock: BotConfig.onegraph.maxRestock,
    defaultPrestige: Math.max(...Object.values(BotConfig.prestige)),
    maxRoles: true, allUnlocked: true, redTea: BotConfig.events.红茶战争.activated,
    bargainPercent: BotConfig.bargain.bargainPercent, raisePercent: BotConfig.bargain.raisePercent,
    tradeLevel: BotConfig.tradeLevel,
  },
} satisfies Record<string, TradeProfile>
