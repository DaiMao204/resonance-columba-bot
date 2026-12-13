import { cityList } from '../../src/data/cicies'
import { graduateProfile } from '../../src/data/graduate-profile'
import { createTradeProfile, tradeCityMaster, type TradeProfile } from '../../src/interfaces/trade-profile'

const regularMasters = new Set(['修格里城', '七号自由港', '曼德矿场', '澄明数据中心', '阿妮塔发射中心'])
const regularStations = new Set(cityList.filter(city => regularMasters.has(tradeCityMaster[city])))
// 按站点排除战备工厂，保留它所属的澄明数据中心。
const beginnerStations = new Set(regularStations)
beginnerStations.delete('阿妮塔发射中心')
beginnerStations.delete('阿妮塔战备工厂')

// 国服 BookFactory 80900001 → UnitFactory.quality、talentList。档案记录实际满振，
// 页面和算路再取最高有效档位，例如波克士（10000408）4 振时仍用 1 振的行车加成。
const regularRoles: TradeProfile['roles'] = {
  波克士: 4,
  // 三星
  朱利安: 4, 狮鬃: 4, 雷火: 4, 艾略特: 4, 静流: 4, 卡莲: 4, 山岚: 4, 金子小姐: 4, 阿尔喀娜: 4, 跳鼠: 4,
  // 四星
  魇: 5, 塞西尔: 5, 黛丝莉: 5, 菲妮娅: 5, 瓦伦汀: 5, 叶珏: 5, 奈弥: 5, 伊尔: 5,
  甘雅: 5, 海因里希: 5, 莉薇娅: 5, 苍叶: 5, 霖: 5, 宵月: 5, '冯·里奈': 5,
}

// 预设只限制常驻站。活动站默认参与，是否开市由行情计算时判断。
export const tradePresets = {
  beginner: {
    ...createTradeProfile(),
    maxRestock: 3,
    excluded: cityList.filter(city => !beginnerStations.has(city)),
    tradeLevel: 1,
  },
  regular: {
    ...createTradeProfile(),
    maxLot: 600,
    tradeLevel: 50,
    defaultPrestige: 10,
    roles: regularRoles,
    allUnlocked: true,
    redTea: true,
    excluded: cityList.filter(city => !regularStations.has(city)),
  },
  graduate: graduateProfile,
} satisfies Record<string, TradeProfile>
