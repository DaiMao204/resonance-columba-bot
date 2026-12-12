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
const { createTradeProfile: fresh, tradeMasters, tradeCities, tradeRoles, tradeGoods } = profile
const { encodeTradeCode: encode, decodeTradeCode: decode, validateTradeProfile: validate } = codec(profile)
const goods = tradeCities.flatMap(city => tradeGoods[city].map(name => city + '/' + name))
const defaultsR1 = 'R1.WAIDCgAUFBQUAAAAAAAAAAAAAAAAAMozrbs'
const table = (keys, value) => Object.fromEntries(keys.map((key, i) => [key, value(i)]))
function fullProfile() {
  return {
    maxLot: 9999, maxRestock: 0, defaultPrestige: 20,
    maxRoles: true, redTea: true, allUnlocked: true,
    globalBonus: 60, bargainPercent: 0, raisePercent: 100, bargainFatigue: 100, raiseFatigue: 0,
    prestige: table(tradeMasters, i => i % 20 + 1), roles: table(tradeRoles, i => i % 6),
    excluded: [...tradeCities], unlocked: table(goods, i => i % 2 === 0),
    investments: table(goods, i => i % 21), buyLots: table(goods, i => 9999 - i),
  }
}

test('R1 default fixture stays readable and independently allocated', () => {
  const p = fresh()
  assert.equal(encode(p), defaultsR1)
  assert.deepEqual(decode(defaultsR1), p)
  p.roles.朱利安 = 3
  p.excluded.push('海角城')
  assert.deepEqual(decode(defaultsR1), fresh())
  assert.deepEqual(fresh().roles, {})
  assert.deepEqual(fresh().excluded, [])
})

test('R1 preserves explicit zero, locked goods, per-station stock and independent flags', () => {
  const p = {
    ...fresh(), maxLot: 1, maxRestock: 10, defaultPrestige: 1,
    prestige: { 修格里城: 20, 七号自由港: 1 }, roles: { 朱利安: 3, 波克士: 5, 露比: 0 },
    unlocked: { '修格里城/发动机': false, '修格里城/红茶': true },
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
    { maxLot: 0 }, { maxLot: 10000 }, { maxRestock: 11 }, { defaultPrestige: 0 },
    { globalBonus: 61 }, { bargainPercent: -1 }, { raisePercent: 101 },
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
  assert.equal(signed(blank), defaultsR1)
  const malformed = [
    blank.subarray(0, -1), Buffer.concat([blank, Buffer.of(0)]),
    body({}).fill(0, 0, 2),          // invalid capacity
    body({}).fill(11, 2, 3),         // restock limit
    body({}).fill(8, 9, 10),         // unsupported switch
    body({}).fill(255, 10, 12),      // impossible number of overrides
    body({ roles: { 朱利安: 3 } }).fill(0, 14, 18),     // unknown name
    body({ roles: { 朱利安: 3 } }).fill(6, 18, 19),     // beyond max resonance
    body({ unlocked: { '修格里城/红茶': true } }).fill(2, 20, 21),
    body({ buyLots: { '修格里城/红茶': 300 } }).fill(255, 22, 24),
    body({ investments: { '修格里城/红茶': 1 } }).fill(21, 24, 25),
    body({ excluded: ['海角城'] }).fill(0, 26, 27),
  ]
  const duplicate = body({ roles: { 朱利安: 1, 露比: 2 } })
  duplicate.copy(duplicate, 19, 14, 18)
  malformed.push(duplicate)
  for (const record of malformed) assert.throws(() => decode(signed(record)), Error, record.toString('hex'))
})
