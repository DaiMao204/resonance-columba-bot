const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

function bundle(file, external = []) {
  return buildSync({
    entryPoints: [path.resolve(__dirname, '../src', file)], external,
    platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent',
  }).outputFiles[0].text
}

function load(source, resolve) {
  const mod = { exports: {} }
  new Function('module', 'require', source)(mod, resolve)
  return mod.exports
}

// Re-initialize the real codec against different catalogs without changing the source files.
const profile = load(bundle('interfaces/trade-profile.ts'), require)
const source = bundle('utils/trade-code.ts', ['../interfaces/trade-profile'])
const codec = catalog => load(source, id => {
  assert.equal(id, '../interfaces/trade-profile')
  return catalog
})
const { createTradeProfile: fresh, tradeMasters, tradeCities, tradeRoles, tradeGoods, tradeUnlockGoods } = profile
const { encodeTradeCode: encode, decodeTradeCode: decode, validateTradeProfile: validate, splitTradeLink, tradeProfileLink } = codec(profile)
const goods = tradeCities.flatMap(city => tradeGoods[city].map(name => city + '/' + name))
const legacyR1 = 'R1.4QAGAAAUFBQUAAAAAAAAAAAAAAAAAAJFWZc'
const previousR1 = 'R1.4QAGAAAUFAEAQAAAAAAAAAAAAAAAAI1PrUc'
const defaultsR1 = 'R1.LAEGAAAUFAEAQAAAAAAAAAAAAAAAAPvlKjk'
const table = (keys, value) => Object.fromEntries(keys.map((key, i) => [key, value(i)]))
function fullProfile() {
  return {
    maxLot: 9999, maxRestock: 0, defaultPrestige: 20,
    maxRoles: true, redTea: true, allUnlocked: true,
    globalBonus: 60, bargainPercent: 0, raisePercent: 20, tradeLevel: 80,
    prestige: table(tradeMasters, i => i % 20 + 1), roles: table(tradeRoles, i => i % 6),
    excluded: [...tradeCities], unlocked: table(tradeUnlockGoods, i => i % 2 === 0),
    investments: table(goods, i => i % 21), buyLots: table(goods, i => 9999 - i),
  }
}

test('新档案默认 300 仓、声望 0 级、往返最多 6 本，旧 R1 保留原值', () => {
  const p = fresh()
  assert.equal(p.maxLot, 300)
  assert.equal(p.maxRestock, 6)
  assert.equal(p.defaultPrestige, 0)
  assert.equal(p.tradeLevel, 1)
  for (const code of [legacyR1, previousR1]) assert.deepEqual(decode(code), { ...p, maxLot: 225 })
  assert.deepEqual(decode('R1.WAIDCgAUFBQUAAAAAAAAAAAAAAAAAMozrbs'), { ...p, maxLot: 600, maxRestock: 3, defaultPrestige: 10 })
  assert.deepEqual(decode('R1.WAIGCgAUFBQUAAAAAAAAAAAAAAAAAGu_L-E'), { ...p, maxLot: 600, defaultPrestige: 10 })
  assert.deepEqual(decode('R1.WAIGAAAUFBQUAAAAAAAAAAAAAAAAAFlLGik'), { ...p, maxLot: 600 })
  assert.equal(encode(p), defaultsR1)
  assert.deepEqual(decode(defaultsR1), p)
  p.roles.朱利安 = 3
  p.excluded.push('海角城')
  assert.deepEqual(decode(defaultsR1), fresh())
  assert.deepEqual(fresh().roles, {})
  assert.deepEqual(fresh().excluded, [])
})

test('旧数据库和链接迁移为贸易 1 级，去掉两项疲劳，仅对合法旧幅度截到 20%', () => {
  const { tradeLevel, ...base } = fresh()
  const old = Object.freeze({ ...base, bargainPercent: 20.1, raisePercent: 99.8, bargainFatigue: 10, raiseFatigue: 20 })
  const url = 'https://example.invalid/cn/trade-profile.html#profile=R1.4QAGAAAUYwoUgIEAAAAAAAAAAAAAAAA2V2sY'
  const migrated = validate(old)
  assert.deepEqual(migrated, fresh())
  assert.deepEqual(decode(splitTradeLink(url).code), { ...migrated, maxLot: 225 })
  assert.equal(encode(migrated), defaultsR1)
  assert.deepEqual(decode('R1.4QAGAAADAggIgBEAAAAAAAAAAAAAAAC0eZF4'), { ...fresh(), maxLot: 225, bargainPercent: 3.1, raisePercent: 2.1 })
  assert.deepEqual(decode('R1.4QAGAABkAGQAAAAAAAAAAAAAAAAAAEKebcY'), { ...fresh(), maxLot: 225, raisePercent: 0 })
  assert.deepEqual(validate({ ...old, bargainPercent: 12.3, raisePercent: 0 }), { ...fresh(), bargainPercent: 12.3, raisePercent: 0 })
  for (const bad of [
    base, { ...base, bargainFatigue: 8 }, { ...base, raiseFatigue: 8 }, { ...old, tradeLevel },
    { ...old, bargainFatigue: 101 }, { ...old, raiseFatigue: -1 }, { ...old, bargainFatigue: 2.5 },
    { ...old, bargainPercent: 100.1 }, { ...old, raisePercent: 22.11 }, { ...old, bargainPercent: '33' },
    { ...old, raisePercent: -1 }, { ...old, tradeLevel: undefined }, { ...old, uid: 123 },
  ]) assert.throws(() => validate(bad))
})

test('旧 R1 和数据库档案只移除常驻商品的解锁标记，保留货量、投资和其他商品的锁定状态', () => {
  const oldCode = 'R1.WAIDCgAUFBQUAAAAAAADAF7bjXgAOmj7ggFX0e_CAAEAXtuNeHsAAQBe2414AwAAKGk0OQ'
  const old = {
    ...fresh(), maxLot: 600, maxRestock: 3, defaultPrestige: 10,
    unlocked: { '修格里城/红茶': false, '七号自由港/啤酒': true, '修格里城/发动机': false },
    investments: { '修格里城/红茶': 3 }, buyLots: { '修格里城/红茶': 123 },
  }
  const expected = { ...old, unlocked: { '修格里城/发动机': false } }
  assert.deepEqual(decode(oldCode), expected)
  assert.deepEqual(validate(old), expected)
  assert.equal(encode(old), encode(expected))
  assert.equal(old.unlocked['修格里城/红茶'], false)
})

test('R1 保持固定字节偏移，只为带小数的目标追加一个字节', () => {
  const bytes = code => Buffer.from(code.slice(3), 'base64url')
  for (const [bargainPercent, raisePercent, tenths] of [
    [3.1, 2.1, 0x11], [0.1, 20, 0x01], [20, 0.9, 0x90], [19.9, 19.8, 0x89], [0, 20, 0],
  ]) {
    for (const base of [fresh(), fullProfile()]) {
      const p = { ...base, bargainPercent, raisePercent }
      const code = encode(p)
      const raw = bytes(code)
      const old = bytes(encode(base))
      assert.equal(raw[7], base.tradeLevel)
      assert.equal(raw[8], 0)
      assert.equal(raw[9] & 0x40, 0x40)
      assert.equal(raw.length, old.length + (tenths ? 1 : 0))
      assert.equal(raw[9], old[9] | (tenths ? 0x80 : 0))
      if (tenths) assert.equal(raw[10], tenths)
      const decoded = decode(code)
      assert.deepEqual(decoded, p)
      assert.equal(encode(decoded), code)
    }
  }
})

test('配置链接只使用片段，完整档案可读回，旧档案参数会被替换', () => {
  const base = 'https://example.invalid/cn/trade-profile.html?lang=zh#settings'
  const link = tradeProfileLink(base + '&profile=R1.old', fullProfile())
  assert.equal(link.split('#')[0], base.split('#')[0])
  assert.equal(link.split('&profile=').length, 2)
  const { url, code } = splitTradeLink(link)
  assert.equal(url.href, base)
  assert.deepEqual(decode(code), fullProfile())
  assert.equal(splitTradeLink(base).code, undefined)
  for (const broken of [base + '&profile=', link + '&profile=' + defaultsR1, link.slice(0, -1)]) {
    assert.throws(() => decode(splitTradeLink(broken).code))
  }
})

test('R1 preserves explicit zero, locked goods, per-station stock and independent flags', () => {
  const p = {
    ...fresh(), maxLot: 1, maxRestock: 10, defaultPrestige: 1, tradeLevel: 43,
    prestige: { 修格里城: 20, 七号自由港: 0 }, roles: { 朱利安: 3, 波克士: 5, 露比: 0 },
    unlocked: { '修格里城/发动机': false, '修格里城/汽配零件': true },
    investments: { '修格里城/红茶': 0, '铁盟哨站/弹丸加速装置': 20 },
    buyLots: { '修格里城/弹丸加速装置': 1, '铁盟哨站/弹丸加速装置': 9999 },
    excluded: ['海角城', '汇流塔'],
  }
  for (let bits = 0; bits < 8; bits++) {
    const data = { ...p, maxRoles: !!(bits & 1), allUnlocked: !!(bits & 2), redTea: !!(bits & 4) }
    const before = JSON.parse(JSON.stringify(data))
    const code = encode(data)
    assert.match(code, /^R1\.[A-Za-z0-9_-]+$/)
    assert.deepEqual(data, before)
    assert.deepEqual(decode(code), before)
    assert.equal(encode(decode(code)), code)
  }
})

test('the entire Chinese catalog fits one R1 code and survives round-trip', () => {
  const p = fullProfile()
  const code = encode(p)
  assert.ok(code.length <= 8192, `code has ${code.length} characters`)
  assert.deepEqual(decode(code), p)
  assert.equal(profile.tradeCityMaster.铁盟哨站, '修格里城')
  assert.equal(profile.tradeCityMaster.汇流塔, '海角城')
  assert.ok(tradeRoles.includes('多萝西·瑰晨'))
  assert.ok(tradeRoles.includes('婕丝&西蒙'))
  assert.ok(tradeRoles.includes('波克士'))
  assert.ok(goods.includes('修格里城/弹丸加速装置'))
  assert.ok(goods.includes('铁盟哨站/弹丸加速装置'))
  assert.ok(!goods.includes('铁盟哨站/红茶'))
})

test('旧 R1 不会排除武林源，新档案和链接保留活动站的全部设置', () => {
  const previous = codec({
    ...profile,
    tradeCities: tradeCities.filter(city => city !== '武林源'),
    tradeMasters: tradeMasters.filter(city => city !== '武林源'),
  })
  const old = { ...fresh(), excluded: ['塔图站'], prestige: { 修格里城: 15 }, roles: { 蓝鹊儿: 3 } }
  assert.deepEqual(decode(previous.encodeTradeCode(old)), old)
  assert.equal(previous.encodeTradeCode(old), encode(old))
  const p = {
    ...old, excluded: [...old.excluded, '武林源'], prestige: { ...old.prestige, 武林源: 7 },
    unlocked: { '武林源/龙井茶': true, '武林源/明前龙井': false },
    buyLots: { '武林源/家用机器人': 12 }, investments: { '武林源/龙井茶': 4 },
  }
  const link = tradeProfileLink('https://example.invalid/', p)
  assert.deepEqual(decode(splitTradeLink(link).code), p)
  assert.deepEqual(validate(p), p)
})

const upgrades = { tax: 20, bonus: 8, longjing: 9, mingqian: 6, class1: 20, class2: 20, class3: 20, class4: 20, class5: 20 }

test('武林源未填或全零时不改变旧数据库结构和 R1，单项加成不补其他零值', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(profile.wulinyuanUpgrades).map(([name, data]) => [name, data.max])), upgrades)
  assert.deepEqual(Object.keys(profile.wulinyuanGoodsClass).sort(), [...tradeGoods.武林源].sort())
  assert.ok(Object.values(profile.wulinyuanGoodsClass).every(name => /^class[1-5]$/.test(name)))
  const zeroes = table(Object.keys(upgrades), () => 0)
  for (const base of [fresh(), fullProfile(), { ...fresh(), bargainPercent: 3.1, raisePercent: 4.5 }]) {
    for (const wulinyuan of [{}, { tax: 0 }, zeroes]) {
      const input = Object.freeze({ ...base, wulinyuan: Object.freeze(wulinyuan) })
      assert.deepEqual(validate(input), base)
      assert.equal(encode(input), encode(base))
      assert.deepEqual(decode(encode(input)), base)
    }
  }
  assert.equal(encode({ ...fresh(), wulinyuan: zeroes }), defaultsR1)
  for (const [name, max] of Object.entries(upgrades)) {
    const input = { ...fresh(), wulinyuan: { ...zeroes, [name]: max } }
    const expected = { ...fresh(), wulinyuan: { [name]: max } }
    assert.deepEqual(validate(input), expected)
    assert.deepEqual(decode(encode(input)), expected)
    assert.equal(encode(input), encode(expected))
  }
})

test('武林源扩展只设 0x20 位并在校验值前追加九字节，字段位置不随录入顺序变化', () => {
  const bytes = p => Buffer.from(encode(p).slice(3), 'base64url').subarray(0, -4)
  const values = { class5: 9, tax: 1, class4: 8, bonus: 2, class3: 7, longjing: 3, class2: 6, mingqian: 4, class1: 5 }
  for (const base of [fresh(), { ...fullProfile(), bargainPercent: 14.6, raisePercent: 18.2 }]) {
    const p = { ...base, wulinyuan: values }
    const before = bytes(base)
    before[9] |= 0x20
    assert.deepEqual(bytes(p), Buffer.concat([before, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9])]))
    const { code } = splitTradeLink(tradeProfileLink('https://example.invalid/', p))
    assert.ok(code.length <= 8192)
    assert.deepEqual(decode(code), p)
    assert.equal(encode(decode(code)), code)
  }
})

test('武林源拒绝未知字段、错误类型、非整数和越界值，即使 R1 校验值正确', () => {
  const invalid = [null, undefined, true, [], '20', { unknown: 0 }, { constructor: 1 }, JSON.parse('{"__proto__":0}')]
  const extended = Buffer.from(encode({ ...fresh(), wulinyuan: upgrades }).slice(3), 'base64url').subarray(0, -4)
  const start = extended.length - 9
  const malformed = [
    extended.subarray(0, -1), Buffer.concat([extended, Buffer.of(0)]),
    Buffer.from(extended).fill(0, start),                    // redundant all-zero extension
    Buffer.from(extended).fill(0x40, 9, 10),                 // extension without its flag
    Buffer.from(extended).fill(0x20, 9, 10),                 // impossible pre-trade-level layout
  ]
  for (const [i, [key, max]] of Object.entries(upgrades).entries()) {
    for (const value of [-1, max + 1, 0.5, NaN, Infinity, '1', true, null, undefined]) invalid.push({ [key]: value })
    malformed.push(Buffer.from(extended).fill(max + 1, start + i, start + i + 1))
  }
  for (const wulinyuan of invalid) {
    const input = { ...fresh(), wulinyuan }
    assert.throws(() => validate(input))
    assert.throws(() => encode(input))
  }
  for (const bytes of malformed) assert.throws(() => decode(signed(bytes)))
})

test('existing IDs survive catalog reordering and additions, unsupported IDs fail closed', () => {
  const later = codec({
    ...profile,
    tradeCities: ['新交易站', ...tradeCities].reverse(),
    tradeRoles: ['新乘员', ...[...tradeRoles].reverse()],
    tradeMasters: ['新主城', ...[...tradeMasters].reverse()],
    tradeGoods: {
      ...Object.fromEntries(tradeCities.map(city => [city, ['新商品', ...tradeGoods[city]].reverse()])),
      新交易站: ['新特产'],
    },
  })
  const p = fullProfile()
  assert.deepEqual(later.decodeTradeCode(encode(p)), p)
  assert.deepEqual(decode(later.encodeTradeCode(p)), p)
  const future = { ...fresh(), roles: { 新乘员: 2 }, buyLots: { '新交易站/新特产': 97 } }
  const code = later.encodeTradeCode(future)
  assert.deepEqual(later.decodeTradeCode(code), future)
  assert.throws(() => decode(code), /档案码/)
})

test('profile validation rejects out-of-range values, unknown names and extra identifiers', () => {
  const bad = [
    { maxLot: 0 }, { maxLot: 10000 }, { maxRestock: 11 }, { defaultPrestige: -1 }, { defaultPrestige: 21 },
    { globalBonus: 61 }, { bargainPercent: -1 }, { raisePercent: 101 },
    { tradeLevel: 0 }, { tradeLevel: 81 }, { tradeLevel: 1.1 }, { tradeLevel: '1' }, { tradeLevel: undefined },
    { bargainPercent: 20.1 }, { raisePercent: 20.1 }, { bargainPercent: 100 }, { raisePercent: 100 },
    { bargainPercent: -0.1 }, { raisePercent: 100.1 }, { bargainPercent: 3.11 }, { raisePercent: 2.01 },
    { bargainPercent: '3.1' }, { raisePercent: NaN }, { bargainPercent: Infinity },
    { bargainFatigue: 8.1 }, { raiseFatigue: 8.1 }, { globalBonus: 1.5 }, { defaultPrestige: 1.1 },
    { bargainFatigue: NaN }, { raiseFatigue: Infinity }, { maxLot: 1.1 }, { maxLot: '600' },
    { maxRoles: 'false' }, { allUnlocked: 0 }, { redTea: null },
    { roles: [] }, { unlocked: null }, { prestige: { 铁盟哨站: 3 } }, { prestige: { 海角城: 21 } },
    { roles: { 朱利安: 6 } }, { roles: { 不存在: 0 } }, { unlocked: { '修格里城/红茶': 1 } },
    { buyLots: { '铁盟哨站/红茶': 120 } }, { buyLots: { '修格里城/红茶': 0 } },
    { investments: { '修格里城/红茶': 21 } }, { excluded: ['海角城', '海角城'] },
    { excluded: ['不存在'] }, { excluded: '修格里城' }, { uid: 'example' }, { nanoid: 'example' },
    { roles: JSON.parse('{"__proto__":1}') }, JSON.parse('{"__proto__":{}}'),
  ]
  for (const patch of bad) {
    const data = { ...fresh(), ...patch }
    assert.throws(() => validate(data), Error, JSON.stringify(patch))
    assert.throws(() => encode(data), Error, JSON.stringify(patch))
  }
  for (const value of [undefined, null, [], {}, 'R1.foo']) assert.throws(() => validate(value))
})

test('invalid versions, truncation, checksum errors and noncanonical base64 are rejected', () => {
  const changed = Buffer.from(defaultsR1.slice(3), 'base64url')
  changed[0] ^= 1
  const invalid = [
    '', 'R1.', 'R1.a', 'R1.!!', 'R1.' + 'a'.repeat(8192), defaultsR1.replace('R1.', 'R2.'),
    defaultsR1.slice(0, -1), defaultsR1 + '=', ' ' + defaultsR1, defaultsR1 + '\n',
    'R1.' + changed.toString('base64url'), defaultsR1.slice(0, -1) + 't',
  ]
  for (const code of invalid) assert.throws(() => decode(code), /档案码/)
})

// Use a matching checksum for malformed records to exercise the decoder itself.
function signed(body) {
  let sum = 2166136261
  for (const byte of body) sum = Math.imul(sum ^ byte, 16777619)
  const trailer = Buffer.alloc(4)
  trailer.writeUInt32LE(sum >>> 0)
  return 'R1.' + Buffer.concat([body, trailer]).toString('base64url')
}

test('well-checksummed R1 records still enforce bounds, identity and lengths', () => {
  const body = p => Buffer.from(encode({ ...fresh(), ...p }).slice(3), 'base64url').subarray(0, -4)
  const blank = body({})
  const legacy = () => Buffer.from(legacyR1.slice(3), 'base64url').subarray(0, -4)
  const fractional = () => body({ bargainPercent: 3.1, raisePercent: 2.1 })
  assert.equal(signed(blank), defaultsR1)
  const malformed = [
    blank.subarray(0, -1), Buffer.concat([blank, Buffer.of(0)]),
    body({}).fill(0, 0, 2),          // invalid capacity
    body({}).fill(11, 2, 3),         // restock limit
    body({}).fill(0, 7, 8),          // trade level below 1
    body({}).fill(81, 7, 8),         // trade level above 80
    body({}).fill(1, 8, 9),          // nonzero reserved byte
    body({}).fill(21, 5, 6),         // new record must not silently truncate
    legacy().fill(101, 5, 6),        // legacy target above 100
    legacy().fill(101, 7, 8),        // invalid legacy bargain fatigue
    legacy().fill(101, 8, 9),        // invalid legacy raise fatigue
    body({}).fill(8, 9, 10),         // unsupported switch
    body({}).fill(0x80, 9, 10),      // missing tenths byte
    fractional().fill(0x88, 9, 10),  // unsupported switch with tenths
    fractional().fill(0, 9, 10),     // tenths without flag
    fractional().fill(0, 10, 11),    // redundant zero tenths
    fractional().fill(0x1a, 10, 11), // invalid bargain digit
    fractional().fill(0xa1, 10, 11), // invalid raise digit
    fractional().fill(20, 5, 6),     // bargain 20.1%
    fractional().fill(20, 6, 7),     // raise 20.1%
    fractional().fill(0x80, 9, 10).fill(100, 6, 7), // legacy raise 100.1%
    body({}).fill(255, 10, 12),      // impossible number of overrides
    body({ roles: { 朱利安: 3 } }).fill(0, 14, 18),     // unknown name
    body({ roles: { 朱利安: 3 } }).fill(6, 18, 19),     // beyond max resonance
    body({ unlocked: { '修格里城/发动机': true } }).fill(2, 20, 21),
    body({ buyLots: { '修格里城/红茶': 300 } }).fill(255, 22, 24),
    body({ investments: { '修格里城/红茶': 1 } }).fill(21, 24, 25),
    body({ excluded: ['海角城'] }).fill(0, 26, 27),
  ]
  const duplicate = body({ roles: { 朱利安: 1, 露比: 2 } })
  duplicate.copy(duplicate, 19, 14, 18)
  malformed.push(duplicate)
  for (const record of malformed) assert.throws(() => decode(signed(record)), Error, record.toString('hex'))
})
