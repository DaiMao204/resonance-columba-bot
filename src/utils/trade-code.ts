import {
  createTradeProfile, tradeCities, tradeGoods, tradeMasters, tradeRoles,
  type TradeProfile,
} from '../interfaces/trade-profile'

const ranges = {
  maxLot: [1, 9999], maxRestock: [0, 10], defaultPrestige: [1, 20],
  globalBonus: [0, 60], bargainPercent: [0, 100], raisePercent: [0, 100],
  bargainFatigue: [0, 100], raiseFatigue: [0, 100],
}
const switches = ['maxRoles', 'allUnlocked', 'redTea'] as const
const goods = tradeCities.flatMap(city => tradeGoods[city].map(name => city + '/' + name))
const groups = [
  ['prestige', tradeMasters, 1, 20],
  ['roles', tradeRoles, 0, 5],
  ['unlocked', goods, 0, 1],
  ['buyLots', goods, 1, 9999],
  ['investments', goods, 0, 20],
  ['excluded', tradeCities, 1, 1],
] as const
const invalid = () => new Error('档案码可能没复制全，或版本不兼容。试试重新复制整条指令，还是不行就重新导出。')
const fieldNames: Record<keyof typeof ranges, string> = {
  maxLot: '货仓容量', maxRestock: '往返用书上限', defaultPrestige: '默认声望', globalBonus: '全局加购',
  bargainPercent: '砍价幅度', raisePercent: '抬价幅度', bargainFatigue: '砍价疲劳', raiseFatigue: '抬价疲劳',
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

export function validateTradeProfile(value: unknown): TradeProfile {
  const defaults = createTradeProfile()
  if (!isRecord(value) || Object.keys(value).some(key => !Object.hasOwn(defaults, key))) throw invalid()
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max] = ranges[key]
    checkInteger(value[key], min, max, fieldNames[key])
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
      if (!names.includes(name)) throw new Error('档案里有当前版本认不出的城市、商品或乘员。检查一下配置页和机器人的版本。')
      if (key === 'unlocked') {
        if (typeof v !== 'boolean') throw invalid()
      } else checkInteger(v, min, max, name)
    }
  }
  return value as unknown as TradeProfile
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

// R1：固定数值、开关位、六组稀疏覆盖项、校验值。只编码跑商字段，不含 QQ 或游戏 UID。
export function encodeTradeCode(profile: TradeProfile): string {
  validateTradeProfile(profile)
  const bytes: number[] = []
  function put(n: number, size: number) {
    for (let i = 0; i < size; i++) { bytes.push(n & 255); n >>>= 8 }
  }
  for (const key of Object.keys(ranges)) put(profile[key], key === 'maxLot' ? 2 : 1)
  put(switches.reduce((bits, key, i) => bits | (Number(profile[key]) << i), 0), 1)
  for (const [key] of groups) {
    const values = key === 'excluded' ? Object.fromEntries(profile.excluded.map(city => [city, 1])) : profile[key]
    const entries = Object.entries(values)
    put(entries.length, 2)
    for (const [name, value] of entries) {
      put(nameId(name), 4)
      put(Number(value), key === 'buyLots' ? 2 : 1)
    }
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
  for (const key of Object.keys(ranges)) profile[key] = read(key === 'maxLot' ? 2 : 1)
  const flags = read(1)
  if (flags >= 1 << switches.length) throw invalid()
  switches.forEach((key, i) => { profile[key] = !!(flags & (1 << i)) })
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
  if (offset + 4 !== bytes.length || hash(bytes.slice(0, offset)) !== read(4)) throw invalid()
  return validateTradeProfile(profile)
}
