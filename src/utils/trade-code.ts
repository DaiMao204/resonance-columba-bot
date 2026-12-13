import {
  createTradeProfile, tradeCities, tradeGoods, tradeInvestment, tradeMasters, tradeRoles, tradeUnlockGoods,
  wulinyuanUpgrades, type TradeProfile, type WulinyuanUpgrade,
} from '../interfaces/trade-profile'

const ranges = {
  maxLot: [1, 9999], maxRestock: [0, 10], defaultPrestige: [0, 20],
  // R1 和数据库保留旧范围，以免旧档无法打开。新输入和路线计算按国服铁盟币上限处理。
  globalBonus: [0, 60], bargainPercent: [0, 20], raisePercent: [0, 20],
  tradeLevel: [1, 80],
}
const headerFields = Object.keys(ranges) as (keyof typeof ranges)[]
const switches = ['maxRoles', 'allUnlocked', 'redTea'] as const
// R1 扩展区使用固定顺序，不能随表单字段的排列变化。
const upgradeFields: WulinyuanUpgrade[] = ['tax', 'bonus', 'longjing', 'mingqian', 'class1', 'class2', 'class3', 'class4', 'class5']
const wulinyuanFlag = 0x20
const tradeLevelFlag = 0x40
const tenthsFlag = 0x80
const knownFlags = ((1 << switches.length) - 1) | wulinyuanFlag | tradeLevelFlag | tenthsFlag
const goods = tradeCities.flatMap(city => tradeGoods[city].map(name => city + '/' + name))
const groups = [
  ['prestige', tradeMasters, 0, 20],
  ['roles', tradeRoles, 0, 5],
  ['unlocked', goods, 0, 1],
  ['buyLots', goods, 1, 9999],
  ['investments', goods, 0, tradeInvestment.maxLevel],
  ['excluded', tradeCities, 1, 1],
] as const
const invalid = () => new Error('档案码无效，可能是版本不兼容。试试重新复制整条指令或者重新导出。')
const fieldNames: Record<keyof typeof ranges, string> = {
  maxLot: '货仓容量', maxRestock: '往返用书上限', defaultPrestige: '默认声望', globalBonus: '全交易所进货量提升',
  bargainPercent: '砍价目标', raisePercent: '抬价目标', tradeLevel: '贸易等级',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

function checkInteger(value: unknown, min: number, max: number, field: string) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(field + '只能填 ' + min + ' 到 ' + max + ' 之间的整数。')
  }
}

export function validateTradeProfile(input: unknown): TradeProfile {
  if (!isRecord(input)) throw invalid()
  // 旧数据库记录和旧 R1 都存了两项固定疲劳。只迁移完整旧档，不为残缺的新档补字段。
  const legacy = !Object.hasOwn(input, 'tradeLevel')
  let value = input
  if (legacy) {
    const { bargainFatigue, raiseFatigue, ...rest } = input
    checkInteger(bargainFatigue, 0, 100, '旧档砍价疲劳')
    checkInteger(raiseFatigue, 0, 100, '旧档抬价疲劳')
    value = { ...rest, tradeLevel: 1 }
  }
  const defaults = createTradeProfile()
  if (Object.keys(value).some(key => key !== 'wulinyuan' && !Object.hasOwn(defaults, key))) throw invalid()
  for (const key of headerFields) {
    const [min, max] = ranges[key]
    const field = fieldNames[key]
    const v = value[key]
    if (key === 'bargainPercent' || key === 'raisePercent') {
      const limit = legacy ? 100 : max
      if (typeof v !== 'number' || !Number.isInteger(v * 10) || v < min || v > limit) {
        throw new Error(field + '只能填 ' + min + ' 到 ' + limit + '，最多保留一位小数。')
      }
      if (legacy) value[key] = Math.min(v, max)
    } else checkInteger(v, min, max, field)
  }
  for (const key of switches) if (typeof value[key] !== 'boolean') throw invalid()
  for (const [key, names, min, max] of groups) {
    const group = value[key]
    if (key === 'excluded') {
      if (!Array.isArray(group) || group.some(city => !names.includes(city)) || new Set(group).size !== group.length) throw invalid()
      continue
    }
    if (!isRecord(group)) throw invalid()
    for (const [name, v] of Object.entries(group)) {
      if (!names.includes(name)) throw new Error('档案里有无法识别的城市、商品或乘员。检查配置页和机器人版本。')
      if (key === 'unlocked') {
        if (typeof v !== 'boolean') throw invalid()
      } else checkInteger(v, min, max, name)
    }
  }
  // 旧版 R1 和数据库可能给常驻商品也写了解锁标记。先校验完整字典，再只保留个人解锁项。
  const profile = value as unknown as TradeProfile
  const unlocked = Object.fromEntries(Object.entries(profile.unlocked).filter(([key]) => tradeUnlockGoods.includes(key)))
  const result = { ...profile, unlocked }
  if (Object.hasOwn(profile, 'wulinyuan')) {
    const upgrades = profile.wulinyuan
    if (legacy || !isRecord(upgrades)) throw invalid()
    delete result.wulinyuan
    for (const key of Object.keys(upgrades) as WulinyuanUpgrade[]) {
      if (!Object.hasOwn(wulinyuanUpgrades, key)) throw invalid()
      const { label, max } = wulinyuanUpgrades[key]
      const level = upgrades[key]
      checkInteger(level, 0, max, label)
      if (level) (result.wulinyuan ??= {})[key] = level
    }
  }
  return result
}

// 名称的稳定标识不依赖表的排列顺序。末尾校验用于发现复制错误，不是身份验证。
function hash(numbers: Iterable<number>): number {
  let result = 2166136261
  for (const n of numbers) result = Math.imul(result ^ n, 16777619)
  return result >>> 0
}

function nameId(name: string) {
  return hash(Array.from(name, ch => ch.codePointAt(0)!))
}

const catalogs = groups.map(([, names]) => {
  const result = new Map<number, string>()
  for (const name of names) {
    const id = nameId(name)
    if (result.has(id) && result.get(id) !== name) throw new Error('跑商档案字典标识冲突')
    result.set(id, name)
  }
  return result
})

function toBase64(bytes: number[]) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// R1：固定数值、开关位、六组稀疏覆盖项、可选武林源加成、校验值。只编码跑商字段，不含 QQ 或游戏 UID。
export function encodeTradeCode(value: TradeProfile): string {
  const profile = validateTradeProfile(value)
  const bytes: number[] = []
  function put(n: number, size: number) {
    for (let i = 0; i < size; i++) { bytes.push(n & 255); n >>>= 8 }
  }
  // 原两个固定疲劳字节改为贸易等级和保留位，开关与后续数据的偏移不变。
  for (const key of headerFields) put(Math.trunc(profile[key]), key === 'maxLot' ? 2 : 1)
  put(0, 1)
  // 仅带小数时设置高位并追加一字节，低四位为砍价十分位，高四位为抬价十分位。
  const tenths = (profile.bargainPercent * 10 % 10) | ((profile.raisePercent * 10 % 10) << 4)
  const flags = switches.reduce((bits, key, i) => bits | (Number(profile[key]) << i), 0)
  put(flags | tradeLevelFlag | (tenths ? tenthsFlag : 0) | (profile.wulinyuan ? wulinyuanFlag : 0), 1)
  if (tenths) put(tenths, 1)
  for (const [key] of groups) {
    const values = key === 'excluded' ? Object.fromEntries(profile.excluded.map(city => [city, 1])) : profile[key]
    const entries = Object.entries(values)
    put(entries.length, 2)
    for (const [name, value] of entries) {
      put(nameId(name), 4)
      put(Number(value), key === 'buyLots' ? 2 : 1)
    }
  }
  if (profile.wulinyuan) {
    for (const key of upgradeFields) put(profile.wulinyuan[key] ?? 0, 1)
  }
  put(hash(bytes), 4)
  return 'R1.' + toBase64(bytes)
}

export function decodeTradeCode(code: string): TradeProfile {
  if (code.length > 8192 || !/^R1\.[\w-]+$/.test(code)) throw invalid()
  let bytes: number[]
  try { bytes = Array.from(atob(code.slice(3).replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0)) }
  catch { throw invalid() }
  if (toBase64(bytes) !== code.slice(3)) throw invalid()
  let offset = 0
  function read(size: number) {
    if (offset + size > bytes.length) throw invalid()
    let n = 0
    for (let i = 0; i < size; i++) n |= bytes[offset++] << (i * 8)
    return n >>> 0
  }
  const profile = createTradeProfile()
  for (const key of headerFields) profile[key] = read(key === 'maxLot' ? 2 : 1)
  const reserved = read(1)
  const flags = read(1)
  if (flags & ~knownFlags) throw invalid()
  if ((flags & tradeLevelFlag) && reserved !== 0) throw invalid()
  switches.forEach((key, i) => { profile[key] = !!(flags & (1 << i)) })
  if (flags & tenthsFlag) {
    const tenths = read(1)
    const bargain = tenths & 0x0f
    const raise = tenths >>> 4
    if (!tenths || bargain > 9 || raise > 9) throw invalid()
    profile.bargainPercent = (profile.bargainPercent * 10 + bargain) / 10
    profile.raisePercent = (profile.raisePercent * 10 + raise) / 10
  }
  groups.forEach(([key], i) => {
    const count = read(2)
    if (count > catalogs[i].size) throw invalid()
    for (let j = 0; j < count; j++) {
      const name = catalogs[i].get(read(4))
      const value = read(key === 'buyLots' ? 2 : 1)
      if (!name) throw invalid()
      if (key === 'excluded') {
        if (value !== 1) throw invalid()
        profile.excluded.push(name)
      } else {
        if (Object.hasOwn(profile[key], name)) throw invalid()
        if (key === 'unlocked') {
          if (value > 1) throw invalid()
          profile[key][name] = !!value
        } else profile[key][name] = value
      }
    }
  })
  if (flags & wulinyuanFlag) {
    for (const key of upgradeFields) {
      const level = read(1)
      if (level) (profile.wulinyuan ??= {})[key] = level
    }
    if (!profile.wulinyuan) throw invalid()
  }
  if (offset + 4 !== bytes.length || hash(bytes.slice(0, offset)) !== read(4)) throw invalid()
  if (!(flags & tradeLevelFlag)) {
    const { tradeLevel: bargainFatigue, ...legacy } = profile
    return validateTradeProfile({ ...legacy, bargainFatigue, raiseFatigue: reserved })
  }
  return validateTradeProfile(profile)
}

// 档案只放在 # 后面。保留自定义配置页原有的查询参数和锚点。
const linkKey = 'profile='

export function splitTradeLink(address: string) {
  const url = new URL(address)
  const fields = url.hash.slice(1).split('&')
  const profiles = fields.filter(field => field.startsWith(linkKey))
  if (!profiles.length) return { url, code: undefined }
  url.hash = fields.filter(field => !field.startsWith(linkKey)).join('&')
  // 重复或空的档案参数交给解码器拒绝，不猜测用户想载入哪份档案。
  return { url, code: profiles.length === 1 ? profiles[0].slice(linkKey.length) : '' }
}

export function tradeProfileLink(address: string, profile: TradeProfile) {
  const { url } = splitTradeLink(address)
  url.hash = (url.hash ? url.hash + '&' : '') + linkKey + encodeTradeCode(profile)
  return url.href
}
