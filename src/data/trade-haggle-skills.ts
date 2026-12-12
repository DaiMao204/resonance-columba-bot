// 单次幅度按千分数、成功率按百分点、次数和减免疲劳按整数记录。
const zeroBonuses = {
  buyStep: 0, sellStep: 0, buyRate: 0, sellRate: 0, buyCount: 0, sellCount: 0,
  firstRate: 0, afterFailRate: 0, failDiscount: 0,
}
type HaggleSkill = { level: number } & Partial<typeof zeroBonuses>

// 国服 BookFactory 80900001 → UnitFactory.homeSkillList → HomeSkillFactory.param。
// 每项都是达到该振时新增的效果。只算乘员共振，皮肤、道具和饮品的加成另计。
export const haggleSkills: Record<string, HaggleSkill[]> = {
  卡塔斯: [{ level: 1, buyStep: 3 }, { level: 4, buyCount: 1 }, { level: 5, buyStep: 2 }],
  约书亚: [{ level: 1, sellStep: 3 }, { level: 4, sellRate: 1 }, { level: 5, sellStep: 2 }],
  奈弥: [{ level: 4, buyRate: 1 }],
  马吉拉: [{ level: 1, sellStep: 3 }, { level: 4, sellCount: 1 }, { level: 5, sellStep: 2 }],
  莉薇娅: [{ level: 1, buyStep: 3 }, { level: 4, failDiscount: 1 }, { level: 5, buyStep: 2 }],
  黛丝莉: [{ level: 1, buyRate: 1 }],
  夏洛蒂: [{ level: 4, buyRate: 1 }, { level: 5, buyRate: 1 }],
  苍叶: [{ level: 1, sellCount: 1 }],
  那由他: [{ level: 1, sellCount: 1 }],
  索玛: [{ level: 1, buyStep: 3 }, { level: 5, buyStep: 2 }],
  霖: [{ level: 1, buyCount: 1 }, { level: 4, firstRate: 2 }, { level: 5, firstRate: 1 }],
  宵月: [{ level: 1, buyCount: 1 }],
  伊洛娜: [{ level: 1, firstRate: 2 }, { level: 4, sellRate: 1 }, { level: 5, sellRate: 1 }],
  阿尔喀娜: [{ level: 4, failDiscount: 1 }],
  卡莲: [{ level: 1, afterFailRate: 2 }],
  苔妮: [{ level: 4, sellRate: 1 }],
  瑞瓦: [{ level: 4, sellRate: 1 }, { level: 5, sellRate: 1 }],
  安菲娅: [{ level: 4, afterFailRate: 2 }],
  闻笙: [{ level: 1, failDiscount: 1 }],
  '冯·里奈': [{ level: 1, sellRate: 1 }, { level: 5, sellRate: 1 }],
  跳鼠: [{ level: 4, buyRate: 1 }],
  薇尔岚: [{ level: 1, afterFailRate: 2 }, { level: 5, afterFailRate: 1 }],
  乌刹娜: [{ level: 4, buyRate: 1 }],
  嘉尔: [{ level: 1, afterFailRate: 2 }, { level: 5, afterFailRate: 1 }],
  赫卡蒂: [{ level: 1, buyStep: 3 }, { level: 4, buyRate: 1 }, { level: 5, buyStep: 2 }],
  蒂丝塔尔: [{ level: 1, sellStep: 3 }, { level: 4, sellRate: 1 }, { level: 5, sellStep: 2 }],
}

const bonusKeys = Object.keys(zeroBonuses) as (keyof typeof zeroBonuses)[]
export function haggleBonuses(profile: { maxRoles: boolean, roles: Record<string, number> }) {
  const total = { ...zeroBonuses }
  for (const [name, skills] of Object.entries(haggleSkills)) {
    const level = profile.roles[name] ?? (profile.maxRoles ? 5 : 0)
    for (const skill of skills) {
      if (skill.level > level) continue
      for (const key of bonusKeys) total[key] += skill[key] ?? 0
    }
  }
  return total
}
