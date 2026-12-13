const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const { buildSync } = require('esbuild');

// Exercise the real entry point, conversion, route calculation and registered
// commands. Only Koishi, HTTP and time are replaced: no QQ messages or network.
const root = path.resolve(__dirname, '..');
const source = buildSync({
  entryPoints: [path.join(root, 'src/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['axios', 'koishi'],
  write: false,
  logLevel: 'silent',
}).outputFiles[0].text;
const OFFICIAL_URL = 'https://reso-online-ddos.soli-reso.com/get_server_trade/';
const COLUMBA_URL = 'https://www.resonance-columba.com/api/get-prices';
const STEAM_URL = 'https://jp-prd-rzns.gameduchy.com/get_server_trade/';
const INITIAL_TIME = 1789538817407;
const STALE_NOTICE = /过期|滞后|未刷新|未更新|旧数据|旧行情/;
const NO_DATA_NOTICE = /暂无|尚未|加载|获取.*失败|请求.*失败/;

// Representative products and base prices from src/data/data.ts, with both
// directions of 修格里城 <-> 七号自由港 available for the real route calculator.
function snapshot(refreshTime, teaPrice = 688) {
  const price = (base, current = base) => ({
    base_price: base, price: current, trend: 1, ti: refreshTime,
  });
  return {
    refresh_time: refreshTime,
    interval: 600,
    server_trade: {
      红茶: {
        buy: { 修格里城: price(688, teaPrice) },
        sell: { 七号自由港: price(915, 1098) },
      },
      啤酒: {
        buy: { 七号自由港: price(118) },
        sell: { 修格里城: price(133, 160) },
      },
      雪金锦袍: {
        sell: { 七号自由港: price(5965, 6502), 塔图站: price(6287, 6916) },
      },
    },
  };
}

// The official feed can keep a closed station's old buy quotes while sell
// quotes still update. Its prices are in the same base units as other cities.
function wulinyuanSnapshot(refreshTime, buyAge = 0) {
  const data = snapshot(refreshTime);
  data.server_trade.红茶.sell.武林源 = { base_price: 1679, price: 2502, trend: 1, ti: refreshTime };
  data.server_trade.杭白菊 = {
    buy: { 武林源: { base_price: 371, price: 304, stock: 1800, trend: -1, ti: refreshTime - buyAge } },
    sell: { 修格里城: { base_price: 894, price: 1073, trend: 1, ti: refreshTime } },
  };
  return data;
}

// Steam can send an empty string for an unavailable product. Keep real Japanese
// item/city names here so the test also exercises translation before conversion.
function steamSnapshot(refreshTime, teaPrice = 688) {
  const price = (base, current = base) => ({
    base_price: base, price: current, trend: 1, ti: refreshTime,
  });
  return {
    refresh_time: refreshTime,
    interval: 600,
    server_trade: {
      'No.7 BEER': '',
      紅茶: {
        buy: { シュグリシティ: price(688, teaPrice) },
        sell: { 'フリーポートNo.7': price(915, 1098) },
      },
      ナッツ: {
        buy: { 'フリーポートNo.7': price(210) },
        sell: { シュグリシティ: price(237, 284) },
      },
    },
  };
}

const STEAM_CONFIG = { DataUrl: '', SteamOpen: true, SteamTeamList: ['test-steam-group'] };

function makeHarness(responses = [], overrides = {}, baseDir) {
  let now = INITIAL_TIME;
  let timerId = 0;
  const timers = new Map();
  const requests = [];
  const notices = [];
  const logs = [];
  const hooks = new Map();
  const commands = new Map();
  const middleware = [];
  const queue = responses.slice();
  const schema = new Proxy(() => schema, { get: () => schema });
  const config = {
    QQID: 'test-bot', DataUrl: OFFICIAL_URL, TimerTime: 1,
    SmallPrice: 1, BigPrice: 2, LowSmallPrice: 1, LowBigPrice: 2,
    ShortTeamList: [], TeamList: ['test-group'], ErrorTeamList: [],
    MaxTeamList: [], ErrorItemList: [], SteamOpen: false,
    SteamTeamList: [], JiaoziMarketOpen: false,
    SpecialCurrencyMarketOpen: {}, ItemSendList: {}, StartUrl: '',
    ...overrides,
  };
  const ctx = {
    config, baseDir,
    bots: {
      'onebot:test-bot': {
        broadcast: (...args) => notices.push(['broadcast', ...args]),
        sendMessage: (...args) => notices.push(['sendMessage', ...args]),
        deleteMessage: () => assert.fail('Tests must not delete messages'),
      },
    },
    on: (name, callback) => hooks.set(name, callback),
    command: (name) => ({ action: (callback) => commands.set(name, callback) }),
    middleware: (callback) => middleware.push(callback),
  };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const addTimer = (callback, delay, ...args) => {
    const id = ++timerId;
    timers.set(id, { callback, delay, args });
    return id;
  };
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    require: (name) => {
      if (name === 'koishi') return { Schema: schema, h: (type) => `<${type}/>` };
      if (name === 'axios') return {
        get: async (url, options) => {
          requests.push({ url, options });
          assert.ok([config.DataUrl, ...(config.SteamOpen ? [STEAM_URL] : [])].includes(url));
          assert.ok(queue.length, 'An unexpected HTTP request exhausted the fixture queue');
          let response = queue.shift();
          if (typeof response === 'function') response = await response(now);
          if (response instanceof Error) throw response;
          return { data: response };
        },
      };
      return require(name);
    },
    Date: Clock,
    performance,
    console: Object.fromEntries(['log', 'warn', 'error', 'info'].map((name) => [name, (...args) => logs.push(args)])),
    setTimeout: addTimer,
    clearTimeout: (id) => timers.delete(id),
    setInterval: addTimer,
    clearInterval: (id) => timers.delete(id),
  }, { filename: 'bundled-market-plugin.cjs' });
  const plugin = module.exports;
  plugin.apply(ctx, config);

  const flush = async () => {
    // ready starts its first refresh without returning that promise.
    await new Promise(setImmediate);
    await new Promise(setImmediate);
  };
  const sessionFor = (content, channelId = 'test-query-group') => {
    const messages = [];
    return {
      content, channelId, userId: 'test-user',
      messageId: 'test-message', event: { message: { id: 'test-message' } },
      send: async (message) => messages.push(String(message)),
      messages,
    };
  };
  return {
    plugin, timers, requests, notices, logs, queue, flush,
    get now() { return now; },
    advance: (milliseconds) => { now += milliseconds; },
    async start() { await hooks.get('ready')(); await flush(); },
    async dispose() { await hooks.get('dispose')(); await flush(); },
    async command(content, channelId, sender) {
      const [name] = content.split(/\s+/);
      const session = Object.assign(sessionFor(content, channelId), sender);
      assert.ok(commands.has(name), `Missing command ${name}`);
      const result = await commands.get(name)({ session });
      return [...session.messages, ...(result === undefined ? [] : [String(result)])].join('\n');
    },
    async message(content, channelId) {
      const session = sessionFor(content, channelId);
      const run = async (index) => index < middleware.length
        ? middleware[index](session, () => run(index + 1)) : undefined;
      const result = await run(0);
      return [...session.messages, ...(result === undefined ? [] : [String(result)])].join('\n');
    },
    async runRefreshTimer(refreshName = 'get_price') {
      const entry = [...timers].find(([, timer]) => timer.callback.name === refreshName);
      assert.ok(entry, 'An HTTP failure or stale snapshot must schedule another refresh');
      const [id, timer] = entry;
      assert.ok(timer.delay > 0 && timer.delay <= 60000, `Unexpected retry delay ${timer.delay}`);
      timers.delete(id);
      now += timer.delay;
      await timer.callback(...timer.args);
      await flush();
    },
  };
}

test('国服首选、各书数排行、极简回复和通知都使用毕业档的议价次数和得分', async () => {
  const harness = makeHarness([snapshot(INITIAL_TIME / 1000 - 1)], { ShortTeamList: ['short'] });
  await harness.start();
  const best = '6书路线 综合参考利润 2613 6+0 去程满抬砍 回程不抬砍 修格里城 往返 七号自由港';
  const current = await harness.command('当前行情');
  assert.equal(current, '<quote/>综合利润往返跑商行情第一名\n\n' + best + '\n\n具体排行请使用指令 详细行情 查看');
  assert.equal(await harness.command('當前行情'), current);
  assert.equal(await harness.command('当前行情', 'short'), best.replace('路线 综合参考利润', ''));
  const detail = await harness.command('详细行情');
  assert.equal(await harness.command('詳細行情'), detail);
  assert.equal(detail.split('\n')[0], '<quote/>综合利润往返跑商行情 贸易80级 目标砍20%抬20% 满声望 满共振 1136货仓');
  assert.equal(detail.split('\n').at(-1), best);
  assert.deepEqual([...detail.matchAll(/综合参考利润 (\d+)/g)].map(m => Number(m[1])), [1834, 2106, 2300, 2435, 2535, 2613]);
  assert.equal(await harness.command('无海行情'), detail.replace('<quote/>', '<quote/>无海角城版本'));
  assert.ok(harness.notices.some(([, , text]) => text.includes('当前行情达到大行情 综合利润2613')));
  assert.ok(harness.notices.some(([, , text]) => text.includes('非海角城大行情 综合利润2613')));
});

function wulinyuanControl(t, config) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koishi-wulinyuan-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));
  return async (...snapshots) => {
    const harness = makeHarness(snapshots, config, baseDir);
    await harness.start();
    harness.control = (name, direct = false, platform = 'onebot', userId = '1443197830') =>
      harness.command('武林源' + name, direct ? 'private:' + userId : 'test-group', {
        platform, userId, isDirect: direct, guildId: direct ? undefined : 'test-group',
      });
    return harness;
  };
}

test('只有指定 QQ 管理员能在群聊和私聊切换武林源，切换即时重排且不重发通知', async t => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const next = wulinyuanSnapshot(ti + 600);
  next.server_trade.杭白菊.buy.武林源.price = 260;
  const start = wulinyuanControl(t, {
    // 红茶战争开启后，普通往返指数为 2613，跨币往返仍高于 3000。
    JiaoziMarketOpen: true, SmallPrice: 2800, BigPrice: 3000, LowSmallPrice: 2800, LowBigPrice: 3000,
  });
  const h = await start(wulinyuanSnapshot(ti), next);
  for (const command of ['状态', '开启', '关闭', '自动']) {
    for (const direct of [false, true]) {
      assert.match(await h.control(command, direct, 'onebot', '123456789'), /管理员/);
      assert.match(await h.control(command, direct, 'discord'), /管理员/);
    }
  }
  assert.match(await h.control('状态'), /自动/);
  assert.match(await h.command('当前行情'), /往返 武林源/);
  assert.match(await h.command('有行情吗'), /有大行情/);
  const notices = h.notices.length;
  assert.match(await h.control('关闭'), /武林源/);
  assert.match(await h.control('状态', true), /手动关闭/);
  assert.match(await h.command('有行情吗'), /没有/);
  for (const command of ['当前行情', '详细行情', '无海行情']) {
    const reply = await h.command(command);
    assert.match(reply, /修格里城 往返 七号自由港/);
    assert.doesNotMatch(reply, /武林源/);
  }
  for (const command of ['交子', '修武', '详细行情 交子', '详细行情 修武'])
    assert.match(await h.command(command), /关闭/);
  for (const command of ['时价杭白菊', '买价武林源', '详价红茶'])
    assert.doesNotMatch(await h.message(command), /\d+交子/);
  assert.equal(h.notices.length, notices);
  h.advance(600000);
  await h.plugin.get_price();
  assert.doesNotMatch(await h.command('当前行情'), /武林源/);
  const afterRefresh = h.notices.length;
  assert.match(await h.control('自动', true), /武林源/);
  assert.match(await h.control('状态'), /自动/);
  assert.match(await h.command('有行情吗'), /有大行情/);
  for (const command of ['当前行情', '详细行情', '无海行情', '交子', '修武'])
    assert.match(await h.command(command), /修格里城 往返 武林源/);
  assert.match(await h.message('买价杭白菊'), /13交子/);
  assert.equal(h.requests.length, 2);
  assert.equal(h.notices.length, afterRefresh);
});

test('武林源手动开启覆盖原开关但不使用过期报价，重启后保留模式，自动恢复原配置', async t => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const start = wulinyuanControl(t, { JiaoziMarketOpen: false, SpecialCurrencyMarketOpen: { 武林源: false } });
  const h = await start(wulinyuanSnapshot(ti, 3601), wulinyuanSnapshot(ti + 600));
  assert.match(await h.control('开启', true), /武林源/);
  assert.match(await h.control('状态'), /手动开启[\s\S]*(?:等待|暂无)/);
  assert.match(await h.command('交子'), /暂无|等待/);
  assert.doesNotMatch(await h.command('当前行情'), /武林源/);
  h.advance(600000);
  await h.plugin.get_price();
  assert.match(await h.command('当前行情'), /往返 武林源/);
  await h.dispose();
  const restarted = await start(wulinyuanSnapshot(ti));
  assert.match(await restarted.control('状态'), /手动开启/);
  assert.match(await restarted.command('交子'), /往返 武林源/);
  assert.match(await restarted.control('自动'), /武林源/);
  assert.match(await restarted.control('状态'), /自动/);
  assert.doesNotMatch(await restarted.command('当前行情'), /武林源/);
  assert.match(await restarted.command('交子'), /关闭/);
});

test('武林源手动开启后，重复快照和请求失败都要重新检查缓存买价的时效', async t => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  for (const retry of [wulinyuanSnapshot(ti, 3500), new Error('offline')]) {
    const start = wulinyuanControl(t, { JiaoziMarketOpen: false });
    const h = await start(wulinyuanSnapshot(ti, 3500), retry);
    assert.match(await h.control('开启'), /手动开启/);
    assert.match(await h.command('当前行情'), /往返 武林源/);
    const count = h.notices.length;
    h.advance(650000);
    await h.plugin.get_price();
    assert.match(await h.control('状态'), /手动开启[\s\S]*(?:等待|暂无)/);
    assert.match(await h.command('当前行情'), /修格里城 往返 七号自由港/);
    for (const cmd of ['交子', '修武']) {
      const reply = await h.command(cmd);
      assert.doesNotMatch(reply, /往返 武林源|已关闭/);
      assert.match(reply, /暂无|等待/);
    }
    assert.doesNotMatch(await h.message('买价杭白菊'), /\d+交子/);
    assert.equal(h.notices.length, count);
  }
});

test('武林源手动开启按实际刷新周期到期撤榜，恢复自动和卸载时取消计时', async t => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const data = wulinyuanSnapshot(ti, 1760);
  data.interval = 300;
  const start = wulinyuanControl(t, { JiaoziMarketOpen: true });
  const h = await start(data, wulinyuanSnapshot(ti + 300));
  const timer = () => [...h.timers.values()].find(t => t.callback.name === 'scheduleWulinyuanExpiry');
  await h.control('开启');
  assert.ok(timer());
  await h.control('自动');
  assert.ok(!timer());
  await h.control('开启');
  const expiry = timer();
  assert.equal(expiry.delay, (ti - 1760 + 6 * data.interval) * 1000 - h.now + 1);
  const notices = h.notices.length;
  h.advance(expiry.delay);
  expiry.callback();
  assert.ok(!timer());
  assert.doesNotMatch(await h.command('当前行情'), /武林源/);
  assert.match(await h.control('状态'), /手动开启[\s\S]*暂无/);
  assert.equal(h.requests.length, 1);
  assert.equal(h.notices.length, notices);
  h.advance((ti + 300) * 1000 - h.now);
  await h.plugin.get_price();
  assert.match(await h.command('当前行情'), /往返 武林源/);
  assert.ok(timer());
  await h.dispose();
  assert.ok(!timer());
});

test('首批报价到达前开启武林源，交子和修武均提示等待，收到数据后直接可用', async t => {
  let respond;
  const start = wulinyuanControl(t, { JiaoziMarketOpen: false });
  const h = await start(() => new Promise(resolve => { respond = resolve; }));
  assert.match(await h.control('开启'), /等待|暂无/);
  const commands = ['交子', '修武', '详细行情 交子', '详细行情 修武'];
  for (const cmd of commands) {
    const reply = await h.command(cmd);
    assert.doesNotMatch(reply, /已关闭/);
    assert.match(reply, /等待|暂无|尚未|正在获取/);
  }
  respond(wulinyuanSnapshot(Math.floor(INITIAL_TIME / 1000) - 1));
  await h.flush();
  for (const cmd of commands) assert.match(await h.command(cmd), /修格里城 往返 武林源/);
  assert.equal(h.requests.length, 1);
});

test('武林源按本批买价时效参与国服各榜，旧报价和静态补价不能让它重新上榜', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const missing = wulinyuanSnapshot(ti + 1200);
  delete missing.server_trade.杭白菊.buy.武林源;
  const harness = makeHarness([
    wulinyuanSnapshot(ti, 3600),
    wulinyuanSnapshot(ti + 600, 3601),
    missing,
    wulinyuanSnapshot(ti + 1800),
  ], { JiaoziMarketOpen: true, ShortTeamList: ['short'] });
  await harness.start();
  for (const open of [true, false, false, true]) {
    const route = open ? /修格里城 往返 武林源/ : /修格里城 往返 七号自由港/;
    for (const [command, group] of [['当前行情'], ['当前行情', 'short'], ['详细行情'], ['无海行情']]) {
      const result = await harness.command(command, group);
      assert.match(result, route);
      if (open && command === '当前行情' && !group) {
        const score = result.match(/综合参考利润 (\d+)/)[1];
        assert.ok(harness.notices.some(([, , text]) => text.includes('当前行情达到大行情 综合利润' + score)));
      }
      if (!open) assert.doesNotMatch(result, /武林源/);
    }
    for (const command of ['交子', '修武']) {
      const result = await harness.command(command);
      if (open) assert.match(result, /修格里城 往返 武林源/);
      else assert.doesNotMatch(result, /往返 武林源/);
    }
    if (harness.queue.length) {
      harness.advance(600000);
      await harness.plugin.get_price();
    }
  }
  assert.equal(harness.requests.length, 4);
});

test('只有跨币可往返时也能出榜，休市后空榜不复用过期的武林源路线', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const data = [wulinyuanSnapshot(ti), wulinyuanSnapshot(ti + 600, 3601)];
  for (const snapshot of data) delete snapshot.server_trade.啤酒;
  const harness = makeHarness(data, { JiaoziMarketOpen: true });
  await harness.start();
  assert.match(await harness.command('当前行情'), /修格里城 往返 武林源/);
  harness.advance(600000);
  await harness.plugin.get_price();
  for (const name of ['当前行情', '详细行情', '交子', '修武']) {
    const reply = await harness.command(name);
    assert.doesNotMatch(reply, /往返 武林源|获取失败/);
    assert.match(reply, /暂无/);
  }
});

test('订阅武林源商品时，休市跳过提醒，开市使用交子报价，未开放商品不影响其他榜单', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const higher = wulinyuanSnapshot(ti + 1200);
  higher.server_trade.红茶.sell.武林源.price = 2800;
  higher.server_trade.杭白菊.buy.武林源.price = 270;
  const harness = makeHarness([wulinyuanSnapshot(ti, 3601), wulinyuanSnapshot(ti + 600), higher], {
    JiaoziMarketOpen: true,
    ItemSendList: {
      group: {
        红茶: { type: 'sell', city: ['武林源'], variation: [110] },
        杭白菊: { type: 'buy', city: ['武林源'], variation: [90] },
        家用机器人: { type: 'buy', city: ['武林源'], variation: [90] },
      },
    },
  });
  await harness.start();
  assert.match(await harness.command('当前行情'), /修格里城 往返 七号自由港/);
  assert.ok(!harness.notices.some(([type]) => type === 'sendMessage'));
  for (let i = 0; i < 2; i++) {
    harness.advance(600000);
    await harness.plugin.get_price();
    assert.match(await harness.command('当前行情'), /修格里城 往返 武林源/);
  }
  const messages = harness.notices.filter(([type]) => type === 'sendMessage').map(([, , msg]) => msg);
  assert.ok(messages.some(msg => /武林源 红茶 涨价了[\s\S]*当前售价 140交子/.test(msg)));
  assert.ok(messages.some(msg => /武林源 杭白菊购买 73%/.test(msg)));
});

test('关闭交子总开关或任一武林源分项开关时，最新报价也不能进入国服榜', async () => {
  for (const config of [
    { JiaoziMarketOpen: false, SpecialCurrencyMarketOpen: { 武林源: true } },
    ...['jiaozi', '交子', '武林源'].map(key => ({
      JiaoziMarketOpen: true, SpecialCurrencyMarketOpen: { jiaozi: true, [key]: false },
    })),
  ]) {
    const harness = makeHarness([wulinyuanSnapshot(Math.floor(INITIAL_TIME / 1000) - 1)], config);
    await harness.start();
    for (const command of ['当前行情', '详细行情', '无海行情']) {
      const result = await harness.command(command);
      assert.match(result, /修格里城 往返 七号自由港/);
      assert.doesNotMatch(result, /武林源/);
    }
    assert.match(await harness.command('详细行情 交子'), /已关闭/);
  }
});

test('即使往返折算总收益很高，任一币种亏损都不推荐武林源', async () => {
  for (const loss of ['交子', '铁盟币']) {
    const data = wulinyuanSnapshot(Math.floor(INITIAL_TIME / 1000) - 1);
    const { 红茶, 杭白菊 } = data.server_trade;
    // Both legs individually gain value. One spends more than the opposite
    // leg can ever bring back, even with six books and a full cargo hold.
    if (loss === '交子') {
      杭白菊.buy.武林源.price = 100000;
      杭白菊.sell.修格里城.price = 200000;
    } else {
      红茶.buy.修格里城.price = 2000;
      红茶.sell.七号自由港.price = 2600;
      红茶.sell.武林源.price = 200000;
      杭白菊.buy.武林源.price = 20;
      杭白菊.sell.修格里城.price = 26;
    }
    杭白菊.sell.七号自由港 = { ...杭白菊.sell.修格里城, price: 1 };
    const harness = makeHarness([data], { JiaoziMarketOpen: true });
    await harness.start();
    for (const command of ['当前行情', '详细行情', '无海行情']) {
      const result = await harness.command(command);
      assert.match(result, /修格里城 往返 七号自由港/);
      assert.doesNotMatch(result, /武林源/);
    }
    for (const command of ['交子', '修武']) {
      assert.match(await harness.command(command), /暂无可用路线/, loss + '亏损时的' + command);
    }
  }
});

test('交子和修武的快捷指令、带参数的普通指令各自保留默认优先级', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const data = wulinyuanSnapshot(ti);
  // A stronger competitor must not displace 修格里城 in the fixed 修武 ranking.
  data.server_trade.啤酒.sell.武林源 = { base_price: 177, price: 8000, trend: 1, ti };
  data.server_trade.杭白菊.sell.七号自由港 = { base_price: 950, price: 6000, trend: 1, ti };
  const harness = makeHarness([data], { JiaoziMarketOpen: true });
  await harness.start();
  for (const name of ['交子', '修武']) {
    assert.equal(await harness.command(name), await harness.command(name + '1'));
    const winners = [];
    for (const [mode, priority] of ['总和优先', '交子优先', '铁盟币优先'].entries()) {
      const short = await harness.command(name + mode);
      const detail = await harness.command('详细行情 ' + name + ' ' + mode);
      assert.ok(short.includes(priority) && detail.includes(priority));
      assert.match(short, name === '修武' ? /修格里城 往返 武林源/ : /七号自由港 往返 武林源/);
      const top = short.split('\n\n')[1];
      assert.ok(detail.includes(top));
      const scores = line => [...line.matchAll(/综合参考利润 (\d+)/g)].map(match => Number(match[1]));
      const winner = scores(top);
      assert.equal(winner.length, 3);
      const rows = detail.split('\n').filter(line => line.includes('书路线'));
      assert.equal(winner[mode], Math.max(...rows.map(row => scores(row)[mode])));
      winners.push(winner);
    }
    for (const [mode, winner] of winners.entries())
      assert.equal(winner[mode], Math.max(...winners.map(row => row[mode])));
  }
  assert.match(await harness.command('当前行情 交子'), /总和优先/);
  assert.match(await harness.command('详细行情 交子'), /总和优先/);
  assert.match(await harness.command('详细行情 修武'), /交子优先/);
});

test('极简群的交子和修武首选只省略详细行情提示，管理员仍可查看', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const harness = makeHarness([wulinyuanSnapshot(ti)], { JiaoziMarketOpen: true, ShortTeamList: ['short'] });
  await harness.start();
  for (const prefix of ['交子', '修武', '当前行情 交子', '當前行情 交子']) {
    for (const suffix of ['', '0', '1', '2']) {
      const command = prefix + suffix;
      const regular = await harness.command(command);
      const restricted = await harness.command(command, 'short');
      assert.match(regular, /具体排行请使用指令 详细行情/);
      assert.match(restricted, /修格里城 往返 武林源/);
      assert.doesNotMatch(restricted, /详细行情|具体排行/);
      if (prefix === '交子') assert.match(restricted, /其他优先级请使用/);
      assert.equal(restricted, regular.replace(/\n\n具体排行请使用指令 [^\n]+/, ''));
      assert.equal(await harness.command(command, 'short', { userId: '1443197830' }), regular);
    }
  }
});

test('只有海角城和汇流塔可往返时，0 书可胜出，无海榜不借用普通榜的路线或发通知', async () => {
  const ti = INITIAL_TIME / 1000 - 1;
  const quote = price => ({ price, base_price: price, trend: 1, ti });
  const data = snapshot(ti);
  data.server_trade = {
    海角辣椒: { buy: { 海角城: quote(100) }, sell: { 汇流塔: quote(1000) } },
    贻贝: { buy: { 汇流塔: quote(100) }, sell: { 海角城: quote(1000) } },
  };
  const harness = makeHarness([data]);
  await harness.start();
  const first = (await harness.command('详细行情')).split('\n')[1];
  assert.match(first, /^0书路线 综合参考利润 \d+ 0\+0 不抬砍 海角城 往返 汇流塔$/);
  assert.equal((await harness.command('当前行情')).split('\n\n')[1], first);
  for (const cmd of ['无海行情', '無海行情']) assert.match(await harness.command(cmd), /暂无可用路线/);
  assert.equal(await harness.command('有行情吗'), '<quote/>有大行情');
  assert.equal(harness.notices.length, 1);
  assert.match(harness.notices[0][2], /当前行情达到大行情/);
});

test('Steam 刷新不会覆盖国服毕业档的行情判断和无海排行', async () => {
  const ti = INITIAL_TIME / 1000 - 1;
  let finishSteam;
  const harness = makeHarness([snapshot(ti), () => new Promise(resolve => { finishSteam = resolve; })], {
    SteamOpen: true, SteamTeamList: ['steam'], SmallPrice: 2100, BigPrice: 2200, LowSmallPrice: 2100, LowBigPrice: 2200,
  });
  await harness.start();
  const before = await harness.command('无海行情');
  const count = harness.notices.length;
  finishSteam(steamSnapshot(ti));
  await harness.flush();
  assert.equal(harness.notices.length, count, 'Steam 分数偏低不能给国服群发降级通知');
  assert.equal(await harness.command('无海行情'), before);
  assert.match(await harness.command('無海行情', 'steam'), /20疲劳满抬砍/);
  for (const cmd of ['有行情吗', '有行情嗎']) {
    assert.equal(await harness.command(cmd), '<quote/>有大行情和非海角城大行情');
    assert.equal(await harness.command(cmd, 'steam'), '<quote/>没有');
  }
});

test('两服各自向已订阅的群通报，普通榜、无海榜及 @全体按各自的冷却时间重发', async () => {
  const ti = INITIAL_TIME / 1000 - 1;
  function highMarket(time) {
    const data = snapshot(time);
    data.server_trade.红茶.sell.七号自由港.price = 10000;
    return data;
  }
  const harness = makeHarness([highMarket(ti), steamSnapshot(ti), ...[60, 901, 7201].map(s => highMarket(ti + s))], {
    SteamOpen: true, TeamList: ['test-group', 'steam'], SteamTeamList: ['steam', 'unsubscribed'],
    MaxTeamList: ['test-group', 'steam'],
  });
  await harness.start();
  const messages = group => harness.notices.filter(([, groups]) => groups.includes(group)).map(([, , text]) => text);
  assert.equal(messages('unsubscribed').length, 0);
  assert.equal(messages('steam').length, 2);
  assert.ok(messages('steam').every(text => text.includes('综合利润1977')));
  const official = messages('test-group');
  assert.equal(official.length, 3);
  const detail = (await harness.command('详细行情')).replace(/^<quote\/>/, '');
  assert.ok(official[0].startsWith('<at/>') && official[0].endsWith(detail));
  const score = (await harness.command('当前行情')).match(/综合参考利润 (\d+)/)[1];
  assert.ok(official.every(text => text.includes('综合利润' + score)));
  for (const [seconds, count] of [[60, 3], [841, 5], [6300, 8]]) {
    harness.advance(seconds * 1000);
    await harness.plugin.get_price();
    assert.equal(messages('test-group').length, count);
    assert.equal(messages('steam').length, 2);
  }
});

test('极简群普通详细行情沿用相同的拒绝文案', async () => {
  const harness = makeHarness([() => new Promise(() => {})], { ShortTeamList: ['test-query-group'] });
  await harness.start();
  for (const cmd of ['详细行情', '詳細行情']) {
    assert.equal(await harness.command(cmd), '为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126');
  }
});

test('before the first response, current market and item lookup explain that data is unavailable', async () => {
  const harness = makeHarness([() => new Promise(() => {})]);
  await harness.start();
  assert.match(await harness.command('当前行情'), NO_DATA_NOTICE);
  const result = await harness.message('时价红茶');
  assert.match(result, NO_DATA_NOTICE);
  assert.doesNotMatch(result, /未查询到名为/);
});

for (const [server, createSnapshot, config, channelId, refreshName, cacheName] of [
  ['official', snapshot, {}, 'test-query-group', 'get_price', 'responseData'],
  ['Steam', steamSnapshot, STEAM_CONFIG, 'test-steam-group', 'get_price_steam', 'responseDataSteam'],
]) {
  test(`${server} stale notices appear only after one hour while retries and alert suppression remain active`, async () => {
    const refreshTime = Math.floor(INITIAL_TIME / 1000) - 1200;
    const harness = makeHarness([
      createSnapshot(refreshTime),
      createSnapshot(refreshTime),
      (now) => createSnapshot(now / 1000 - 1, 700),
    ], config);
    const queryOutputs = async () => [
      await harness.command('当前行情', channelId),
      await harness.command('详细行情', channelId),
      await harness.message('时价红茶', channelId),
      ...(server === 'official' ? [await harness.message('时价雪金', channelId)] : []),
    ];
    await harness.start();
    assert.equal(harness.plugin[cacheName].红茶.buy.修格里城.price, 688);
    const initialOutputs = await queryOutputs();
    assert.match(initialOutputs[0], /综合利润往返跑商行情/);
    assert.match(initialOutputs[0], /路线/);
    assert.match(initialOutputs[2], /查询到商品红茶/);
    assert.match(initialOutputs[2], /688/);
    if (server === 'official') {
      const rankings = Array.from(initialOutputs[1].matchAll(/(\d+)书路线 综合参考利润/g), match => Number(match[1]));
      assert.deepEqual(rankings, [1, 2, 3, 4, 5, 6]);
      assert.match(initialOutputs[3], /查询到商品雪金锦袍/);
      assert.match(initialOutputs[3], /塔图站/);
    }
    for (const output of initialOutputs) assert.doesNotMatch(output, STALE_NOTICE);
    assert.equal(harness.notices.length, 0);
    assert.ok([...harness.timers.values()].every((timer) => timer.delay <= 60000),
      'Short-term stale data must not schedule a delayed market notification');

    // Receiving the same snapshot must keep retrying without resetting its age.
    await harness.runRefreshTimer(refreshName);
    assert.equal(harness.requests.length, 2);
    assert.equal(harness.notices.length, 0);
    assert.ok([...harness.timers.values()].some((timer) =>
      timer.callback.name === refreshName && timer.delay > 0 && timer.delay <= 60000));
    for (const output of await queryOutputs()) assert.doesNotMatch(output, STALE_NOTICE);

    for (const age of [3599999, 3600000, 3600001]) {
      harness.advance(refreshTime * 1000 + age - harness.now);
      for (const output of await queryOutputs()) {
        if (age > 3600000) assert.match(output, STALE_NOTICE);
        else assert.doesNotMatch(output, STALE_NOTICE);
      }
      assert.equal(harness.notices.length, 0);
    }

    await harness.plugin[refreshName]();
    assert.equal(harness.requests.length, 3);
    assert.equal(harness.plugin[cacheName].红茶.buy.修格里城.price, 700);
    for (const output of await queryOutputs()) assert.doesNotMatch(output, STALE_NOTICE);
    assert.match(await harness.message('时价红茶', channelId), /700/);
  });
}

test('a failed first request schedules a retry and recovers without a restart', async () => {
  const harness = makeHarness([
    new Error('fixture ECONNRESET'),
    (now) => snapshot(now / 1000 - 1),
  ]);
  await harness.start();
  assert.match(await harness.command('当前行情'), NO_DATA_NOTICE);
  assert.doesNotMatch(await harness.message('时价红茶'), /未查询到名为/);
  await harness.runRefreshTimer();
  assert.equal(harness.requests.length, 2);
  assert.equal(harness.plugin.responseData?.红茶?.buy?.修格里城?.price, 688);
  const market = await harness.command('当前行情');
  assert.match(market, /综合利润往返跑商行情/);
  assert.doesNotMatch(market, STALE_NOTICE);
  const item = await harness.message('时价红茶');
  assert.match(item, /查询到商品红茶/);
  assert.doesNotMatch(item, STALE_NOTICE);
});

test('an older upstream snapshot cannot replace a newer cached price', async () => {
  const firstTime = INITIAL_TIME / 1000 - 1;
  const harness = makeHarness([snapshot(firstTime), snapshot(firstTime - 1200, 123)]);
  await harness.start();
  harness.advance(700000);
  const noticeCount = harness.notices.length;
  await harness.plugin.get_price();
  assert.equal(harness.requests.length, 2);
  assert.equal(harness.plugin.responseData.红茶.buy.修格里城.price, 688);
  assert.equal(harness.plugin.responseData.红茶.buy.修格里城.time, firstTime);
  assert.doesNotMatch(await harness.command('当前行情'), STALE_NOTICE);
  assert.equal(harness.notices.length, noticeCount);
});

test('an invalid response preserves usable cached prices and keeps retrying', async () => {
  const harness = makeHarness([
    snapshot(INITIAL_TIME / 1000 - 1),
    { refresh_time: 'invalid', interval: 600, server_trade: {} },
    (now) => snapshot(now / 1000 - 1, 700),
  ]);
  await harness.start();
  harness.advance(700000);
  await harness.plugin.get_price();
  assert.equal(harness.plugin.responseData.红茶.buy.修格里城.price, 688);
  assert.match(await harness.message('时价红茶'), /查询到商品红茶/);
  await harness.runRefreshTimer();
  assert.equal(harness.plugin.responseData.红茶.buy.修格里城.price, 700);
  assert.doesNotMatch(await harness.command('当前行情'), STALE_NOTICE);
});

test('a calculation failure after accepting valid quotes restores the entire previous market cache', async () => {
  const firstTime = INITIAL_TIME / 1000 - 1;
  const unknownOnly = {
    refresh_time: firstTime + 700,
    interval: 600,
    server_trade: {
      测试未知商品: {
        buy: { 测试未知城市: { price: 100, base_price: 100, trend: 1, ti: firstTime + 700 } },
        sell: { 测试未知城市: { price: 150, base_price: 150, trend: 1, ti: firstTime + 700 } },
      },
    },
  };
  const harness = makeHarness([snapshot(firstTime), unknownOnly]);
  await harness.start();
  const previousCache = harness.plugin.responseData;
  const previousPrices = JSON.stringify(previousCache);
  const previousMarket = (await harness.command('当前行情')).replace(/^<quote\/>/, '');
  const previousDetailed = (await harness.command('详细行情')).replace(/^<quote\/>/, '');
  const previousAvailability = (await harness.command('有行情吗')).replace(/^<quote\/>/, '');
  assert.match(previousMarket, /路线/);
  assert.match(previousAvailability, /有大行情/);
  const noticeCount = harness.notices.length;
  harness.advance(700000);
  await harness.plugin.get_price();
  // The unknown quote passes schema validation; conversion filters it out and
  // leaves the route calculator without a route. This tests rollback after
  // cache assignment, rather than rejection before processing starts.
  assert.equal(harness.requests.length, 2);
  assert.equal(harness.plugin.responseData, previousCache);
  assert.equal(JSON.stringify(harness.plugin.responseData), previousPrices);
  const market = await harness.command('当前行情');
  const detailed = await harness.command('详细行情');
  assert.match(market, /获取失败/);
  assert.ok(market.endsWith(previousMarket), 'The complete previous route output must survive');
  assert.ok(detailed.endsWith(previousDetailed), 'All previous detailed route output must survive');
  assert.ok((await harness.command('有行情吗')).endsWith(previousAvailability),
    'Market availability must remain consistent with the preserved route output');
  assert.match(await harness.message('时价红茶'), /查询到商品红茶/);
  assert.ok(harness.logs.some((args) => String(args[0]).includes('行情获取失败')));
  assert.ok(!harness.logs.some((args) => /无效的|空数据|没有可用报价/.test(args.join(' '))),
    'The fixture must reach calculation rather than fail schema validation');
  assert.equal(harness.notices.length, noticeCount);
  assert.ok([...harness.timers.values()].some((timer) =>
    timer.callback.name === 'get_price' && timer.delay === 60000));
});

test('Columba IDs use the upstream catalog even when the official catalog has extra products', async () => {
  const quote = (v, p) => ({ t: 1, ti: INITIAL_TIME / 1000 - 1, v, p });
  // The December Columba snapshot has 229 IDs. The official feed also lists 飞弹.
  const data = Object.fromEntries(Array.from({ length: 229 }, (_, i) => [i + 1, {}]));
  data[1] = { b: { 1: quote(90, 3027) }, s: { 17: quote(100, 4069) } };
  data[182] = {
    b: { 17: quote(95, 4929) },
    s: { 1: quote(92, 5918), 15: quote(100), 16: quote(100), 21: quote(95, 7294) },
  };
  data[183] = { b: { 17: quote(100) }, s: { 1: quote(100) } };
  const harness = makeHarness([{ data }], { DataUrl: COLUMBA_URL });
  await harness.start();
  const market = harness.plugin.responseData;
  assert.equal(market.发动机.buy.修格里城.price, 3027);
  assert.equal(market.全合成基础油.buy.塔图站.price, 4929);
  assert.equal(market.全合成基础油.sell.岚心城.price, 7056);
  assert.equal(market.全合成基础油.sell.栖羽站.price, 6900);
  assert.deepEqual(Object.keys(market.全合成基础油.sell).sort(), ['修格里城', '岚心城', '栖羽站']);
  assert.equal(market.石油.buy.塔图站.price, 1518);
  assert.equal(market.石油.sell.修格里城.price, 2110);
});

test('商会整批停更时，跨币行情超过十分钟停止推送，超过一小时标注过期缓存', async () => {
  for (const age of [1, 601, 3599, 3601, 86400]) {
    const ti = Math.floor(INITIAL_TIME / 1000) - age;
    const quote = (v, p) => ({ t: 1, ti, v, p });
    // 商会商品 6 红茶、29 啤酒、228 杭白菊。21 是武林源。
    const data = Object.fromEntries(Array.from({ length: 229 }, (_, i) => [i + 1, {}]));
    data[6] = { b: { 1: quote(100) }, s: { 3: quote(120, 1098), 21: quote(149, 2502) } };
    data[29] = { b: { 3: quote(100) }, s: { 1: quote(120, 160) } };
    data[228] = { b: { 21: quote(82, 304) }, s: { 1: quote(120, 1073) } };
    const harness = makeHarness([{ data }], { DataUrl: COLUMBA_URL, JiaoziMarketOpen: true });
    await harness.start();
    for (const name of ['当前行情', '详细行情', '交子']) {
      const reply = await harness.command(name);
      assert.match(reply, /修格里城 往返 武林源/);
      assert.doesNotMatch(reply, /获取失败/);
      if (age > 3600) assert.match(reply, STALE_NOTICE);
      else assert.doesNotMatch(reply, STALE_NOTICE);
    }
    assert.equal(harness.notices.length > 0, age < 600, '商会报价已过去 ' + age + ' 秒');
  }
});

test('武林源商品按交子显示买卖价，普通利润、Steam 群和停更报价不混入交子', async () => {
  const ti = Math.floor(INITIAL_TIME / 1000) - 1;
  const harness = makeHarness([wulinyuanSnapshot(ti), steamSnapshot(ti), wulinyuanSnapshot(ti + 600, 3601)], {
    JiaoziMarketOpen: true, SteamOpen: true, SteamTeamList: ['steam'], ShortTeamList: ['short'],
  });
  await harness.start();
  for (const command of ['时价', '买价', '详价']) {
    const product = await harness.message(command + '杭白菊');
    assert.match(product, /商品购入：\n武林源 82%↓ 时间 .* 15交子/);
    assert.doesNotMatch(product, /利润/);
    const city = await harness.message(command + '武林源');
    assert.match(city, /查询到城市武林源\n\n杭白菊 82%↓ 时间 .* 15交子/);
    assert.match(await harness.message(command + '武林源', 'steam'), /未查询到/);
    const steam = await harness.message(command + '红茶', 'steam');
    assert.match(steam, /修格里城/);
    assert.doesNotMatch(steam, /武林源|交子/);
    if (command !== '买价') {
      assert.match(product, /修格里城 .* 售价 1073/);
      assert.match(await harness.message(command + '红茶'), /武林源 .* 售价 125交子/);
    }
  }
  assert.match(await harness.message('时价杭白菊', 'short'), /武林源 .* 15交子/);
  assert.match(await harness.message('时价武林源', 'short'), /查询到城市武林源/);
  assert.match(await harness.message('时价修格里城', 'short'), /不支持查询该城市/);
  harness.advance(600000);
  await harness.plugin.get_price();
  for (const command of ['时价', '买价', '详价']) {
    assert.doesNotMatch(await harness.message(command + '杭白菊'), /交子/);
    assert.doesNotMatch(await harness.message(command + '红茶'), /交子/);
    assert.match(await harness.message(command + '武林源'), /暂无武林源商品价格/);
  }
});

test('Steam resolves current oil and souvenir names for item lookup', async () => {
  const time = INITIAL_TIME / 1000 - 1;
  const data = steamSnapshot(time);
  const quote = (price) => ({ base_price: price, price, trend: 1, ti: time });
  data.server_trade.全合成基油 = {
    buy: { タトル駅: quote(5188) }, sell: { シュグリシティ: quote(6433) },
  };
  data.server_trade.有楽町記念バッジ = {
    buy: { 黒月有楽町: quote(231) }, sell: { シュグリシティ: quote(337) },
  };
  const harness = makeHarness([data], STEAM_CONFIG);
  await harness.start();
  const market = harness.plugin.responseDataSteam;
  assert.equal(market.全合成基础油.buy.塔图站.price, 5188);
  assert.equal(market.游乐城纪念徽章.buy.黑月游乐城.price, 231);
  assert.match(await harness.message('时价全合成基础油', 'test-steam-group'), /查询到商品全合成基础油/);
});

test('时价雪金 matches the sell-only crafted item 雪金锦袍', async () => {
  const harness = makeHarness([snapshot(INITIAL_TIME / 1000 - 1)]);
  await harness.start();
  assert.equal(Object.keys(harness.plugin.responseData.雪金锦袍.buy).length, 0);
  const item = await harness.message('时价雪金');
  assert.match(item, /查询到商品雪金锦袍/);
  assert.match(item, /商品出售/);
  assert.match(item, /塔图站/);
  assert.match(item, /6916/);
  assert.doesNotMatch(item, /未查询到名为/);
});

for (const [name, corrupt] of [
  ['empty trade data', (data) => { data.server_trade = {}; }],
  ['malformed quote', (data) => { data.server_trade.红茶.buy.修格里城.price = null; }],
]) {
  test(`${name} cannot clear a previously usable snapshot`, async () => {
    const firstTime = INITIAL_TIME / 1000 - 1;
    const invalid = snapshot(firstTime + 700);
    corrupt(invalid);
    const harness = makeHarness([snapshot(firstTime), invalid]);
    await harness.start();
    harness.advance(700000);
    const noticeCount = harness.notices.length;
    await harness.plugin.get_price();
    assert.equal(harness.plugin.responseData.红茶.buy.修格里城.price, 688);
    assert.equal(harness.plugin.responseData.红茶.buy.修格里城.time, firstTime);
    assert.match(await harness.command('当前行情'), /获取失败/);
    assert.match(await harness.message('时价红茶'), /查询到商品红茶/);
    assert.ok([...harness.timers.values()].some((timer) =>
      timer.callback.name === 'get_price' && timer.delay === 60000));
    assert.equal(harness.notices.length, noticeCount);
  });
}

test('Steam success does not hide an official-server failure', async () => {
  const harness = makeHarness([
    new Error('fixture official server unavailable'),
    snapshot(INITIAL_TIME / 1000 - 1, 700),
  ], { SteamOpen: true, SteamTeamList: ['test-steam-group'] });
  await harness.start();
  assert.deepEqual(harness.requests.map((request) => request.url), [OFFICIAL_URL, STEAM_URL]);
  assert.match(await harness.command('当前行情'), /获取失败/);
  const officialItem = await harness.message('时价红茶');
  assert.match(officialItem, /获取失败/);
  assert.doesNotMatch(officialItem, /未查询到名为|查询到商品红茶/);
  assert.equal(harness.plugin.responseDataSteam.红茶.buy.修格里城.price, 700);
  assert.match(await harness.command('当前行情', 'test-steam-group'), /综合利润往返跑商行情/);
  assert.doesNotMatch(await harness.command('当前行情', 'test-steam-group'), /获取失败|尚未就绪/);
  const steamItem = await harness.message('时价红茶', 'test-steam-group');
  assert.match(steamItem, /查询到商品红茶/);
  assert.match(steamItem, /700/);
  assert.ok([...harness.timers.values()].some((timer) =>
    timer.callback.name === 'get_price' && timer.delay === 60000));
});

test('Steam skips an empty-string product without losing valid quotes or mutating the response', async () => {
  const firstTime = INITIAL_TIME / 1000 - 1;
  const first = steamSnapshot(firstTime);
  const next = steamSnapshot(firstTime + 700, 700);
  const originals = [JSON.stringify(first), JSON.stringify(next)];
  const harness = makeHarness([first, next], STEAM_CONFIG);
  await harness.start();
  assert.deepEqual(harness.requests.map((request) => request.url), [STEAM_URL]);
  assert.equal(harness.plugin.responseDataSteam.红茶.buy.修格里城.price, 688);
  assert.equal(harness.plugin.responseDataSteam.坚果.buy.七号自由港.price, 210);
  assert.ok(!('啤酒' in harness.plugin.responseDataSteam));
  assert.ok(!('No.7 BEER' in harness.plugin.responseDataSteam));
  const market = await harness.command('当前行情', 'test-steam-group');
  assert.match(market, /综合利润往返跑商行情/);
  assert.match(market, /路线/);
  assert.doesNotMatch(market, /获取失败|尚未就绪/);
  assert.match(await harness.message('时价红茶', 'test-steam-group'), /查询到商品红茶/);
  assert.match(await harness.message('时价啤酒', 'test-steam-group'), /未查询到名为/);
  assert.ok(harness.logs.some((args) => args.join(' ').includes('No.7 BEER')),
    'The omitted product should be named in the diagnostic log');

  harness.advance(700000);
  await harness.plugin.get_price_steam();
  assert.equal(harness.plugin.responseDataSteam.红茶.buy.修格里城.price, 700);
  assert.equal(harness.plugin.responseDataSteam.红茶.buy.修格里城.time, firstTime + 700);
  assert.doesNotMatch(await harness.command('当前行情', 'test-steam-group'), /获取失败|尚未就绪/);
  assert.deepEqual([JSON.stringify(first), JSON.stringify(next)], originals);
});

for (const [name, corrupt] of [
  ['only empty-string products', (data) => { data.server_trade = { 'No.7 BEER': '' }; }],
  ['null product', (data) => { data.server_trade.ナッツ = null; }],
  ['nonempty string product', (data) => { data.server_trade.ナッツ = 'unavailable'; }],
  ['array product', (data) => { data.server_trade.ナッツ = []; }],
  ['malformed quote', (data) => { data.server_trade.紅茶.buy.シュグリシティ.price = null; }],
]) {
  test(`Steam ${name} preserves its previous cache and retries in 60 seconds`, async () => {
    const firstTime = INITIAL_TIME / 1000 - 1;
    const invalid = steamSnapshot(firstTime + 700, 700);
    corrupt(invalid);
    const harness = makeHarness([steamSnapshot(firstTime), invalid], STEAM_CONFIG);
    await harness.start();
    const previousCache = harness.plugin.responseDataSteam;
    const previousPrices = JSON.stringify(previousCache);
    const previousMarket = (await harness.command('当前行情', 'test-steam-group')).replace(/^<quote\/>/, '');
    const noticeCount = harness.notices.length;
    harness.advance(700000);
    await harness.plugin.get_price_steam();
    assert.equal(harness.plugin.responseDataSteam, previousCache);
    assert.equal(JSON.stringify(harness.plugin.responseDataSteam), previousPrices);
    const market = await harness.command('当前行情', 'test-steam-group');
    assert.match(market, /获取失败/);
    assert.ok(market.endsWith(previousMarket));
    assert.match(await harness.message('时价红茶', 'test-steam-group'), /查询到商品红茶/);
    assert.ok([...harness.timers.values()].some((timer) =>
      timer.callback.name === 'get_price_steam' && timer.delay === 60000));
    assert.equal(harness.notices.length, noticeCount);
  });
}

test('official snapshots use the same empty-string filter and preserve the response object', async () => {
  const data = snapshot(INITIAL_TIME / 1000 - 1);
  data.server_trade.暂无报价商品 = '';
  const original = JSON.stringify(data);
  const harness = makeHarness([data]);
  await harness.start();
  assert.equal(harness.plugin.responseData.红茶.buy.修格里城.price, 688);
  assert.ok(!('暂无报价商品' in harness.plugin.responseData));
  assert.match(await harness.command('当前行情'), /路线/);
  assert.doesNotMatch(await harness.command('当前行情'), /获取失败|尚未就绪/);
  assert.equal(JSON.stringify(data), original);
});

test('disposing a stale plugin cancels retries and prevents further HTTP requests', async () => {
  const harness = makeHarness([snapshot(INITIAL_TIME / 1000 - 1200)]);
  await harness.start();
  assert.ok(harness.timers.size > 0);
  await harness.dispose();
  assert.equal(harness.timers.size, 0);
  await harness.plugin.get_price();
  assert.equal(harness.requests.length, 1);
});

test('an HTTP response arriving after dispose cannot restart timers or publish data', async () => {
  let resolveRequest;
  const harness = makeHarness([() => new Promise((resolve) => { resolveRequest = resolve; })]);
  await harness.start();
  assert.equal(harness.requests.length, 1);
  await harness.dispose();
  resolveRequest(snapshot(INITIAL_TIME / 1000 - 1));
  await harness.flush();
  assert.equal(harness.timers.size, 0);
  assert.equal(harness.notices.length, 0);
  assert.equal(Object.keys(harness.plugin.responseData ?? {}).length, 0);
});

// Optional replay of an independently downloaded response. The capture stays
// outside the committed fixtures and is never fetched by the test process.
if (process.env.MARKET_SNAPSHOT_FILE) {
  for (const state of ['fresh', 'short-stale', 'long-stale']) {
    test(`captured official response: ${state} snapshot serves current market and 时价雪金`, async (t) => {
      const capture = JSON.parse(fs.readFileSync(process.env.MARKET_SNAPSHOT_FILE, 'utf8'));
      const age = state === 'fresh' ? Math.min(120, capture.interval / 2)
        : state === 'short-stale' ? capture.interval + 300 : Math.max(3601, capture.interval + 300);
      if (state === 'short-stale') assert.ok(age <= 3600, 'The short-stale capture must be within one hour');
      const harness = makeHarness([capture]);
      harness.advance((capture.refresh_time + age) * 1000 - INITIAL_TIME);
      await harness.start();
      const market = await harness.command('当前行情');
      const item = await harness.message('时价雪金');
      assert.match(market, /综合利润往返跑商行情/);
      assert.match(market, /路线/);
      assert.match(item, /查询到商品雪金锦袍/);
      assert.doesNotMatch(item, /未查询到名为/);
      assert.doesNotMatch(market, /尚未就绪|获取失败/);
      assert.ok(!harness.logs.some((args) => String(args[0]).includes('Prestige configurtation not found')));
      if (state === 'long-stale') {
        assert.match(market, STALE_NOTICE);
        assert.match(item, STALE_NOTICE);
      } else {
        assert.doesNotMatch(market, STALE_NOTICE);
        assert.doesNotMatch(item, STALE_NOTICE);
      }
      if (state !== 'fresh') {
        assert.equal(harness.notices.length, 0);
        assert.ok([...harness.timers.values()].every((timer) => timer.delay <= 60000),
          'Stale official quotes must not schedule market alerts');
      }
      t.diagnostic(`Loaded ${Object.keys(harness.plugin.responseData).length} products; ${market}`);
      t.diagnostic(item);
    });
  }
}

if (process.env.MARKET_STEAM_SNAPSHOT_FILE) {
  for (const state of ['fresh', 'short-stale', 'long-stale']) {
    test(`captured Steam response: ${state} snapshot serves current market and 时价红茶`, async (t) => {
      const capture = JSON.parse(fs.readFileSync(process.env.MARKET_STEAM_SNAPSHOT_FILE, 'utf8'));
      const original = JSON.stringify(capture);
      const age = state === 'fresh' ? Math.min(120, capture.interval / 2)
        : state === 'short-stale' ? capture.interval + 300 : Math.max(3601, capture.interval + 300);
      if (state === 'short-stale') assert.ok(age <= 3600, 'The short-stale capture must be within one hour');
      const harness = makeHarness([capture], STEAM_CONFIG);
      harness.advance((capture.refresh_time + age) * 1000 - INITIAL_TIME);
      await harness.start();
      const market = await harness.command('当前行情', 'test-steam-group');
      const item = await harness.message('时价红茶', 'test-steam-group');
      assert.match(market, /综合利润往返跑商行情/);
      assert.match(market, /路线/);
      assert.match(item, /查询到商品红茶/);
      assert.doesNotMatch(market, /尚未就绪|获取失败/);
      assert.doesNotMatch(item, /未查询到名为|获取失败/);
      assert.equal(JSON.stringify(capture), original);
      if (state === 'long-stale') {
        assert.match(market, STALE_NOTICE);
        assert.match(item, STALE_NOTICE);
      } else {
        assert.doesNotMatch(market, STALE_NOTICE);
        assert.doesNotMatch(item, STALE_NOTICE);
      }
      if (state !== 'fresh') {
        assert.equal(harness.notices.length, 0);
        assert.ok([...harness.timers.values()].every((timer) => timer.delay <= 60000),
          'Stale Steam quotes must not schedule market alerts');
      }
      t.diagnostic(`Loaded ${Object.keys(harness.plugin.responseDataSteam).length} Steam products; ${market}`);
      t.diagnostic(item);
    });
  }
}
