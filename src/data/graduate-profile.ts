import { BotConfig } from '../interfaces/player-config'
import { createTradeProfile, type TradeProfile } from '../interfaces/trade-profile'

// 国服公共双城和网页「毕业玩家」共用。投资和实测货量留空，议价疲劳按尝试结果计算。
export const graduateProfile: TradeProfile = {
  ...createTradeProfile(),
  maxLot: BotConfig.maxLot, maxRestock: BotConfig.onegraph.maxRestock,
  defaultPrestige: Math.max(...Object.values(BotConfig.prestige)),
  maxRoles: true, allUnlocked: true, redTea: BotConfig.events.红茶战争.activated,
  bargainPercent: BotConfig.bargain.bargainPercent, raisePercent: BotConfig.bargain.raisePercent,
  tradeLevel: BotConfig.tradeLevel,
}
