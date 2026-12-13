import { Context, Schema, h, Bot, Dict } from 'koishi'
import { cityList, cityItemList,cityListSteam } from './data/cicies'
import { products_default } from './data/data'
import { products_default_steam } from './data/data-steam'
import { intervalTime } from './utils/time'
import axios from 'axios';
import { GetPricesProducts } from './interfaces/get-prices';
import { convertFirebaseDataToGetPricesData,convertFirebaseDataToGetPricesDataNew,latestQuoteTime } from './utils/price-api-utils'
import { calculateOneGraphBuyCombinations,getOneGraphRecommendation,calculateGeneralProfitIndex,formatRoundTripLine } from './utils/route-page-utils'
import { BotConfigSteam, BotConfigNoReturnBargainSteam } from './interfaces/player-config';
import { CITIESSTEAM } from './data/cicies';
import { OnegraphRecommendations,OnegraphBuyCombinationStats,OnegraphTopProfit,OnegraphTopProfitItem,OnegraphTopProfitSortedBy } from './interfaces/route-page';
import { replaceKeysAndValues,items_chinese,items_japanese,citys_chinese,citys_japanese } from './data/translate';
import { COLUMBA_PRODUCTS, PRODUCTS } from './data/products';
import { updata_columba_data } from './data/get-data';
import { cityItems_set } from './data/cicies';
import { toSimplified } from './utils/chinese';
import { filterWulinyuanQuotes, jiaoziDivisor, wulinyuanQuoteCycles, type MixedPair, type MixedRoute } from './utils/mixed-route';
import { wulinyuan } from './data/trade-catalog';
import { DEFAULT_TRADE_PROFILE_URL, formatPlan, marketHaggle, registerPersonalTrade, isPersonalTradeMessage, shortDetailDenial } from './personal-trade';
import { graduateProfile } from './data/graduate-profile';
import { planPublicRoutes } from './utils/personal-route';
import { TRADE_OWNER_QQ } from './trade-access';
import { isWulinyuanControlMessage, registerWulinyuanControl, wulinyuanSettings, type WulinyuanMode } from './wulinyuan-control';

export const name = 'resonance-columba-bot'

export interface Config {
  QQID: string
  DataUrl: string
  TimerTime: number
  SmallPrice: number
  BigPrice: number
  LowSmallPrice: number
  LowBigPrice: number
  ShortTeamList: Array<string>
  TeamList: Array<string>
  ErrorTeamList: Array<string>
  MaxTeamList: Array<string>
  ErrorItemList: Array<string>
  SteamOpen: boolean
  SteamTeamList: Array<string>
  TradeProfileUrl?: string
  JiaoziMarketOpen: boolean
  SpecialCurrencyMarketOpen: Dict<boolean>
  ItemSendList: Dict<Dict<ConfigItemList,string> , string>
  StartUrl: string
}

export interface ConfigItemList {
  variation:Array<number>
  type:string
  city:Array<string>
  send:boolean
}

var qqID = ""

var getDataUrl = "";


export var errorNum = 0

export const ConfigItemList: Schema<ConfigItemList> = Schema.object({
  variation: Schema.array(Schema.number()).description("幅度阈值"),
  type: Schema.string().description("购买幅度还是出售幅度（填写 buy / sell)"),
  city: Schema.array(Schema.string()).description("城市名称"),
  send: Schema.boolean().default(false).description("是否@全体")
})

export const Config: Schema<Config> = Schema.object({
  QQID: Schema.string().description("机器人QQ号"),
  DataUrl: Schema.string().description("数据获取来源"),
  TimerTime: Schema.number().default(1).description("数据刷新时间（单位：分）"),
  SmallPrice: Schema.number().default(7500).description("小行情判断阈值"),
  BigPrice: Schema.number().default(7800).description("大行情判断阈值"),
  LowSmallPrice: Schema.number().default(7e3).description("无海角小行情判断阈值"),
  LowBigPrice: Schema.number().default(7300).description("无海角大行情判断阈值"),
  ShortTeamList: Schema.array(Schema.string()).default([]).description("极简模式群组列表"),
  TeamList: Schema.array(Schema.string()).default([]).description("行情通知广播群组列表"),
  ErrorTeamList: Schema.array(Schema.string()).default([]).description("错误提醒广播群组列表"),
  MaxTeamList: Schema.array(Schema.string()).default([]).description("@全体大行情通知群组列表"),
  ErrorItemList: Schema.array(Schema.string()).default([]).description("屏蔽商品名称列表"),
  SteamOpen:Schema.boolean().default(false).description("是否开启steam服行情"),
  SteamTeamList: Schema.array(Schema.string()).default([]).description("steam服群组列表"),
  TradeProfileUrl: Schema.string().default(DEFAULT_TRADE_PROFILE_URL).description("跑商配置页的 HTTPS 地址，默认用 Deck Builder。留空则不提供配置页链接。"),
  JiaoziMarketOpen: Schema.boolean().default(true).description("自动模式下是否启用武林源和交子行情。管理员可用「武林源开启」或「武林源关闭」手动覆盖"),
  SpecialCurrencyMarketOpen: Schema.dict(Schema.boolean()).default({ 交子: true }).description("自动模式下可按内部 key、货币名或城市名设置开关，任一项关闭时优先关闭"),
  ItemSendList: Schema.dict(Schema.dict(ConfigItemList.description("商品名称"), Schema.string()).description("群号"), Schema.string()).description("商品行情通告表"),
  StartUrl: Schema.string().description("启动APIURL，默认留空")
})

var ItemSendList

var output_str = ""

var low_output_str = ""

var small_output_str = "";

var short_output_str = "";

var output_str_steam = ""

var low_output_str_steam = ""

var small_output_str_steam = "";

var short_output_str_steam = "";

// 按快照复用公共榜已算出的三种跨币排名。刷新失败回滚报价时，指令也回到原来的结果。
const mixedBySnapshot = new WeakMap<GetPricesProducts, MixedPair[]>();

type ShortMarketOutput = string | { shortOutput: string; restrictedOutput: string };

function shortMarketText(result: ShortMarketOutput, restricted = false) {
  if (typeof result === "string") return result;
  return restricted ? result.restrictedOutput : result.shortOutput;
}

var mixed_total_first_output_str = "跨币行情暂无数据";

var mixed_total_first_short_output_str: ShortMarketOutput = "跨币行情暂无数据";

var mixed_jiaozi_first_output_str = "跨币行情暂无数据";

var mixed_jiaozi_first_short_output_str: ShortMarketOutput = "跨币行情暂无数据";

var mixed_tiemeng_first_output_str = "跨币行情暂无数据";

var mixed_tiemeng_first_short_output_str: ShortMarketOutput = "跨币行情暂无数据";

var xiuwu_output_str = "修武行情暂无数据";

var xiuwu_short_output_str: ShortMarketOutput = "修武行情暂无数据";

var xiuwu_total_output_str = "修武行情暂无数据";

var xiuwu_total_short_output_str: ShortMarketOutput = "修武行情暂无数据";

var xiuwu_tiemeng_output_str = "修武行情暂无数据";

var xiuwu_tiemeng_short_output_str: ShortMarketOutput = "修武行情暂无数据";



export var responseData: GetPricesProducts
export var responseDataSteam: GetPricesProducts
export var responseDataJiaozi: GetPricesProducts


var intervalID

var intervalIDSteam

var intervalID2;

var updataFlag = true

var updataNum = 0

var ShortTeamList = [];

var TeamList: string[] = []

var MaxTeamList: string[] = []

var ErrorTeamList = ['838573532']

var ErrorItemList = []

var ItemMaxPrice;

var ItemMaxPriceSteam;

var SteamTeamList = [];

var JiaoziMarketOpen = true;

var SpecialCurrencyMarketOpen: Dict<boolean> = {};
let wulinyuanMode: WulinyuanMode = 'auto';
// 休市或手动关闭时仍记录最新买价时间。候选报价和当前对外使用的报价分开。
let wulinyuanSnapshot: ReturnType<typeof filterWulinyuanQuotes> = { prices: {}, lastBuy: 0 };

const adminQQList = [TRADE_OWNER_QQ];

function isAdminSession(session) {
  return adminQQList.includes(session?.userId);
}

function isShortTeamRestricted(session) {
  return !isAdminSession(session) && ShortTeamList.indexOf(session.channelId) !== -1;
}

const defaultProductNames = new Set<string>(products_default.map((product) => product.name));
const steamProductNames = new Set<string>(products_default_steam.map((product) => product.name));

type MixedCurrencyMarketMode = "mixed-total-first" | "mixed-jiaozi-first" | "mixed-tiemeng-first";
type MixedCurrencySortBy = "total" | "jiaozi" | "tiemeng";
type ShortcutMode = "0" | "1" | "2";

interface SpecialCurrencyMarketConfig {
  key: string;
  cityName: string;
  currencyName: string;
  baseCurrencyName: string;
  commandKeywords: string[];
  cityKeywords: string[];
  maxRestock: number;
  priceDivisorFromBase: number;
  defaultOpen: boolean;
}

const specialCurrencyMarkets: SpecialCurrencyMarketConfig[] = [
  {
    key: "jiaozi",
    cityName: wulinyuan,
    currencyName: "交子",
    baseCurrencyName: "铁盟币",
    commandKeywords: ["交子", "武林"],
    cityKeywords: ["武林源", "武林"],
    maxRestock: graduateProfile.maxRestock,
    priceDivisorFromBase: jiaoziDivisor,
    defaultOpen: true,
  },
];

const jiaoziMarketConfig = specialCurrencyMarkets[0];
const wulinyuanCityName = jiaoziMarketConfig.cityName;
const wulinyuanMaxRestock = jiaoziMarketConfig.maxRestock;
const xiuwuCityName = "修格里城";
const xiuwuCommandName = "修武";

function removeProductsWithUnknownBuyCities(goodsData: GetPricesProducts, knownCities: string[], knownProductNames: Set<string>) {
  const knownTradeCities = new Set<string>(knownCities);
  for (const goodsName in goodsData) {
    if (knownProductNames.has(goodsName))
      continue;
    const buyData = goodsData[goodsName]?.buy;
    if (!buyData || Object.keys(buyData).length === 0) {
      delete goodsData[goodsName];
      continue;
    }
    if (Object.keys(buyData).some((cityName) => !knownTradeCities.has(cityName))) {
      delete goodsData[goodsName];
    }
  }
  return goodsData;
}

function specialMarketMatchesCommand(market: SpecialCurrencyMarketConfig, command: string) {
  return market.commandKeywords.some((keyword) => command.includes(keyword));
}

function specialMarketMatchesCity(market: SpecialCurrencyMarketConfig, item: string) {
  return market.cityKeywords.some((keyword) => keyword.includes(item) || item.includes(keyword));
}

function convertBasePriceToSpecialCurrency(price: number, market: SpecialCurrencyMarketConfig) {
  return Math.round(price / market.priceDivisorFromBase);
}

function formatSpecialCurrencyPrice(price: number, market: SpecialCurrencyMarketConfig) {
  return `${convertBasePriceToSpecialCurrency(price, market)}${market.currencyName}`;
}

function isSpecialCurrencyMarketEnabled(market: SpecialCurrencyMarketConfig) {
  if (market.key === jiaoziMarketConfig.key) {
    if (wulinyuanMode !== 'auto') return wulinyuanMode === 'open';
    if (!JiaoziMarketOpen) return false;
  }
  // 同时支持按内部 key、货币名或城市名开关；冲突时关闭优先。
  const switches = SpecialCurrencyMarketOpen ?? {};
  const values = [switches[market.key], switches[market.currencyName], switches[market.cityName]];
  if (values.some((value) => value === false)) {
    return false;
  }
  if (values.some((value) => value === true)) {
    return true;
  }
  if (market.key === jiaoziMarketConfig.key) {
    return JiaoziMarketOpen;
  }
  return market.defaultOpen;
}

function getEnabledSpecialCurrencyMarkets() {
  return specialCurrencyMarkets.filter((market) => isSpecialCurrencyMarketEnabled(market));
}

// 关闭期间也从同一份行情读取武林源，无需加请求或等下一轮才能恢复。
const specialCityList = [...cityList, ...specialCurrencyMarkets.map(market => market.cityName)];

function resetSpecialCurrencyMarketOutputs(enabled: boolean) {
  const jiaoziClosedText = enabled ? '' : `${jiaoziMarketConfig.currencyName}行情已关闭`;
  const xiuwuClosedText = enabled ? '' : `${xiuwuCommandName}行情已关闭`;
  mixed_total_first_output_str = jiaoziClosedText;
  mixed_total_first_short_output_str = jiaoziClosedText;
  mixed_jiaozi_first_output_str = jiaoziClosedText;
  mixed_jiaozi_first_short_output_str = jiaoziClosedText;
  mixed_tiemeng_first_output_str = jiaoziClosedText;
  mixed_tiemeng_first_short_output_str = jiaoziClosedText;
  xiuwu_output_str = xiuwuClosedText;
  xiuwu_short_output_str = xiuwuClosedText;
  xiuwu_total_output_str = xiuwuClosedText;
  xiuwu_total_short_output_str = xiuwuClosedText;
  xiuwu_tiemeng_output_str = xiuwuClosedText;
  xiuwu_tiemeng_short_output_str = xiuwuClosedText;
}

function activeWulinyuanPrices() {
  return isSpecialCurrencyMarketEnabled(jiaoziMarketConfig) && responseDataJiaozi && Object.keys(responseDataJiaozi).length
    ? responseDataJiaozi : undefined;
}

function getMixedCurrencyMarketOutput(goodsData: GetPricesProducts, sortBy: MixedCurrencySortBy) {
  // 0/1/2 三种模式只改变排序目标，不改变往返计算流程。
  if (sortBy === "total") {
    return getWulinyuanRouteOutput(goodsData, "mixed-total-first");
  }
  return getWulinyuanRouteOutput(goodsData, sortBy === "jiaozi" ? "mixed-jiaozi-first" : "mixed-tiemeng-first");
}

function findBestWulinyuanPair(goodsData: GetPricesProducts, totalRestock: number, mode: MixedCurrencyMarketMode, candidateCities = cityList) {
  const key = mode === "mixed-total-first" ? "byRestock" : mode === "mixed-jiaozi-first" ? "jiaozi" : "tiemeng";
  let best: MixedRoute | undefined;
  let primary = 0;
  for (const pair of mixedBySnapshot.get(goodsData) ?? []) {
    if (!candidateCities.includes(pair.from)) continue;
    const route = pair[key][totalRestock];
    if (!route) continue;
    const share = key === "byRestock" ? 1 : route.mixed[key] / route.profit;
    const score = route.efficiency * share;
    if (!best || score > primary || (score === primary && route.efficiency > best.efficiency)) {
      best = route;
      primary = score;
    }
  }
  if (!best) return;
  return {
    route: best, cityName: best.from, jiaoziRoute: best.go, tiemengRoute: best.back,
    primary, secondary: best.efficiency,
    jiaoziGeneralProfitIndex: best.mixed.jiaoziScore, tiemengGeneralProfitIndex: best.mixed.tiemengScore,
    totalGeneralProfitIndex: best.score,
  };
}

function getSpecialCurrencyOutputTitle(market: SpecialCurrencyMarketConfig, mode: MixedCurrencyMarketMode, firstOnly = false) {
  if (mode === "mixed-total-first") {
    return firstOnly ? `${market.currencyName}往返跑商行情第一名——总和优先` : `${market.currencyName}往返跑商行情——总和优先`;
  }
  if (mode === "mixed-jiaozi-first") {
    return firstOnly ? `${market.currencyName}往返跑商行情第一名——${market.currencyName}优先` : `${market.currencyName}往返跑商行情——${market.currencyName}优先`;
  }
  return firstOnly ? `${market.currencyName}往返跑商行情第一名——${market.baseCurrencyName}优先` : `${market.currencyName}往返跑商行情——${market.baseCurrencyName}优先`;
}

function getWulinyuanOutputTitle(mode: MixedCurrencyMarketMode, firstOnly = false) {
  return getSpecialCurrencyOutputTitle(jiaoziMarketConfig, mode, firstOnly);
}

function getSpecialCurrencyDetailCommandHint(market: SpecialCurrencyMarketConfig, mode: MixedCurrencyMarketMode) {
  if (mode === "mixed-total-first") {
    return `具体排行请使用指令 详细行情 ${market.currencyName} 0 查看`;
  }
  if (mode === "mixed-jiaozi-first") {
    return `具体排行请使用指令 详细行情 ${market.currencyName} 1 查看`;
  }
  return `具体排行请使用指令 详细行情 ${market.currencyName} 2 查看`;
}

function getWulinyuanDetailCommandHint(mode: MixedCurrencyMarketMode) {
  return getSpecialCurrencyDetailCommandHint(jiaoziMarketConfig, mode);
}

function getXiuwuDetailCommandHint(mode: MixedCurrencyMarketMode) {
  if (mode === "mixed-total-first") {
    return `具体排行请使用指令 详细行情 ${xiuwuCommandName}0 查看`;
  }
  if (mode === "mixed-tiemeng-first") {
    return `具体排行请使用指令 详细行情 ${xiuwuCommandName}2 查看`;
  }
  return `具体排行请使用指令 详细行情 ${xiuwuCommandName}1 查看`;
}

function formatWulinyuanPairBargainLabel(pair: ReturnType<typeof findBestWulinyuanPair>) {
  return marketHaggle(pair.route);
}

function getWulinyuanRouteOutput(goodsData: GetPricesProducts, mode: MixedCurrencyMarketMode, options: { candidateCities?: string[], titlePrefix?: string, shortTitle?: string, detailHint?: string, emptyText?: string } = {}) {
  if (!goodsData || Object.keys(goodsData).length === 0) {
    const emptyText = options.emptyText ?? "武林源行情暂无数据";
    return { output: emptyText, first: emptyText };
  }
  const candidateCities = options.candidateCities ?? cityList;
  const lines = [];
  let best = null;
  for (let restock = 0; restock <= wulinyuanMaxRestock; restock++) {
    const pair = findBestWulinyuanPair(goodsData, restock, mode, candidateCities);
    if (!pair) continue;
    if (!best || pair.primary > best.primary || pair.primary === best.primary && pair.secondary > best.secondary) {
      best = { primary: pair.primary, secondary: pair.secondary, lineIndex: lines.length };
    }
    lines.push(`${restock}书路线 总和综合参考利润 ${pair.totalGeneralProfitIndex} ${jiaoziMarketConfig.currencyName}综合参考利润 ${pair.jiaoziGeneralProfitIndex} ${jiaoziMarketConfig.baseCurrencyName}综合参考利润 ${pair.tiemengGeneralProfitIndex} ${pair.jiaoziRoute.restock}+${pair.tiemengRoute.restock} ${formatWulinyuanPairBargainLabel(pair)} ${pair.cityName} 往返 ${wulinyuanCityName}`);
  }
  if (lines.length === 0) {
    const emptyText = options.emptyText ?? "武林源行情暂无可用路线";
    return { output: emptyText, first: emptyText };
  }
  const topLine = lines[best?.lineIndex ?? 0];
  const title = options.titlePrefix ?? getWulinyuanOutputTitle(mode);
  const shortTitle = options.shortTitle ?? getWulinyuanOutputTitle(mode, true);
  const detailHint = options.detailHint ?? getWulinyuanDetailCommandHint(mode);
  return {
    output: `${title} 贸易${graduateProfile.tradeLevel}级 满声望 满共振 ${graduateProfile.maxLot}货仓\n` + lines.join("\n"),
    first: {
      shortOutput: `${shortTitle}\n\n${topLine}\n\n${detailHint}`,
      restrictedOutput: `${shortTitle}\n\n${topLine}`,
    },
  };
}

function getXiuwuRouteOutput(goodsData: GetPricesProducts, mode: MixedCurrencyMarketMode) {
  // 修武固定只看修格里城和武林源之间的往返，其余计算公式沿用交子行情逻辑。
  const modeLabel = mode === "mixed-total-first" ? "总和优先" : mode === "mixed-tiemeng-first" ? `${jiaoziMarketConfig.baseCurrencyName}优先` : `${jiaoziMarketConfig.currencyName}优先`;
  return getWulinyuanRouteOutput(goodsData, mode, {
    candidateCities: [xiuwuCityName],
    titlePrefix: `${xiuwuCommandName}往返跑商行情——${modeLabel}`,
    shortTitle: `${xiuwuCommandName}往返跑商行情第一名——${modeLabel}`,
    detailHint: getXiuwuDetailCommandHint(mode),
    emptyText: `${xiuwuCommandName}行情暂无可用路线`,
  });
}

function getXiuwuMarketCommandOutput(content: string, detailMode: boolean) {
  const command = toSimplified(content);
  if (!command.includes(xiuwuCommandName)) {
    return null;
  }
  if (!isSpecialCurrencyMarketEnabled(jiaoziMarketConfig)) {
    return `${xiuwuCommandName}行情已关闭`;
  }
  if (command.includes(`${xiuwuCommandName}0`) || command.includes(`${xiuwuCommandName} 0`)) {
    return detailMode ? xiuwu_total_output_str : shortMarketText(xiuwu_total_short_output_str);
  }
  if (command.includes(`${xiuwuCommandName}2`) || command.includes(`${xiuwuCommandName} 2`)) {
    return detailMode ? xiuwu_tiemeng_output_str : shortMarketText(xiuwu_tiemeng_short_output_str);
  }
  // 修武和修武1默认按交子优先，和交子简写入口保持一致。
  return detailMode ? xiuwu_output_str : shortMarketText(xiuwu_short_output_str);
}

function getWulinyuanMarketCommandOutput(content: string, detailMode: boolean, restricted = false) {
  const command = toSimplified(content);
  if (!specialMarketMatchesCommand(jiaoziMarketConfig, command)) {
    return null;
  }
  if (!isSpecialCurrencyMarketEnabled(jiaoziMarketConfig)) {
    return `${jiaoziMarketConfig.currencyName}行情已关闭`;
  }

  // 交子0=总和优先，交子1=交子优先，交子2=铁盟币优先；不写数字默认总和优先。
  if (command.includes("0")) {
    return detailMode ? mixed_total_first_output_str : shortMarketText(mixed_total_first_short_output_str, restricted);
  }
  if (command.includes("1")) {
    return detailMode ? mixed_jiaozi_first_output_str : shortMarketText(mixed_jiaozi_first_short_output_str, restricted);
  }
  if (command.includes("2")) {
    return detailMode ? mixed_tiemeng_first_output_str : shortMarketText(mixed_tiemeng_first_short_output_str, restricted);
  }

  if (command.includes(jiaoziMarketConfig.baseCurrencyName.slice(0, 2))) {
    const baseCurrencyIndex = command.indexOf(jiaoziMarketConfig.baseCurrencyName.slice(0, 2));
    const specialCurrencyIndex = command.indexOf(jiaoziMarketConfig.currencyName);
    const tiemengFirst = command.includes(`${jiaoziMarketConfig.baseCurrencyName.slice(0, 2)}优先`) || command.includes(`${jiaoziMarketConfig.baseCurrencyName}优先`) || baseCurrencyIndex >= 0 && (specialCurrencyIndex < 0 || baseCurrencyIndex < specialCurrencyIndex);
    if (tiemengFirst) {
      return detailMode ? mixed_tiemeng_first_output_str : shortMarketText(mixed_tiemeng_first_short_output_str, restricted);
    }
    return detailMode ? mixed_jiaozi_first_output_str : shortMarketText(mixed_jiaozi_first_short_output_str, restricted);
  }

  return detailMode ? mixed_total_first_output_str : shortMarketText(mixed_total_first_short_output_str, restricted);
}

function getSpecialCurrencyShortcutOutput(market: SpecialCurrencyMarketConfig, mode: ShortcutMode, first: string) {
  // 简写入口只返回短行情，避免和旧的“当前行情”详细入口混在一起。
  if (mode === "0") {
    return `${first}\n\n其他优先级请使用 ${market.currencyName} 或 ${market.currencyName}2 查看`;
  }
  if (mode === "2") {
    return `${first}\n\n其他优先级请使用 ${market.currencyName} 或 ${market.currencyName}0 查看`;
  }
  return `${first}\n\n其他优先级请使用 ${market.currencyName}0 或 ${market.currencyName}2 查看`;
}

function getWulinyuanShortcutOutput(mode: ShortcutMode, restricted: boolean) {
  if (!isSpecialCurrencyMarketEnabled(jiaoziMarketConfig)) return shortMarketText(mixed_total_first_short_output_str, restricted);
  const first = mode === "0" ? mixed_total_first_short_output_str
    : mode === "2" ? mixed_tiemeng_first_short_output_str : mixed_jiaozi_first_short_output_str;
  return getSpecialCurrencyShortcutOutput(jiaoziMarketConfig, mode, shortMarketText(first, restricted));
}

function getSpecialCurrencySellPriceLine(market: SpecialCurrencyMarketConfig, goodsName: string, goodsData: GetPricesProducts) {
  if (!isSpecialCurrencyMarketEnabled(market)) {
    return "";
  }
  // 商品价格查询单独补充武林源售价，不把武林源混入旧行情数据。
  const sellData = goodsData?.[goodsName]?.sell?.[market.cityName];
  if (!sellData?.price) {
    return "";
  }
  const trend = sellData.variation + "%";
  const trendUpdown = sellData.trend === "up" ? "↑" : "↓";
  const time = intervalTime(sellData.time);
  return `${market.cityName} ${trend}${trendUpdown} 时间 ${time} 售价 ${formatSpecialCurrencyPrice(sellData.price, market)}\n`;
}

function getWulinyuanSellPriceLine(goodsName: string, steam: boolean) {
  return steam ? "" : getSpecialCurrencySellPriceLine(jiaoziMarketConfig, goodsName, responseDataJiaozi);
}

function getSpecialCurrencyBuyPriceLine(market: SpecialCurrencyMarketConfig, goodsName: string, goodsData: GetPricesProducts, label = goodsName) {
  if (!isSpecialCurrencyMarketEnabled(market)) {
    return "";
  }
  // 查询武林源出售商品时同样只读交子缓存，避免污染旧城市价格表。
  const buyData = goodsData?.[goodsName]?.buy?.[market.cityName];
  if (!buyData?.price) {
    return "";
  }
  const trend = buyData.variation + "%";
  const trendUpdown = buyData.trend === "up" ? "↑" : "↓";
  const time = intervalTime(buyData.time);
  return `${label} ${trend}${trendUpdown} 时间 ${time} ${formatSpecialCurrencyPrice(buyData.price, market)}\n`;
}

function getWulinyuanBuyPriceLine(goodsName: string, steam: boolean) {
  // 按商品查时显示站名。交子买价只用于展示，不参与下方铁盟币的单件利润计算。
  return steam ? "" : getSpecialCurrencyBuyPriceLine(jiaoziMarketConfig, goodsName, responseDataJiaozi, wulinyuan);
}

function getSpecialCurrencyCityPriceOutput(market: SpecialCurrencyMarketConfig, item: string, goodsData: GetPricesProducts) {
  if (!isSpecialCurrencyMarketEnabled(market)) {
    return "";
  }
  // 只在明确查询武林源城市时接管城市查询，不影响旧 cityItemList。
  if (!specialMarketMatchesCity(market, item)) {
    return "";
  }
  const goodsLines = Object.keys(goodsData ?? {})
    .map((goodsName) => getSpecialCurrencyBuyPriceLine(market, goodsName, goodsData))
    .filter((line) => line !== "");
  if (goodsLines.length === 0) {
    return `查询到城市${market.cityName}\n\n暂无${market.cityName}商品价格数据。`;
  }
  return `查询到城市${market.cityName}\n\n${goodsLines.join("")}`;
}

function getWulinyuanCityPriceOutput(item: string, steam: boolean) {
  return steam ? "" : getSpecialCurrencyCityPriceOutput(jiaoziMarketConfig, item, responseDataJiaozi);
}

function getWulinyuanReturnDebugLines(goodsData: GetPricesProducts) {
  const goods = Object.keys(goodsData).filter(name => goodsData[name].buy?.[wulinyuan]?.price);
  const paired = mixedBySnapshot.get(goodsData) ?? [];
  const viable = paired.filter(pair => pair.byRestock.some(Boolean));
  return [
    `回程商品：${goods.join("、") || "无"}`,
    `参与计算的城市：${paired.length}，两币均有净收益：${viable.length}`,
  ];
}

function getWulinyuanRestockPeakDebugLines(goodsData: GetPricesProducts) {
  // 调试用：扫描配置的书数上限，观察综合参考利润何时到达峰值或首次下降。
  const modes = [
    { name: "总和优先", mode: "mixed-total-first" as const },
    { name: `${jiaoziMarketConfig.currencyName}优先`, mode: "mixed-jiaozi-first" as const },
    { name: `${jiaoziMarketConfig.baseCurrencyName}优先`, mode: "mixed-tiemeng-first" as const },
  ];
  return modes.map(({ name, mode }) => {
    let peak = null;
    let firstDrop = null;
    let prev = null;
    for (let restock = 0; restock <= wulinyuanMaxRestock; restock++) {
      const pair = findBestWulinyuanPair(goodsData, restock, mode);
      if (!pair) {
        continue;
      }
      const value = mode === "mixed-total-first" ? pair.totalGeneralProfitIndex : mode === "mixed-jiaozi-first" ? pair.jiaoziGeneralProfitIndex : pair.tiemengGeneralProfitIndex;
      if (!peak || value > peak.value) {
        peak = { restock, value, pair };
      }
      if (!firstDrop && prev && value < prev.value) {
        firstDrop = { restock, value, prevRestock: prev.restock, prevValue: prev.value };
      }
      prev = { restock, value };
    }
    if (!peak) {
      return `${name}转折：无可用路线`;
    }
    const dropText = firstDrop ? `，首次下降 ${firstDrop.prevRestock}书${firstDrop.prevValue}->${firstDrop.restock}书${firstDrop.value}` : `，${wulinyuanMaxRestock}书内未下降`;
    return `${name}峰值：${peak.restock}书 ${peak.value} ${peak.pair.jiaoziRoute.restock}+${peak.pair.tiemengRoute.restock} ${peak.pair.cityName}${dropText}`;
  });
}

function formatWulinyuanRouteDetail(route: MixedRoute['go'], go: boolean) {
  const items = route.combinations.map(item => item.name + "×" + item.buyLot).join("、");
  const cost = go ? "铁盟币" : "交子";
  const income = go ? "交子" : "铁盟币";
  return `${route.restock}书 ${items}，预计花费${route.cost.toFixed(1)}${cost}，收到${route.income.toFixed(1)}${income}`;
}

function getWulinyuanBestRouteDetailDebugLines(goodsData: GetPricesProducts) {
  // 调试用：展示总和优先模式下当前最优往返解的完整两段数据。
  let best = null;
  for (let restock = 0; restock <= wulinyuanMaxRestock; restock++) {
    const pair = findBestWulinyuanPair(goodsData, restock, "mixed-total-first");
    if (!pair) {
      continue;
    }
    if (!best || pair.primary > best.primary) {
      best = pair;
    }
  }
  if (!best) {
    return ["当前最优解详情：无可用路线"];
  }
  return [
    `当前最优解详情：${best.cityName} 往返 ${wulinyuanCityName}`,
    `净收益：${jiaoziMarketConfig.currencyName}${best.route.mixed.jiaozi.toFixed(1)} ${jiaoziMarketConfig.baseCurrencyName}${best.route.mixed.tiemeng.toFixed(1)} 总和综合参考利润${best.totalGeneralProfitIndex} ${formatWulinyuanPairBargainLabel(best)}`,
    `去程：${formatWulinyuanRouteDetail(best.jiaoziRoute, true)}`,
    `回程：${formatWulinyuanRouteDetail(best.tiemengRoute, false)}`,
  ];
}

function getWulinyuanMarketDebugOutput() {
  // 交子调试/交子测试入口，聚合缓存状态、筛选统计和最优解详情。
  if (!isSpecialCurrencyMarketEnabled(jiaoziMarketConfig)) {
    return `${jiaoziMarketConfig.currencyName}行情已关闭`;
  }
  const goodsData = responseDataJiaozi;
  if (!goodsData || Object.keys(goodsData).length === 0) {
    return [
      "交子行情调试",
      "没有有效的武林源进货报价。",
      `短行情缓存：${shortMarketText(mixed_total_first_short_output_str)}`,
      `总和优先缓存：${shortMarketText(mixed_total_first_short_output_str)}`,
      `${jiaoziMarketConfig.currencyName}优先缓存：${shortMarketText(mixed_jiaozi_first_short_output_str)}`,
      `${jiaoziMarketConfig.baseCurrencyName}优先缓存：${shortMarketText(mixed_tiemeng_first_short_output_str)}`,
    ].join("\n");
  }

  let buyWulinyuanCount = 0;
  let sellWulinyuanCount = 0;
  let roundWulinyuanCount = 0;
  for (const goodsName in goodsData) {
    const goods = goodsData[goodsName];
    const hasBuyWulinyuan = !!goods?.buy?.[wulinyuanCityName]?.price;
    const hasSellWulinyuan = !!goods?.sell?.[wulinyuanCityName]?.price;
    if (hasBuyWulinyuan) buyWulinyuanCount++;
    if (hasSellWulinyuan) sellWulinyuanCount++;
    if (hasBuyWulinyuan && hasSellWulinyuan) roundWulinyuanCount++;
  }

  const restock = 1;
  const jiaoziBest = findBestWulinyuanPair(goodsData, restock, "mixed-jiaozi-first");
  const tiemengBest = findBestWulinyuanPair(goodsData, restock, "mixed-tiemeng-first");
  const pairedCities = (mixedBySnapshot.get(goodsData) ?? []).map(pair => pair.byRestock[restock]).filter(Boolean);
  const topCities = pairedCities.sort((a, b) => b.efficiency - a.efficiency).slice(0, 10)
    .map(route => `${route.from} 交子折算${route.mixed.jiaoziScore} 铁盟币${route.mixed.tiemengScore}`);

  return [
    "交子行情调试",
    `商品总数：${Object.keys(goodsData).length}`,
    `武林源出售商品：${buyWulinyuanCount}`,
    `武林源收购商品：${sellWulinyuanCount}`,
    `武林源同时买卖商品：${roundWulinyuanCount}`,
    ...getWulinyuanReturnDebugLines(goodsData),
    ...getWulinyuanRestockPeakDebugLines(goodsData),
    ...getWulinyuanBestRouteDetailDebugLines(goodsData),
    `1书最佳交子指数：${jiaoziBest?.jiaoziGeneralProfitIndex ?? "无"}`,
    `1书最佳铁盟币指数：${tiemengBest?.tiemengGeneralProfitIndex ?? "无"}`,
    `1书可往返城市数：${pairedCities.length}`,
    topCities.length ? `候选城市：\n${topCities.join("\n")}` : "候选城市：无",
    `短行情缓存：${shortMarketText(mixed_total_first_short_output_str)}`,
    `${jiaoziMarketConfig.currencyName}优先缓存：${shortMarketText(mixed_jiaozi_first_short_output_str)}`,
    `${jiaoziMarketConfig.baseCurrencyName}优先缓存：${shortMarketText(mixed_tiemeng_first_short_output_str)}`,
  ].join("\n");
}

function getWulinyuanMarketDebugOutputParts() {
  // 分段发送调试信息，避免单条消息过长，也方便逐段查看候选和缓存。
  const output = getWulinyuanMarketDebugOutput();
  if (!output.includes("候选城市：") || !output.includes("短行情缓存：")) {
    return [output];
  }
  const [beforeCandidates, afterCandidatesMark] = output.split("候选城市：\n");
  const [candidateText, cacheText] = afterCandidatesMark.split("\n短行情缓存：");
  const beforeLines = beforeCandidates.trimEnd().split("\n");
  const bestRouteIndex = beforeLines.findIndex((line) => line.startsWith("当前最优解详情："));
  const bestIncomeIndex = beforeLines.findIndex((line) => line.startsWith("1书最佳"));
  const firstPart = bestRouteIndex === -1 ? beforeLines : beforeLines.slice(0, bestRouteIndex);
  const secondPart = bestRouteIndex === -1 ? [] : beforeLines.slice(bestRouteIndex, bestIncomeIndex === -1 ? beforeLines.length : bestIncomeIndex);
  const thirdPrefix = bestIncomeIndex === -1 ? [] : beforeLines.slice(bestIncomeIndex);
  return [
    firstPart.join("\n"),
    secondPart.join("\n"),
    [...thirdPrefix, `候选城市：\n${candidateText}`].join("\n"),
    `短行情缓存：${cacheText}`,
  ].filter((part) => part.trim() !== "");
}

function waitDebugOutputDelay(ms = 600) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendWulinyuanMarketDebugOutput(session) {
  const parts = getWulinyuanMarketDebugOutputParts();
  for (let i = 0; i < parts.length; i++) {
    const prefix = i === 0 ? h("quote", { id: session.event.message.id }) : "";
    await session.send(prefix + parts[i]);
    if (i < parts.length - 1) {
      await waitDebugOutputDelay();
    }
  }
}

function registerSpecialCurrencyCommands(ctx: Context, market: SpecialCurrencyMarketConfig) {
  // 始终注册，切换开关时只需更新缓存和实时权限判断。
  ctx.command(`${market.currencyName}调试`)
  .action(async ({ session }) => {
    if (!isAdminSession(session)) {
      return "该调试指令仅管理员可用";
    }
    await sendWulinyuanMarketDebugOutput(session);
    });
  ctx.command(`${market.currencyName}测试`)
  .action(async ({ session }) => {
    if (!isAdminSession(session)) {
      return "该调试指令仅管理员可用";
    }
    await sendWulinyuanMarketDebugOutput(session);
    });
  ctx.command(market.currencyName)
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(getWulinyuanShortcutOutput("1", isShortTeamRestricted(session))));
    });
  ctx.command(`${market.currencyName}0`)
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(getWulinyuanShortcutOutput("0", isShortTeamRestricted(session))));
    });
  ctx.command(`${market.currencyName}1`)
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(getWulinyuanShortcutOutput("1", isShortTeamRestricted(session))));
    });
  ctx.command(`${market.currencyName}2`)
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(getWulinyuanShortcutOutput("2", isShortTeamRestricted(session))));
    });
}

function registerXiuwuCommands(ctx: Context) {
  ctx.command("修武")
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(shortMarketText(xiuwu_short_output_str, isShortTeamRestricted(session))));
    });
  ctx.command("修武0")
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(shortMarketText(xiuwu_total_short_output_str, isShortTeamRestricted(session))));
    });
  ctx.command("修武1")
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(shortMarketText(xiuwu_short_output_str, isShortTeamRestricted(session))));
    });
  ctx.command("修武2")
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(shortMarketText(xiuwu_tiemeng_short_output_str, isShortTeamRestricted(session))));
    });
}

function isAllowedSpecialCurrencyMessage(content: string) {
  const command = toSimplified(content).trim();
  if (isSpecialCurrencyMarketEnabled(jiaoziMarketConfig) && (command === xiuwuCommandName || command.includes(`${xiuwuCommandName}`))) {
    return true;
  }
  return getEnabledSpecialCurrencyMarkets().some((market) =>
    command === market.currencyName ||
    command.includes(`${market.currencyName}调试`) ||
    command.includes(`${market.currencyName}测试`) ||
    command.includes(`${market.currencyName}0`) ||
    command.includes(`${market.currencyName}1`) ||
    command.includes(`${market.currencyName}2`)
  );
}

function get_reco(maxRestock,onegraphBuyCombinationsGo,onegraphBuyCombinationsRt,CITIES){
  const results: OnegraphRecommendations = {};
  for (const fromCity of CITIES) {
    results[fromCity] = {};
    for (const toCity of CITIES) {
      if (fromCity === toCity) continue;
      let reco = getOneGraphRecommendation(maxRestock, false, fromCity, toCity, onegraphBuyCombinationsGo);
      if (!reco || reco.length === 0) continue;
      const simpleGo = reco[0];
      reco = getOneGraphRecommendation(
        maxRestock,
        true,
        fromCity,
        toCity,
        onegraphBuyCombinationsGo,
        onegraphBuyCombinationsRt
      );
      if (!reco || reco.length !== 2) continue;
      //console.log(reco)
      const goAndReturn = reco;
      const goAndRtProfit = goAndReturn.reduce((acc, cur) => acc + cur.profit, 0);
      const goAndRtFatigue = goAndReturn[0].fatigue + goAndReturn[1].fatigue;
      const goAndRtProfitPerFatigue = goAndRtFatigue > 0 ? Math.round(goAndRtProfit / goAndRtFatigue) : 0;
      const goAndRtRestockCount = goAndReturn[0].restock + goAndReturn[1].restock;
      const goAndRtGeneralProfitIndex = calculateGeneralProfitIndex(
        goAndRtProfit,
        goAndRtFatigue,
        goAndRtRestockCount
      );
      const goAndReturnTotal = {
        combinations: [],
        profit: goAndRtProfit,
        restock: goAndRtRestockCount,
        fatigue: goAndRtFatigue,
        profitPerFatigue: goAndRtProfitPerFatigue,
        generalProfitIndex: goAndRtGeneralProfitIndex,
        usedLot: -1,
        lastNotWastingRestock: -1
      };
      results[fromCity][toCity] = {
        simpleGo,
        goAndReturn,
        goAndReturnTotal
      };
    }
  }
  return results
}

function get_topProfits(onegraphRecommendations){
  let goProfits: OnegraphTopProfitItem[] = [];
  let goAndReturnProfits: OnegraphTopProfitItem[] = [];
  for (const fromCity in onegraphRecommendations) {
    for (const toCity in onegraphRecommendations[fromCity]) {
      const reco = onegraphRecommendations[fromCity][toCity];
      if (!reco || !reco.simpleGo || reco.goAndReturn?.length !== 2) continue;
      goProfits.push({
        profit: reco.simpleGo.profit,
        profitPerFatigue: reco.simpleGo.profitPerFatigue,
        generalProfitIndex: reco.simpleGo.generalProfitIndex,
        reco,
        fromCity,
        toCity,
      });

      goAndReturnProfits.push({
        profit: reco.goAndReturnTotal.profit,
        profitPerFatigue: reco.goAndReturnTotal.profitPerFatigue,
        generalProfitIndex: reco.goAndReturnTotal.generalProfitIndex,
        reco,
        fromCity,
        toCity,
      });
    }
  }
  goProfits = [...new Set(goProfits)].sort((a, b) => b.profit - a.profit);
  goAndReturnProfits = [...new Set(goAndReturnProfits)].sort((a, b) => b.profit - a.profit);

  // remove same go and return route:
  // 2 items has the same profit, and the one's fromCity and toCity is the reverse of the other,
  // this happens when the go bargain config is the same as the return bargain config
  goAndReturnProfits = goAndReturnProfits.filter((item) => {
    // only need to filter on half of the list
    if (item.fromCity < item.toCity) {
      return true;
    }

    const reverseItem = goAndReturnProfits.find(
      (i) => i.profit === item.profit && i.fromCity === item.toCity && i.toCity === item.fromCity
    );
    return !reverseItem;
  });

  const byProfit = { go: [...goProfits], goAndReturn: [...goAndReturnProfits] };
  //console.log(byProfit)
  const byProfitPerFatigue = {
    go: [...goProfits].sort((a, b) => b.profitPerFatigue - a.profitPerFatigue),
    goAndReturn: [...goAndReturnProfits].sort((a, b) => b.profitPerFatigue - a.profitPerFatigue),
  };

  const byGeneralProfitIndex = {
    go: [...goProfits].sort((a, b) => b.generalProfitIndex - a.generalProfitIndex),
    goAndReturn: [...goAndReturnProfits].sort((a, b) => b.generalProfitIndex - a.generalProfitIndex),
  };

  const topProfits: OnegraphTopProfit = {byProfit,byProfitPerFatigue,byGeneralProfitIndex};

  return topProfits
}

function get_generalProfitIndex(maxRestock, onegraphBuyCombinationsGo, onegraphBuyCombinationsRt, onegraphBuyCombinationsRtNoBargain,CITIES){

  const results = get_reco(maxRestock,onegraphBuyCombinationsGo,onegraphBuyCombinationsRt,CITIES)
  const resultsNoReturnBargain = get_reco(maxRestock,onegraphBuyCombinationsGo,onegraphBuyCombinationsRtNoBargain,CITIES)

  const onegraphRecommendations = results
  const onegraphRecommendationsNoReaturnBargain = resultsNoReturnBargain

  const topProfits = get_topProfits(onegraphRecommendations)
  
  const topProfitsNoReturnBargain = get_topProfits(onegraphRecommendationsNoReaturnBargain)

  //console.log(topProfits)
  const top_goAndReturn = {
    "maxRestock":maxRestock,
    "fromCity":topProfits['byGeneralProfitIndex']['goAndReturn'][0]['fromCity'],
    "fromCityRestock":topProfits['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][0]['restock'],
    "toCity":topProfits['byGeneralProfitIndex']['goAndReturn'][0]['toCity'],
    "toCityRestock":topProfits['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][1]['restock'],
    "generalProfitIndex":topProfits['byGeneralProfitIndex']['goAndReturn'][0]['generalProfitIndex'],
    "Bargain":"满抬砍",
  }

  const top_goAndNoReturnBargain = {
    "maxRestock":maxRestock,
    "fromCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['fromCity'],
    "fromCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][0]['restock'],
    "toCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['toCity'],
    "toCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][1]['restock'],
    "generalProfitIndex":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['generalProfitIndex'],
    "Bargain":"回程不抬砍"
  }

  let low_top_goAndReturn = {
    "maxRestock":maxRestock,
    "fromCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['fromCity'],
    "fromCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][0]['restock'],
    "toCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['toCity'],
    "toCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][1]['restock'],
    "generalProfitIndex":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['generalProfitIndex'],
    "Bargain":"满抬砍"
  }

  let low_top_goAndNoReturnBargain = {
    "maxRestock":maxRestock,
    "fromCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['fromCity'],
    "fromCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][0]['restock'],
    "toCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['toCity'],
    "toCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['reco']['goAndReturn'][1]['restock'],
    "generalProfitIndex":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][0]['generalProfitIndex'],
    "Bargain":"回程不抬砍"
  }

  for (let low in topProfits['byGeneralProfitIndex']['goAndReturn']){
    if (topProfits['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'] != "海角城" && topProfits['byGeneralProfitIndex']['goAndReturn'][low]['toCity'] != "海角城" && topProfits['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'] != "汇流塔" && topProfits['byGeneralProfitIndex']['goAndReturn'][low]['toCity'] != "汇流塔"){
      low_top_goAndReturn = {
        "maxRestock":maxRestock,
        "fromCity":topProfits['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'],
        "fromCityRestock":topProfits['byGeneralProfitIndex']['goAndReturn'][low]['reco']['goAndReturn'][0]['restock'],
        "toCity":topProfits['byGeneralProfitIndex']['goAndReturn'][low]['toCity'],
        "toCityRestock":topProfits['byGeneralProfitIndex']['goAndReturn'][low]['reco']['goAndReturn'][1]['restock'],
        "generalProfitIndex":topProfits['byGeneralProfitIndex']['goAndReturn'][low]['generalProfitIndex'],
        "Bargain":"满抬砍"
      }
      break
    }
  }

  for (let low in topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn']){
    if (topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'] != "海角城" && topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['toCity'] != "海角城" && topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'] != "汇流塔" && topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['toCity'] != "汇流塔" ){
      low_top_goAndNoReturnBargain = {
        "maxRestock":maxRestock,
        "fromCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['fromCity'],
        "fromCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['reco']['goAndReturn'][0]['restock'],
        "toCity":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['toCity'],
        "toCityRestock":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['reco']['goAndReturn'][1]['restock'],
        "generalProfitIndex":topProfitsNoReturnBargain['byGeneralProfitIndex']['goAndReturn'][low]['generalProfitIndex'],
        "Bargain":"回程不抬砍"
      }
      break
    }
  }

  //console.log(top_goAndReturn)
  //console.log(topProfitsNoReturnBargain)

  const top = top_goAndReturn['generalProfitIndex'] > top_goAndNoReturnBargain['generalProfitIndex'] ? top_goAndReturn : top_goAndNoReturnBargain

  const low_top = low_top_goAndReturn['generalProfitIndex'] > low_top_goAndNoReturnBargain['generalProfitIndex'] ? low_top_goAndReturn : low_top_goAndNoReturnBargain
  //console.log(low_top)
  //console.log(topProfitsNoReturnBargain)


  const top_str = formatRoundTripLine(top)
  const low_top_str = formatRoundTripLine(low_top)
  //console.log(low_top)
  //console.log(low_top['generalProfitIndex'])
  //console.log(top_str)
  return {
    top_str:top_str,
    short_str:formatRoundTripLine(top, true),
    price:top['generalProfitIndex'],
    low_top_str:low_top_str,
    low_price:low_top['generalProfitIndex']
  }
}

var ctx_send

var smallPrice = 7500
var bigPrice = 7800

var lowSmallPrice = 7000
var lowBigPrice = 7300

export function send_error(str){
  try {
    ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList, str);
  } catch {
  }
}

// 同服同榜 15 分钟内只通知档位变化。普通榜和无海榜共用本服的 @全体 冷却。
function createMarketAlerts(steam: boolean) {
  const standard = { level: 0, until: 0 };
  const noCape = { level: 0, until: 0 };
  let maxUntil = 0;
  const matchesServer = (group: string) => SteamTeamList.includes(group) === steam;

  function change(state: typeof standard, price: number, small: number, big: number) {
    const now = Date.now();
    const previous = now < state.until ? state.level : 0;
    const level = price >= big ? 2 : price >= small ? 1 : 0;
    if (level === previous) return;
    state.level = level;
    state.until = now + 15 * 60 * 1000;
    if (level === 2) return 'big';
    if (level === 0) return 'end';
    return previous === 2 ? 'downgrade' : 'small';
  }

  function send_message(price: number, detail: string, groups: string[], maxGroups: string[]) {
    const bot = ctx_send.bots["onebot:" + qqID];
    if (price >= 11360 && maxGroups.length && Date.now() >= maxUntil) {
      bot.broadcast(maxGroups, (h('at', { type: "all" })) + "当前有11360+大行情 综合利润" + price + "\n" + detail);
      maxUntil = Date.now() + 2 * 60 * 60 * 1000;
    }
    if (!groups.length) return;
    switch (change(standard, price, smallPrice, bigPrice)) {
      case 'big': return bot.broadcast(groups, "当前行情达到大行情 综合利润" + price + "\n详细请输入 当前行情 查看");
      case 'small': return bot.broadcast(groups, "当前行情达到小行情 综合利润" + price + "\n详细请输入 当前行情 查看");
      case 'downgrade': return bot.broadcast(groups, "大行情降级了 目前综合利润" + price + "\n详细请输入 当前行情 查看");
      case 'end': return bot.broadcast(groups, "小行情降级了 目前综合利润" + price + "\n详细请输入 当前行情 查看");
    }
  }

  function send_low_message(price: number, groups: string[]) {
    if (!groups.length) return;
    const bot = ctx_send.bots["onebot:" + qqID];
    switch (change(noCape, price, lowSmallPrice, lowBigPrice)) {
      case 'big': return bot.broadcast(groups, "当前有非海角城大行情 综合利润" + price + "\n详细请输入 无海行情 查看");
      case 'small': return bot.broadcast(groups, "当前有非海角城小行情 综合利润" + price + "\n详细请输入 无海行情 查看");
      case 'downgrade': return bot.broadcast(groups, "非海角城大行情降级了 目前综合利润" + price + "\n详细请输入 无海行情 查看");
      case 'end': return bot.broadcast(groups, "非海角城小行情降级了 目前综合利润" + price + "\n详细请输入 无海行情 查看");
    }
  }

  return (score: number, detail: string, lowScore?: number) => {
    const groups = TeamList.filter(matchesServer);
    // 无海榜只排除站点，最高分不会超过普通榜。
    send_message(score, detail, groups, MaxTeamList.filter(matchesServer));
    if (lowScore != null) send_low_message(lowScore, groups);
  };
}

const sendOfficialAlerts = createMarketAlerts(false);
const sendSteamAlerts = createMarketAlerts(true);

function get_max_price() {
  let ItemMaxPrice2 = {};
  for (let i in PRODUCTS) {
    let max_price = {
      "city": "",
      "price": 0
    };
    for (let city in PRODUCTS[i]["sellPrices"]) {
      if (city === wulinyuan && !responseDataJiaozi?.[PRODUCTS[i].name]?.sell?.[city]?.price) continue;
      if (PRODUCTS[i]["sellPrices"][city] > max_price.price) {
        max_price.price = PRODUCTS[i]["sellPrices"][city];
        max_price.city = city;
      }
    }
    max_price.price = Math.round(max_price.price * 1.2);
    ItemMaxPrice2[PRODUCTS[i]["name"]] = max_price;
  }
  return ItemMaxPrice2;
}

var ti;
var tiInterval;
var nextTi = 0;
var waitTi = 0;

var tiSteam;
var tiIntervalSteam;
var nextTiSteam = 0;
var waitTiSteam = 0;

const marketState = { refreshTime: 0, interval: 0, failed: false, generation: 0, score: 0, lowScore: 0 };
const steamMarketState = { ...marketState };
const MARKET_STALE_NOTICE_DELAY_MS = 60 * 60 * 1000;
let refreshing = false;
let refreshingSteam = false;
let marketDisposed = false;
let marketGeneration = 0;

function isMarketStale(steam = false) {
  const state = steam ? steamMarketState : marketState;
  return state.refreshTime > 0 && Date.now() >= (state.refreshTime + state.interval) * 1000;
}

function marketOutput(output: string, steam = false) {
  if (output?.endsWith("行情已关闭")) return output;
  const state = steam ? steamMarketState : marketState;
  const prices = steam ? responseDataSteam : responseData;
  if (!prices || Object.keys(prices).length === 0) {
    return state.failed ? "行情获取失败，正在自动重试，请稍后再查。" : "行情数据尚未就绪，正在获取，请稍后再查。";
  }
  const snapshotTime = state.refreshTime > 0
    ? new Date(state.refreshTime * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
    : "未知";
  const result = output || "行情暂无可用路线，请稍后再查。";
  if (state.failed) return `行情获取失败，正在自动重试；以下为缓存行情（快照时间：${snapshotTime}）。\n\n${result}`;
  if (isMarketStale(steam) && Date.now() - state.refreshTime * 1000 > MARKET_STALE_NOTICE_DELAY_MS) {
    return `行情数据已过期，上游尚未刷新；以下为缓存行情（快照时间：${snapshotTime}），仅供参考。\n\n${result}`;
  }
  return result;
}

function validateTradeSnapshot(snapshot, serverName: string) {
  if (!snapshot || !Number.isFinite(snapshot.refresh_time) || snapshot.refresh_time <= 0 ||
      !Number.isFinite(snapshot.interval) || snapshot.interval <= 0 ||
      !snapshot.server_trade || typeof snapshot.server_trade !== "object" ||
      Array.isArray(snapshot.server_trade) || Object.keys(snapshot.server_trade).length === 0) {
    throw new Error("行情接口返回了空数据或无效的刷新时间");
  }
  const products = { ...snapshot.server_trade };
  const emptyProducts: string[] = [];
  let quoteCount = 0;
  for (const [productName, product] of Object.entries(products)) {
    // Steam can return an empty string for a product without quotes (No.7 BEER).
    // Remove only this placeholder; malformed non-empty data still fails below.
    if (product === "") {
      delete products[productName];
      emptyProducts.push(productName);
      continue;
    }
    if (!product || typeof product !== "object" || Array.isArray(product))
      throw new Error(`行情接口返回了无效的商品数据（${productName}）`);
    for (const [type, cities] of Object.entries(product)) {
      if ((type !== "buy" && type !== "sell") || !cities || typeof cities !== "object" || Array.isArray(cities))
        throw new Error("行情接口返回了无效的买卖数据");
      for (const quote of Object.values(cities) as any[]) {
        if (!quote || !Number.isFinite(quote.price) || quote.price <= 0 ||
            !Number.isFinite(quote.base_price) || quote.base_price <= 0 ||
            !Number.isFinite(quote.ti) || quote.ti <= 0)
          throw new Error("行情接口返回了无效的价格数据");
        quoteCount++;
      }
    }
  }
  if (!quoteCount) throw new Error("行情接口没有可用报价");
  if (emptyProducts.length) {
    console.warn(`${serverName}行情接口跳过空商品数据（${emptyProducts.length}项）：${emptyProducts.join("、")}`);
  }
  return products;
}

function scheduleMarketRefresh(delay: number, steam = false) {
  if (marketDisposed) return;
  if (steam) {
    clearTimeout(intervalIDSteam);
    intervalIDSteam = setTimeout(get_price_steam, delay);
  } else {
    clearTimeout(intervalID);
    intervalID = setTimeout(get_price, delay);
  }
}

// A failed conversion/calculation must not leave quotes and route text from
// different refreshes. The previous objects are not mutated by conversion.
function preserveMarketCache(steam = false) {
  const state = steam ? steamMarketState : marketState;
  const previousState = { ...state };
  const restoreState = () => Object.assign(state, previousState);
  if (steam) {
    const previous = [responseDataSteam, output_str_steam, low_output_str_steam, small_output_str_steam, short_output_str_steam] as const;
    return () => {
      [responseDataSteam, output_str_steam, low_output_str_steam, small_output_str_steam, short_output_str_steam] = previous;
      restoreState();
    };
  }
  const previous = [responseData, responseDataJiaozi, ItemMaxPrice, wulinyuanSnapshot, wulinyuanMode,
    output_str, low_output_str, small_output_str, short_output_str,
    mixed_total_first_output_str, mixed_total_first_short_output_str,
    mixed_jiaozi_first_output_str, mixed_jiaozi_first_short_output_str,
    mixed_tiemeng_first_output_str, mixed_tiemeng_first_short_output_str,
    xiuwu_output_str, xiuwu_short_output_str, xiuwu_total_output_str, xiuwu_total_short_output_str,
    xiuwu_tiemeng_output_str, xiuwu_tiemeng_short_output_str] as const;
  return () => {
    [responseData, responseDataJiaozi, ItemMaxPrice, wulinyuanSnapshot, wulinyuanMode,
      output_str, low_output_str, small_output_str, short_output_str,
      mixed_total_first_output_str, mixed_total_first_short_output_str,
      mixed_jiaozi_first_output_str, mixed_jiaozi_first_short_output_str,
      mixed_tiemeng_first_output_str, mixed_tiemeng_first_short_output_str,
      xiuwu_output_str, xiuwu_short_output_str, xiuwu_total_output_str, xiuwu_total_short_output_str,
      xiuwu_tiemeng_output_str, xiuwu_tiemeng_short_output_str] = previous;
    restoreState();
  };
}

export async function get_price() {
  if (refreshing || marketDisposed) return;
  refreshing = true;
  let restoreCache = () => {};
  const generation = marketGeneration;
  try {
    await refreshOfficialMarket(generation, () => { restoreCache = preserveMarketCache(); });
  } catch (error) {
    if (marketDisposed || generation !== marketGeneration) return;
    restoreCache();
    marketState.failed = true;
    console.warn("官服行情获取失败，保留已有缓存，60秒后重试：", error instanceof Error ? error.message : String(error));
    if (getDataUrl !== "https://www.resonance-columba.com/api/get-prices")
      scheduleMarketRefresh(60000);
  } finally {
    if (generation === marketGeneration) {
      refreshing = false;
      scheduleWulinyuanExpiry();
    }
  }
}

// 手动开启时，上游重复返回同一批行情或断线也不能无限沿用旧买价。
let wulinyuanExpiryTimer: ReturnType<typeof setTimeout>;
function wulinyuanRemainingMs() {
  return (wulinyuanSnapshot.lastBuy + wulinyuanQuoteCycles * marketState.interval) * 1000 - Date.now();
}

function scheduleWulinyuanExpiry() {
  clearTimeout(wulinyuanExpiryTimer);
  if (marketDisposed || wulinyuanMode !== 'open' || !activeWulinyuanPrices()) return;
  const remaining = wulinyuanRemainingMs();
  if (remaining < 0) {
    rebuildOfficialMarket();
  } else {
    wulinyuanExpiryTimer = setTimeout(scheduleWulinyuanExpiry, remaining + 1);
  }
}

// 自动刷新和管理员切换共用同一套榜单生成流程。只有收到新报价时才发送通报。
function rebuildOfficialMarket() {
  const enabled = isSpecialCurrencyMarketEnabled(jiaoziMarketConfig);
  if (!enabled || !responseData) resetSpecialCurrencyMarketOutputs(enabled);
  const expired = wulinyuanMode === 'open' && wulinyuanRemainingMs() < 0;
  responseDataJiaozi = enabled && !expired ? wulinyuanSnapshot.prices : {};
  if (!responseData) return;
  const { standard, noCape, mixed } = planPublicRoutes(responseData, activeWulinyuanPrices());
  // 有效的活动快照也可能没有两币均盈利的路线，休市后不能回滚到开市时的榜单。
  const hasQuotes = Object.keys(responseData).some(name => defaultProductNames.has(name)
    && Object.keys(responseData[name].buy ?? {}).length);
  if (!standard.routes.length && !hasQuotes) throw new Error("官服报价未能组成往返路线");
  if (enabled) {
    mixedBySnapshot.set(responseDataJiaozi, mixed);
    const mixedTotalFirstOutput = getMixedCurrencyMarketOutput(responseDataJiaozi, "total");
    mixed_total_first_output_str = mixedTotalFirstOutput.output;
    mixed_total_first_short_output_str = mixedTotalFirstOutput.first;
    const mixedJiaoziFirstOutput = getMixedCurrencyMarketOutput(responseDataJiaozi, "jiaozi");
    mixed_jiaozi_first_output_str = mixedJiaoziFirstOutput.output;
    mixed_jiaozi_first_short_output_str = mixedJiaoziFirstOutput.first;
    const mixedTiemengFirstOutput = getMixedCurrencyMarketOutput(responseDataJiaozi, "tiemeng");
    mixed_tiemeng_first_output_str = mixedTiemengFirstOutput.output;
    mixed_tiemeng_first_short_output_str = mixedTiemengFirstOutput.first;
    const xiuwuTotalOutput = getXiuwuRouteOutput(responseDataJiaozi, "mixed-total-first");
    xiuwu_total_output_str = xiuwuTotalOutput.output;
    xiuwu_total_short_output_str = xiuwuTotalOutput.first;
    const xiuwuOutput = getXiuwuRouteOutput(responseDataJiaozi, "mixed-jiaozi-first");
    xiuwu_output_str = xiuwuOutput.output;
    xiuwu_short_output_str = xiuwuOutput.first;
    const xiuwuTiemengOutput = getXiuwuRouteOutput(responseDataJiaozi, "mixed-tiemeng-first");
    xiuwu_tiemeng_output_str = xiuwuTiemengOutput.output;
    xiuwu_tiemeng_short_output_str = xiuwuTiemengOutput.first;
  }
  ItemMaxPrice = get_max_price();
  output_str = formatPlan(standard, graduateProfile, 'detail', 'public');
  small_output_str = formatPlan(standard, graduateProfile, 'current', 'public');
  short_output_str = formatPlan(standard, graduateProfile, 'short', 'public');
  low_output_str = formatPlan(noCape, graduateProfile, 'detail', 'noCape');
  marketState.score = standard.routes[0]?.score ?? 0;
  marketState.lowScore = noCape.routes[0]?.score ?? 0;
  return { standard, noCape };
}

async function refreshOfficialMarket(generation: number, checkpoint: () => void){
  if (getDataUrl == "" || getDataUrl == null)
    return;
  let special: GetPricesProducts;
  if (getDataUrl == "https://reso-online-ddos.soli-reso.com/get_server_trade/") {
    let tiNow = Date.now() / 1e3;
    console.log("官服")
    console.log(tiNow);
    console.log(nextTi);
    const response = await axios.get(getDataUrl, { timeout: 15000 });
    if (marketDisposed || generation !== marketGeneration) return;
    var data = validateTradeSnapshot(response.data, "官服");
    checkpoint();
    ti = response.data.refresh_time;
    tiInterval = response.data.interval;
    nextTi = ti + tiInterval;
    console.log(nextTi);
    console.log(nextTi * 1e3 - tiNow * 1e3 + 60);
    if (nextTi * 1e3 <= Date.now()) {
      if (waitTi < 6e4)
        waitTi = waitTi + 1e4;
      scheduleMarketRefresh(waitTi);
      console.log("官服数据未刷新，使用已有快照，等待时间" + waitTi / 1e3 + "s");
    } else {
      scheduleMarketRefresh(nextTi * 1e3 - Date.now() + 25e3);
      waitTi = 0;
    }
    if (ti < marketState.refreshTime) return;
    marketState.failed = false;
    if (ti === marketState.refreshTime && responseData && marketState.generation === generation) return;
    special = removeProductsWithUnknownBuyCities(convertFirebaseDataToGetPricesDataNew(data, specialCityList), specialCityList, defaultProductNames);
    responseData = removeProductsWithUnknownBuyCities(convertFirebaseDataToGetPricesDataNew(data,cityList), cityList, defaultProductNames);

  }

  if (getDataUrl == "https://www.resonance-columba.com/api/get-prices") {
    const response = await axios.get(getDataUrl, { timeout: 15000 });
    if (marketDisposed || generation !== marketGeneration) return;
    checkpoint();
    data = response.data.data;
    if (Object.keys(data).length !== COLUMBA_PRODUCTS.length) {
      if (updataNum == 0) {
        errorNum = 0;
      }
      if (updataNum < 13) {
        updata_columba_data(ctx_send);
      }
      if (updataFlag == false) {
        updataNum = updataNum + 1;
        if (updataNum >= 5) {
          if (updataNum <= 10) {
            errorNum = errorNum + 1;
            console.log("新版本数据源出现错误，正在尝试使用旧版本数据源 尝试次数 " + errorNum);
            if (updataNum == 5)
              try {
                ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList, "新版本数据源出现错误，正在尝试使用旧版本数据源");
              } catch {
              }
          } else {
            console.log("数据源出现严重错误，请通知管理员处理");
            if (updataNum == 11)
              try {
                ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList, "数据源出现严重错误，请通知管理员处理");
              } catch {
              }
          }
          output_str = "数据源出现严重错误，请通知管理员处理";
          low_output_str = "数据源出现严重错误，请通知管理员处理";
          small_output_str = "数据源出现严重错误，请通知管理员处理";
          short_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_total_first_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_total_first_short_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_jiaozi_first_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_jiaozi_first_short_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_tiemeng_first_output_str = "数据源出现严重错误，请通知管理员处理";
          mixed_tiemeng_first_short_output_str = "数据源出现严重错误，请通知管理员处理";
          return;
        }
      } else {
        updataFlag = false;
      }
      console.log("检测到数据源异常，正在尝试更新 次数" + (updataNum + 1).toString());
      if (updataNum == 0)
        try {
          ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList, "检测到数据源异常，正在尝试更新");
        } catch {
        }
      return;
    }
    responseData = removeProductsWithUnknownBuyCities(convertFirebaseDataToGetPricesData(data), cityList, defaultProductNames);
    special = removeProductsWithUnknownBuyCities(convertFirebaseDataToGetPricesData(data, specialCityList), specialCityList, defaultProductNames);
    ti = latestQuoteTime(special);
    if (!ti) throw new Error("商会行情缺少有效报价时间");
    tiInterval = 600;
    nextTi = ti + tiInterval;
  }
  if (!special) return;

  for (const item of ErrorItemList) {
    if (responseData[item]) responseData[item].buy = {};
    if (special[item]) special[item].buy = {};
  }
  wulinyuanSnapshot = filterWulinyuanQuotes(special, ti, tiInterval);
  marketState.refreshTime = ti ?? 0;
  marketState.interval = tiInterval ?? 0;
  marketState.failed = false;
  marketState.generation = generation;
  const { standard, noCape } = rebuildOfficialMarket();
  const freshOfficialSnapshot = nextTi * 1000 > Date.now();
  const itemQuote = (item: string, type: string, city: string) => {
    const quotes = city === wulinyuan ? responseDataJiaozi : responseData;
    return quotes?.[item]?.[type]?.[city];
  };
  const alertPrice = (price: number, city: string) => city === wulinyuan
    ? formatSpecialCurrencyPrice(price, jiaoziMarketConfig) : Math.round(price);
  if (freshOfficialSnapshot) for (let qqTeam in ItemSendList) {
    for (let Item in ItemSendList[qqTeam]) {
      if (ItemSendList[qqTeam][Item]["type"] == "buy") {
        for (var i = 0; i < ItemSendList[qqTeam][Item]["city"].length; i++) {
          const station = ItemSendList[qqTeam][Item].city[i];
          const quote = itemQuote(Item, ItemSendList[qqTeam][Item].type, station);
          if (!quote || station === wulinyuan && SteamTeamList.includes(qqTeam)) {
            ItemSendList[qqTeam][Item].flag[i] = 0;
            continue;
          }
          if (quote.variation <= ItemSendList[qqTeam][Item]["variation"][i]) {
            if (quote.variation <= ItemSendList[qqTeam][Item]["flag"][i]) {
              var trend_updown = quote.trend === "up" ? "↑" : "↓";
              try {
                if (ItemSendList[qqTeam][Item]["send"] == true)
                  ctx_send.bots["onebot:" + qqID].sendMessage(qqTeam, (h("at", { type: "all" })) + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + "购买 " + quote.variation + "%" + trend_updown);
                else
                  ctx_send.bots["onebot:" + qqID].sendMessage(qqTeam, ItemSendList[qqTeam][Item]["city"][i] + " " + Item + "购买 " + quote.variation + "%" + trend_updown);
              } catch {
              }
              console.log(qqTeam + "通报" + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + "购买 " + quote.variation + "%" + trend_updown);
              ItemSendList[qqTeam][Item]["flag"][i] = quote.variation - 1;
            } else {
              ItemSendList[qqTeam][Item]["flag"][i] = quote.variation - 1;
            }
          } else {
            ItemSendList[qqTeam][Item]["flag"][i] = ItemSendList[qqTeam][Item]["variation"][i];
          }
        }
      }
      if (ItemSendList[qqTeam][Item]["type"] == "sell") {
        for (var i = 0; i < ItemSendList[qqTeam][Item]["city"].length; i++) {
          const station = ItemSendList[qqTeam][Item].city[i];
          const quote = itemQuote(Item, ItemSendList[qqTeam][Item].type, station);
          if (!quote || station === wulinyuan && SteamTeamList.includes(qqTeam)) {
            ItemSendList[qqTeam][Item].flag[i] = 0;
            continue;
          }
          if (!ItemMaxPrice[Item]) continue;
          let sendStr = "";
          if (ItemSendList[qqTeam][Item]["flag"][i] == 0) {
            ItemSendList[qqTeam][Item]["flag"][i] = quote.variation;
            ItemSendList[qqTeam][Item]["trend_updown_flag"][i] = quote.trend === "up" ? "↑" : "↓";
          }
          if (quote.variation >= ItemSendList[qqTeam][Item]["variation"][i]) {
            let trend_updown2 = quote.trend === "up" ? "↑" : "↓";
            if (quote.variation > ItemSendList[qqTeam][Item]["flag"][i]) {
              if (ItemSendList[qqTeam][Item]["send"] == true)
                if (ItemSendList[qqTeam][Item]["variation"][i] <= 120 && quote.variation == 120 || ItemSendList[qqTeam][Item]["variation"][i] > 120 && quote.variation >= ItemSendList[qqTeam][Item]["variation"][i])
                  sendStr = (h("at", { type: "all" })) + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 涨价了\n" + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2 + " 当前售价 " + alertPrice(quote.price, station) + "\n理论最高售价 " + ItemMaxPrice[Item]["city"] + "：" + alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city);
                else
                  sendStr = ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 涨价了\n" + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2 + " 当前售价 " + alertPrice(quote.price, station) + "\n理论最高售价 " + ItemMaxPrice[Item]["city"] + "：" + alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city);
              else
                sendStr = ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 涨价了\n" + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2 + " 当前售价 " + alertPrice(quote.price, station) + "\n理论最高售价 " + ItemMaxPrice[Item]["city"] + "：" + alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city);
              console.log(qqTeam + "通报" + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 涨价了 " + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2);
              ItemSendList[qqTeam][Item]["flag"][i] = quote.variation;
              ItemSendList[qqTeam][Item]["trend_updown_flag"][i] = quote.trend === "up" ? "↑" : "↓";
            } else {
              if (quote.variation < ItemSendList[qqTeam][Item]["flag"][i]) {
                sendStr = ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 降价了\n" + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2 + " 当前售价 " + alertPrice(quote.price, station) + "\n理论最高售价 " + ItemMaxPrice[Item]["city"] + "：" + alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city);
                console.log(qqTeam + "通报 " + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 降价了 " + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2);
              }
            }
            ItemSendList[qqTeam][Item]["flag"][i] = quote.variation;
            ItemSendList[qqTeam][Item]["trend_updown_flag"][i] = quote.trend === "up" ? "↑" : "↓";
          } else {
            if (ItemSendList[qqTeam][Item]["flag"][i] >= ItemSendList[qqTeam][Item]["variation"][i]) {
              let trend_updown2 = quote.trend === "up" ? "↑" : "↓";
              sendStr = ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 降价了\n" + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2 + " 当前售价 " + alertPrice(quote.price, station) + "\n理论最高售价 " + ItemMaxPrice[Item]["city"] + "：" + alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city);
              console.log(qqTeam + "通报 " + ItemSendList[qqTeam][Item]["city"][i] + " " + Item + " 降价了 " + ItemSendList[qqTeam][Item]["flag"][i] + "%" + ItemSendList[qqTeam][Item]["trend_updown_flag"][i] + "—>" + quote.variation + "%" + trend_updown2);
            }
            ItemSendList[qqTeam][Item]["flag"][i] = quote.variation;
            ItemSendList[qqTeam][Item]["trend_updown_flag"][i] = quote.trend === "up" ? "↑" : "↓";
          }
          if (sendStr != "") {
            console.log(sendStr);
            try {
              ctx_send.bots["onebot:" + qqID].sendMessage(qqTeam, sendStr);
            } catch {
            }
          }
        }
      }
    }
  }

  console.log(freshOfficialSnapshot ? "官服行情刷新" : "官服已加载过期行情快照");
  if (freshOfficialSnapshot && standard.routes.length) try{
    sendOfficialAlerts(marketState.score, output_str, noCape.routes[0]?.score)
  }
  catch(err) {
    console.log("未能发送信息")
  }
  if (!updataFlag){
    updataFlag = true
    updataNum = 0
    if (errorNum > 0){
      console.log("正在使用旧版本数据源，请检查数据是否正确")
      try{
        ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList,"正在使用旧版本数据源，请检查数据是否正确")
      }
      catch{
      }
    }
    else{
      console.log("数据已更新，请检查数据是否正确")
      try{
        ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList,"数据已更新，请检查数据是否正确")
      }
      catch{
      }
    }
  }

  //console.log(PRODUCTS)
}

export async function get_price_steam() {
  if (refreshingSteam || marketDisposed) return;
  refreshingSteam = true;
  let restoreCache = () => {};
  const generation = marketGeneration;
  try {
    await refreshSteamMarket(generation, () => { restoreCache = preserveMarketCache(true); });
  } catch (error) {
    if (marketDisposed || generation !== marketGeneration) return;
    restoreCache();
    steamMarketState.failed = true;
    console.warn("STEAM行情获取失败，保留已有缓存，60秒后重试：", error instanceof Error ? error.message : String(error));
    scheduleMarketRefresh(60000, true);
  } finally {
    if (generation === marketGeneration) refreshingSteam = false;
  }
}

async function refreshSteamMarket(generation: number, checkpoint: () => void){
  var getDataUrlSteam = "https://jp-prd-rzns.gameduchy.com/get_server_trade/"
  let tiNow = Date.now() / 1e3;
  console.log("日服（STEAM）")
  console.log(tiNow);
  console.log(nextTiSteam);
  const response = await axios.get(getDataUrlSteam, { timeout: 15000 });
  if (marketDisposed || generation !== marketGeneration) return;
  var data = validateTradeSnapshot(response.data, "STEAM");
  checkpoint();
  data = replaceKeysAndValues(data,items_japanese,items_chinese)
  data = replaceKeysAndValues(data,citys_japanese,citys_chinese)
  tiSteam = response.data.refresh_time;
  tiIntervalSteam = response.data.interval;
  nextTiSteam = tiSteam + tiIntervalSteam;
  console.log(nextTiSteam);
  console.log(nextTiSteam * 1e3 - tiNow * 1e3 + 60);
  if (nextTiSteam * 1e3 <= Date.now()) {
    if (waitTiSteam < 6e4)
      waitTiSteam = waitTiSteam + 1e4;
    scheduleMarketRefresh(waitTiSteam, true);
    console.log("STEAM数据未刷新，等待时间" + waitTiSteam / 1e3 + "s");
  } else {
    scheduleMarketRefresh(nextTiSteam * 1e3 - Date.now() + 25e3, true);
    waitTiSteam = 0;
  }
  if (tiSteam < steamMarketState.refreshTime) return;
  steamMarketState.failed = false;
  if (tiSteam === steamMarketState.refreshTime && responseDataSteam && steamMarketState.generation === generation) return;
  responseDataSteam = removeProductsWithUnknownBuyCities(convertFirebaseDataToGetPricesDataNew(data,cityListSteam), cityListSteam, steamProductNames);


  //console.log(response)
  //console.log(products_default)
  //console.log(Object.keys(data).length)
  //console.log(products_default.length)
  //console.log(PRODUCTS)

  output_str_steam = "";
  low_output_str_steam = "";
  small_output_str_steam = "";
  short_output_str_steam = "";

  for (let item in ErrorItemList){
    if (ErrorItemList[item] in responseDataSteam)
      responseDataSteam[ErrorItemList[item]]['buy'] = {}
  }
  //console.log(responseDataSteam)


  const onegraphBuyCombinationsGo = calculateOneGraphBuyCombinations(responseDataSteam, BotConfigSteam.maxLot, BotConfigSteam.bargain, BotConfigSteam.prestige, BotConfigSteam.roles, BotConfigSteam.productUnlockStatus, BotConfigSteam.events,CITIESSTEAM);
  const onegraphBuyCombinationsRt = calculateOneGraphBuyCombinations(responseDataSteam, BotConfigSteam.maxLot, BotConfigSteam.returnBargain, BotConfigSteam.prestige, BotConfigSteam.roles, BotConfigSteam.productUnlockStatus, BotConfigSteam.events,CITIESSTEAM);
  const onegraphBuyCombinationsRtNoBargain = calculateOneGraphBuyCombinations(responseDataSteam, BotConfigSteam.maxLot, BotConfigNoReturnBargainSteam.returnBargain, BotConfigSteam.prestige, BotConfigSteam.roles, BotConfigSteam.productUnlockStatus, BotConfigSteam.events,CITIESSTEAM);
  
  //console.log(onegraphBuyCombinationsGo)

  const rankings = Array.from({ length: 6 }, (_, i) => get_generalProfitIndex(i + 1,
    onegraphBuyCombinationsGo, onegraphBuyCombinationsRt, onegraphBuyCombinationsRtNoBargain, CITIESSTEAM));
  const best = rankings.reduce((a, b) => b.price > a.price ? b : a);
  const min = Math.max(0, best.price);
  const low_min = Math.max(0, ...rankings.map(row => row.low_price));
  const max_price_str = min ? best.top_str : "";
  small_output_str_steam = "综合利润往返跑商行情第一名\n\n" + max_price_str + "\n\n具体排行请使用指令 详细行情 查看";
  // 两种回复可以分别改文案，不再依赖从长句中删掉某一段固定文字。
  short_output_str_steam = min ? best.short_str : "";
  output_str_steam = "综合利润往返跑商行情 20疲劳满抬砍 满声望 满共振 1136货仓\n" + rankings.map(row => row.top_str).join("\n");
  low_output_str_steam = "无海角城版本综合利润往返跑商行情 20疲劳满抬砍 满声望 满共振 1136货仓\n" + rankings.map(row => row.low_top_str).join("\n");
  steamMarketState.score = min;
  steamMarketState.lowScore = low_min;
  steamMarketState.refreshTime = tiSteam;
  steamMarketState.interval = tiIntervalSteam;
  steamMarketState.generation = generation;
  console.log(isMarketStale(true) ? "STEAM已加载过期行情快照" : "STEAM行情刷新");
  if (!isMarketStale(true)) try{
    sendSteamAlerts(min, output_str_steam, low_min)
  }
  catch(err) {
    console.log("未能发送信息")
  }
  if (!updataFlag){
    updataFlag = true
    updataNum = 0
    if (errorNum > 0){
      console.log("正在使用旧版本数据源，请检查数据是否正确")
      try{
        ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList,"正在使用旧版本数据源，请检查数据是否正确")
      }
      catch{
      }
    }
    else{
      console.log("数据已更新，请检查数据是否正确")
      try{
        ctx_send.bots["onebot:" + qqID].broadcast(ErrorTeamList,"数据已更新，请检查数据是否正确")
      }
      catch{
      }
    }
  }

  //console.log(PRODUCTS)
}

export function apply(ctx: Context, config: Config) {
  registerPersonalTrade(ctx, {
    prices: () => responseData,
    crossPrices: activeWulinyuanPrices,
    output: message => marketOutput(message),
    editorUrl: config.TradeProfileUrl,
    steam: session => SteamTeamList.includes(session.channelId),
    short: isShortTeamRestricted,
  })
  const generation = ++marketGeneration;
  marketDisposed = false;
  refreshing = false;
  refreshingSteam = false;
  ctx.on("dispose", () => {
    if (generation !== marketGeneration) return;
    marketDisposed = true;
    clearTimeout(intervalID);
    clearTimeout(intervalIDSteam);
    clearTimeout(wulinyuanExpiryTimer);
  });
  JiaoziMarketOpen = config.JiaoziMarketOpen ?? true;
  SpecialCurrencyMarketOpen = config.SpecialCurrencyMarketOpen ?? {};
  const settings = wulinyuanSettings(ctx);
  wulinyuanMode = settings.load();
  rebuildOfficialMarket();
  scheduleWulinyuanExpiry();
  registerWulinyuanControl(ctx, () => ({
    mode: wulinyuanMode,
    enabled: isSpecialCurrencyMarketEnabled(jiaoziMarketConfig),
    available: !!activeWulinyuanPrices(),
    lastBuy: wulinyuanSnapshot.lastBuy,
    refreshTime: marketState.refreshTime,
    failed: marketState.failed,
    stale: isMarketStale(),
  }), mode => {
    const rollback = preserveMarketCache();
    try {
      wulinyuanMode = mode;
      rebuildOfficialMarket();
      settings.save(mode);
      scheduleWulinyuanExpiry();
    } catch (error) {
      rollback();
      throw error;
    }
  }, settings.persistent);
  ctx.on("ready", () => {
    ctx_send = ctx;
    const time = ctx.config.TimerTime * 6e4;
    let SteamOpen: boolean = false;
    smallPrice = ctx.config.SmallPrice;
    TeamList = ctx.config.TeamList ?? [];
    if (ctx.config.ErrorTeamList.lenth != 0)
      ErrorTeamList = ctx.config.ErrorTeamList;
    if (ctx.config.ErrorItemList.lenth != 0)
      ErrorItemList = ctx.config.ErrorItemList;
    MaxTeamList = ctx.config.MaxTeamList ?? [];
    if (ctx.config.ShortTeamList.lenth != 0)
      ShortTeamList = ctx.config.ShortTeamList;
    if (ctx.config.SteamTeamList.lenth != 0)
      SteamTeamList = ctx.config.SteamTeamList;
    SteamOpen = ctx.config.SteamOpen;
    bigPrice = ctx.config.BigPrice;
    lowBigPrice = ctx.config.LowBigPrice;
    lowSmallPrice = ctx.config.LowSmallPrice;
    qqID = ctx.config.QQID;
    getDataUrl = ctx.config.DataUrl;
    console.log("插件启动");
    console.log("行情刷新时间为:", time, "毫秒");
    if (ctx.config.StartUrl != "" && ctx.config.StartUrl != null)
      updata_columba_data(ctx, ctx.config.StartUrl, true, SteamOpen);
    else
      updata_columba_data(ctx, "", true, SteamOpen);
    if (getDataUrl == "https://www.resonance-columba.com/api/get-prices") {
      clearInterval(intervalID);
      intervalID = setInterval(get_price, 6e4);
    }
    //数据改为本地上传 不再读取配置
    //intervalID2 = setInterval(updata_columba_data, 36e5, ctx, "", false);
    ItemSendList = ctx.config.ItemSendList;
    for (let qqTeam in ItemSendList) {
      for (let Item in ItemSendList[qqTeam]) {
        ItemSendList[qqTeam][Item]["flag"] = new Array(ItemSendList[qqTeam][Item]["city"].length).fill(0);
        ItemSendList[qqTeam][Item]["trend_updown_flag"] = new Array(ItemSendList[qqTeam][Item]["city"].length).fill("↑");
      }
    }
  })
  ctx.command("steam行情")
  .action(async ({ session }) => {
    session.send(h("quote", { id: session.event.message.id }) + marketOutput(output_str_steam, true));
    });
  registerSpecialCurrencyCommands(ctx, jiaoziMarketConfig);
  registerXiuwuCommands(ctx);
  ctx.command("当前行情")
  .action(async ({ session }) => {
    const wulinyuanMarketOutput = getWulinyuanMarketCommandOutput(session.content, false, isShortTeamRestricted(session));
    if (wulinyuanMarketOutput) {
      session.send(marketOutput(wulinyuanMarketOutput));
      return;
    }
    if (!isShortTeamRestricted(session))
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(small_output_str_steam, true));
      else
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(small_output_str));
    else
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(marketOutput(short_output_str_steam, true));
      else
        session.send(marketOutput(short_output_str));
    });
  ctx.command("无海行情")
  .action(async ({ session }) => {
    const steam = SteamTeamList.includes(session.channelId);
    if (!isShortTeamRestricted(session))
      session.send(h("quote", { id: session.event.message.id }) + marketOutput(steam ? low_output_str_steam : low_output_str, steam));
    else
      session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126");
    });
  ctx.command("當前行情")
  .action(async ({ session }) => {
    const wulinyuanMarketOutput = getWulinyuanMarketCommandOutput(session.content, false, isShortTeamRestricted(session));
    if (wulinyuanMarketOutput) {
      session.send(marketOutput(wulinyuanMarketOutput));
      return;
    }
    if (!isShortTeamRestricted(session))
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(small_output_str_steam, true));
      else
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(small_output_str));
    else
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(marketOutput(short_output_str_steam, true));
      else
        session.send(marketOutput(short_output_str));
    });
  ctx.command("無海行情")
  .action(async ({ session }) => {
    const steam = SteamTeamList.includes(session.channelId);
    if (!isShortTeamRestricted(session))
      session.send(h("quote", { id: session.event.message.id }) + marketOutput(steam ? low_output_str_steam : low_output_str, steam));
    else
      session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126");
    });
  ctx.command("详细行情")
  .action(async ({ session }) => {
    const xiuwuMarketOutput = getXiuwuMarketCommandOutput(session.content, true);
    if (xiuwuMarketOutput) {
      if (!isShortTeamRestricted(session))
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(xiuwuMarketOutput));
      else
        session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群 957035373\n行情通知群 756406126");
      return;
    }
    const wulinyuanMarketOutput = getWulinyuanMarketCommandOutput(session.content, true);
    if (wulinyuanMarketOutput) {
      if (!isShortTeamRestricted(session))
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(wulinyuanMarketOutput));
      else
        session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126");
      return;
    }
    if (!isShortTeamRestricted(session))
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(output_str_steam, true));
      else
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(output_str));
    else
      session.send(shortDetailDenial());
  });
  ctx.command("詳細行情")
  .action(async ({ session }) => {
    const xiuwuMarketOutput = getXiuwuMarketCommandOutput(session.content, true);
    if (xiuwuMarketOutput) {
      if (!isShortTeamRestricted(session))
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(xiuwuMarketOutput));
      else
        session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群 957035373\n行情通知群 756406126");
      return;
    }
    const wulinyuanMarketOutput = getWulinyuanMarketCommandOutput(session.content, true);
    if (wulinyuanMarketOutput) {
      if (!isShortTeamRestricted(session))
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(wulinyuanMarketOutput));
      else
        session.send("为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126");
      return;
    }
    if (!isShortTeamRestricted(session))
      if (SteamTeamList.indexOf(session.channelId) !== -1)
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(output_str_steam, true));
      else
        session.send(h("quote", { id: session.event.message.id }) + marketOutput(output_str));
    else
      session.send(shortDetailDenial());
  });
  ctx.middleware(async (session, next) => {
    if ((session.content.includes('时价') && session.content[0] == "时" ) || (session.content.includes('時價') && session.content[0] == "時" ) ) {
      var item = session.content.slice(2)
      item = toSimplified(item.trim())
      if (item == ""){
        return "请输入 时价[商品名称]"
      }
      if (updataNum > 5){
        return "数据源出现严重错误，请通知管理员处理"
      }
      var items_str = ""
      var short_items_str = "";
      var buyCity = []
      const steam = SteamTeamList.includes(session.channelId);
      const GoodsData = steam ? responseDataSteam : responseData;
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", steam);
      }
      for (var goodsName in GoodsData){
        let nameFlag : boolean = true
        if (goodsName != item){
          if (!(item in GoodsData)){
            for (let str of item){
              if (goodsName.indexOf(str) == -1){
                nameFlag = false
                break
              }
            }
          }
          else{
            nameFlag = false
          }
        }
        if (nameFlag){
          let buySection = "", craftSection = "";
          let shortBuy = "";
          const specialBuy = getWulinyuanBuyPriceLine(goodsName, steam);
          if (specialBuy || Object.keys(GoodsData[goodsName].buy ?? {}).length){
            let buyLines = "";
            //console.log(goodsName)
            for ( var cityName in GoodsData[goodsName]['buy']){
              var trend_updown = GoodsData[goodsName]['buy'][cityName]['trend'] === "up" ? "↑" : "↓"
              let time = intervalTime(GoodsData[goodsName]['buy'][cityName]['time'])
              buyLines = buyLines + cityName + " " + GoodsData[goodsName]['buy'][cityName]['variation'] + "%" + trend_updown + " 时间 " + time + " " +GoodsData[goodsName]['buy'][cityName]['price'].toString() + "\n"
              buyCity.push(cityName)
            }
            buyLines += specialBuy;
            buySection = "\n商品购入：\n" + buyLines;
            if (specialBuy) shortBuy = "购入\n" + specialBuy;
          }

          var city_list = []
          for (var i = 0;i < 3;i++){
            let max_price = 0
            let max_price_city = ""
            for (var cityName in GoodsData[goodsName]['sell']){

              if (GoodsData[goodsName]['sell'][cityName]['variation'] == 0)
                continue
              if (city_list.indexOf(cityName) != -1)
                continue
              if (GoodsData[goodsName]['sell'][cityName]['price'] > max_price){
                max_price = GoodsData[goodsName]['sell'][cityName]['price']
                max_price_city = cityName
              }
            }
            if (max_price_city != "")
              city_list.push(max_price_city)
          }
          
          //console.log(city_list)




          var base_price_list = []
          let item_list = {}
          if (buyCity.length != 0){
            if (buyCity.length > 1){
              for (var buyCityName in buyCity){
                base_price_list.push(+GoodsData[goodsName]['buy'][buyCity[buyCityName]]['price'])
              }
            }
            else{
              base_price_list.push(+GoodsData[goodsName]['buy'][buyCity[0]]['price'])
            }
            for ( let cityName of city_list){
              if (GoodsData[goodsName]['sell'][cityName]['variation'] == 0)
                continue
              let profitText = ""
              var trend = GoodsData[goodsName]['sell'][cityName]['variation'] + "%"
              var trend_updown = GoodsData[goodsName]['sell'][cityName]['trend'] === "up" ? "↑" : "↓"
              var time = intervalTime(GoodsData[goodsName]['sell'][cityName]['time'])

              if (base_price_list.length > 1){
                for (var price in base_price_list){
                  profitText = profitText + buyCity[price][0] + Math.round(+GoodsData[goodsName]['sell'][cityName]['price'] * 1.2 - base_price_list[price] * 0.8) + " "
                }
              }
              else{
                profitText = profitText + Math.round(+GoodsData[goodsName]['sell'][cityName]['price'] * 1.2 - base_price_list[0] * 0.8)
              }
              item_list[cityName] = cityName + " " + trend + trend_updown + " 时间 " + time + " 利润 " + profitText;
            }
          }else{
            for (let cityName of city_list){
              if (GoodsData[goodsName]['sell'][cityName]['variation'] == 0)
                continue
              let item_str = ""
              var trend = GoodsData[goodsName]['sell'][cityName]['variation'] + "%"
              var trend_updown = GoodsData[goodsName]['sell'][cityName]['trend'] === "up" ? "↑" : "↓"
              var time = intervalTime(GoodsData[goodsName]['sell'][cityName]['time'])

              item_str = cityName + " " + trend + trend_updown + " 时间 " + time + " 售价 " + GoodsData[goodsName]['sell'][cityName]['price']
              item_list[cityName] = item_str
            }
          }

          base_price_list = []
          var base_price = 0
          for (var good in PRODUCTS){
            if (PRODUCTS[good].name === goodsName){
              if (PRODUCTS[good].craft == null)
                break
              let craftLines = "";
              for (var craftGood in PRODUCTS[good]['craft']){
                var craftBuyCity = ""
                var craftGoodsPrice = 99999
                //console.log(craftGood)
                //console.log(craftGood)
                if (craftGood in GoodsData && Object.keys(GoodsData[craftGood]['buy']).length != 0){
                  //console.log(GoodsData[craftGood])
                  for (var cityName in GoodsData[craftGood]['buy']){
                    //console.log(GoodsData[craftGood]['buy'])
                    if(GoodsData[craftGood]['buy'][cityName].price < craftGoodsPrice){
                      let trend = GoodsData[craftGood]['buy'][cityName]['variation'] + "%"
                      let trend_updown = GoodsData[craftGood]['buy'][cityName]['trend'] === "up" ? "↑" : "↓"
                      let time = intervalTime(GoodsData[craftGood]['buy'][cityName]['time'])
                      craftBuyCity = cityName
                      craftGoodsPrice = GoodsData[craftGood]['buy'][cityName].price
                      craftLines = craftLines + craftGood + " " + cityName + " " + trend + trend_updown + " 时间 " + time + " " + craftGoodsPrice + "\n"
                    }
                  }
                  base_price = base_price + PRODUCTS[good]['craft'][craftGood] * craftGoodsPrice
                  }
                else{
                  craftLines = craftLines  + craftGood + " 无出售数据,未计入成本。\n"
                }
                }
              craftSection = craftSection + "\n原材料购入：\n" + craftLines;
                base_price_list.push(base_price)
                for ( let cityName of city_list){
                  if (GoodsData[goodsName]['sell'][cityName]['variation'] == 0)
                    continue
                  var trend = GoodsData[goodsName]['sell'][cityName]['variation'] + "%"
                  var trend_updown = GoodsData[goodsName]['sell'][cityName]['trend'] === "up" ? "↑" : "↓"
                  var time = intervalTime(GoodsData[goodsName]['sell'][cityName]['time'])
                  if (!(cityName in item_list ))
                    item_list[cityName] = cityName + " " + trend + trend_updown + " 时间 " + time
                  if (base_price_list.length > 1){
                    for (var price in base_price_list){
                      item_list[cityName] = item_list[cityName] + " 制造物利润 " + Math.round(+GoodsData[goodsName]['sell'][cityName]['price'] * 1.2 - base_price_list[price] * 0.8)
                    }
                  }
                  else{
                    item_list[cityName] = item_list[cityName] + " 制造物利润 " + Math.round(+GoodsData[goodsName]['sell'][cityName]['price'] * 1.2 - base_price_list[0] * 0.8)
                    //console.log(GoodsData[goodsName]['sell'][cityName]['price'], base_price_list[0])
                  }
              }
            }
          }
          let sellLines = "", firstSell = "";
          for (const key in item_list) {
            if (!sellLines) firstSell = item_list[key];
            sellLines += item_list[key] + "\n";
          }
          const wulinyuanSellPriceLine = getWulinyuanSellPriceLine(goodsName, steam);
          if (wulinyuanSellPriceLine) {
            sellLines += "\n" + wulinyuanSellPriceLine;
            firstSell += "\n\n" + wulinyuanSellPriceLine;
          }
          items_str = "查询到商品" + goodsName + "\n" + buySection + craftSection + "\n商品出售：\n" + sellLines;
          short_items_str = goodsName + shortBuy + "出售\n" + firstSell;
          break
        }
      }

      if (items_str == ""){
        const wulinyuanCityPriceOutput = getWulinyuanCityPriceOutput(item, steam);
        if (wulinyuanCityPriceOutput) {
          items_str = wulinyuanCityPriceOutput;
          short_items_str = wulinyuanCityPriceOutput;
        }
        for (let cityName in cityItemList){
          if (cityName === wulinyuan) continue;
          if (items_str !== "") {
            break;
          }
          let nameFlag = true
          for (let str of item){
            if (cityName.indexOf(str) == -1){
              nameFlag = false
              break
            }
          }
          if (nameFlag){
            if (!isAdminSession(session)) {
              short_items_str = "为维护本群聊天环境不支持查询该城市\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126";
            }
            let cityLines = "";
            for (let goodsName in cityItemList[cityName]){
              if (!GoodsData[cityItemList[cityName][goodsName]]?.buy?.[cityName])
                continue
              //console.log(cityItemList[cityName][goodsName])
              var trend_updown = GoodsData[cityItemList[cityName][goodsName]]['buy'][cityName]['trend'] === "up" ? "↑" : "↓"
              let time = intervalTime(GoodsData[cityItemList[cityName][goodsName]]['buy'][cityName]['time'])
              cityLines = cityLines + cityItemList[cityName][goodsName] + " " + GoodsData[cityItemList[cityName][goodsName]]['buy'][cityName]['variation'] + "%" + trend_updown + " 时间 " + time + " " +GoodsData[cityItemList[cityName][goodsName]]['buy'][cityName]['price'].toString() + "\n"
            }
            items_str = "查询到城市" + cityName + "\n\n" + cityLines;
            break
          }
        }
        if (items_str == "")
          items_str = "未查询到名为" + item + "的商品或城市。"
      }
      if (!isShortTeamRestricted(session))
        return h("quote", { id: session.event.message.id }) + marketOutput(items_str, steam);
      else
        return marketOutput(short_items_str || items_str, steam);
      } else {
      // 如果去掉这一行，那么不满足上述条件的消息就不会进入下一个中间件了
      return next()
    }
  })

  ctx.middleware(async (session, next) => {
    if (session.content.includes("买价") && session.content[0] == "买" || session.content.includes("買價") && session.content[0] == "買") {
      if (isShortTeamRestricted(session)) {
        return "为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126";
      }
      var item = session.content.slice(2);
      item = toSimplified(item.trim());
      if (item == "") {
        return "请输入 买价[商品名称]";
      }
      if (updataNum > 5) {
        return "数据源出现严重错误，请通知管理员处理";
      }
      const steam = SteamTeamList.includes(session.channelId);
      const GoodsData = steam ? responseDataSteam : responseData;
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", steam);
      }
      var items_str = "";
      var buyCity = [];
      for (var goodsName in GoodsData) {
        let nameFlag = true;
        if (goodsName != item) {
          if (!(item in GoodsData)) {
            for (let str of item) {
              if (goodsName.indexOf(str) == -1) {
                nameFlag = false;
                break;
              }
            }
          } else {
            nameFlag = false;
          }
        }
        if (nameFlag) {
          let buySection = "", craftSection = "";
          const specialBuy = getWulinyuanBuyPriceLine(goodsName, steam);
          if (specialBuy || Object.keys(GoodsData[goodsName].buy ?? {}).length) {
            let buyLines = "";
            for (var cityName in GoodsData[goodsName]["buy"]) {
              var trend_updown = GoodsData[goodsName]["buy"][cityName]["trend"] === "up" ? "↑" : "↓";
              let time = intervalTime(GoodsData[goodsName]["buy"][cityName]["time"]);
              buyLines = buyLines + cityName + " " + GoodsData[goodsName]["buy"][cityName]["variation"] + "%" + trend_updown + " 时间 " + time + " " + GoodsData[goodsName]["buy"][cityName]["price"].toString() + "\n";
              buyCity.push(cityName);
            }
            buyLines += specialBuy;
            buySection = "商品购入：\n" + buyLines;
          }
          var city_list = [];
          for (var i = 0; i < 3; i++) {
            let max_price = 0;
            let max_price_city = "";
            for (var cityName in GoodsData[goodsName]["sell"]) {

              if (GoodsData[goodsName]["sell"][cityName]["variation"] == 0)
                continue;
              if (city_list.indexOf(cityName) != -1)
                continue;
              if (GoodsData[goodsName]["sell"][cityName]["price"] > max_price) {
                max_price = GoodsData[goodsName]["sell"][cityName]["price"];
                max_price_city = cityName;
              }
            }
            if (max_price_city != "")
              city_list.push(max_price_city);
          }
          var base_price_list = [];
          var base_price = 0;
          for (var good in PRODUCTS) {
            if (PRODUCTS[good].name === goodsName) {
              if (PRODUCTS[good].craft == null)
                break;
              let craftLines = "";
              for (var craftGood in PRODUCTS[good]["craft"]) {
                var craftBuyCity = "";
                var craftGoodsPrice = 99999;
                if (craftGood in GoodsData && Object.keys(GoodsData[craftGood]["buy"]).length != 0) {
                  for (var cityName in GoodsData[craftGood]["buy"]) {
                    if (GoodsData[craftGood]["buy"][cityName].price < craftGoodsPrice) {
                      let trend = GoodsData[craftGood]["buy"][cityName]["variation"] + "%";
                      let trend_updown2 = GoodsData[craftGood]["buy"][cityName]["trend"] === "up" ? "↑" : "↓";
                      let time = intervalTime(GoodsData[craftGood]["buy"][cityName]["time"]);
                      craftBuyCity = cityName;
                      craftGoodsPrice = GoodsData[craftGood]["buy"][cityName].price;
                      craftLines = craftLines + craftGood + " " + cityName + " " + trend + trend_updown2 + " 时间 " + time + " " + craftGoodsPrice + "\n";
                    }
                  }
                  base_price = base_price + PRODUCTS[good]["craft"][craftGood] * craftGoodsPrice;
                } else {
                  craftLines = craftLines + craftGood + " 无出售数据。\n";
                }
              }
              craftSection = craftSection + "原材料购入：\n" + craftLines;
            }
          }
          items_str = "查询到商品" + goodsName + "\n" + buySection + craftSection;
          break;
        }
      }
      if (items_str == "") {
        const wulinyuanCityPriceOutput = getWulinyuanCityPriceOutput(item, steam);
        if (wulinyuanCityPriceOutput) {
          items_str = wulinyuanCityPriceOutput;
        }
        for (let cityName2 in cityItemList) {
          if (cityName2 === wulinyuan) continue;
          if (items_str !== "") {
            break;
          }
          let nameFlag = true;
          for (let str of item) {
            if (cityName2.indexOf(str) == -1) {
              nameFlag = false;
              break;
            }
          }
          if (nameFlag) {
            let cityLines = "";
            for (let goodsName2 in cityItemList[cityName2]) {
              if (!GoodsData[cityItemList[cityName2][goodsName2]]?.buy?.[cityName2])
                continue;
              var trend_updown = GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["trend"] === "up" ? "↑" : "↓";
              let time = intervalTime(GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["time"]);
              cityLines = cityLines + cityItemList[cityName2][goodsName2] + " " + GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["variation"] + "%" + trend_updown + " 时间 " + time + " " + GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["price"].toString() + "\n";
            }
            items_str = "查询到城市" + cityName2 + "\n\n" + cityLines;
            break;
          }
        }
        if (items_str == "")
          items_str = "未查询到名为" + item + "的商品或城市。";
      }
      return h("quote", { id: session.event.message.id }) + marketOutput(items_str, steam);
    } else {
      return next();
    }
  });

  ctx.middleware(async (session, next) => {
    if (session.content.includes("详价") && session.content[0] == "详" || session.content.includes("詳價") && session.content[0] == "詳") {
      if (isShortTeamRestricted(session)) {
        return "为维护本群聊天环境不支持本指令\n如有需要请加入以下群聊:\n行情查询群:957035373\n行情通知群:756406126";
      }
      const steam = SteamTeamList.includes(session.channelId);
      const GoodsData = steam ? responseDataSteam : responseData;
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", steam);
      }
      var item = session.content.slice(2);
      item = toSimplified(item.trim());
      if (item == "") {
        return "请输入 详价[商品名称]";
      }
      if (updataNum > 5) {
        return "数据源出现严重错误，请通知管理员处理";
      }
      var items_str = "";
      var buyCity = [];
      for (var goodsName in GoodsData) {
        let nameFlag = true;
        if (goodsName != item) {
          if (!(item in GoodsData)) {
            for (let str of item) {
              if (goodsName.indexOf(str) == -1) {
                nameFlag = false;
                break;
              }
            }
          } else {
            nameFlag = false;
          }
        }
        if (nameFlag) {
          let buySection = "", craftSection = "";
          const specialBuy = getWulinyuanBuyPriceLine(goodsName, steam);
          if (specialBuy || Object.keys(GoodsData[goodsName].buy ?? {}).length) {
            let buyLines = "";
            for (var cityName in GoodsData[goodsName]["buy"]) {
              var trend_updown = GoodsData[goodsName]["buy"][cityName]["trend"] === "up" ? "↑" : "↓";
              let time2 = intervalTime(GoodsData[goodsName]["buy"][cityName]["time"]);
              buyLines = buyLines + cityName + " " + GoodsData[goodsName]["buy"][cityName]["variation"] + "%" + trend_updown + " 时间 " + time2 + " " + GoodsData[goodsName]["buy"][cityName]["price"].toString() + "\n";
              buyCity.push(cityName);
            }
            buyLines += specialBuy;
            buySection = "\n商品购入：\n" + buyLines;
          }
          var base_price_list = [];
          let item_list = {};
          if (buyCity.length != 0) {
            if (buyCity.length > 1) {
              for (var buyCityName in buyCity) {
                base_price_list.push(+GoodsData[goodsName]["buy"][buyCity[buyCityName]]["price"]);
              }
            } else {
              base_price_list.push(+GoodsData[goodsName]["buy"][buyCity[0]]["price"]);
            }
            for (var cityName in GoodsData[goodsName]["sell"]) {
              if (GoodsData[goodsName]["sell"][cityName]["variation"] == 0)
                continue;
              let profitText = "";
              var trend = GoodsData[goodsName]["sell"][cityName]["variation"] + "%";
              var trend_updown = GoodsData[goodsName]["sell"][cityName]["trend"] === "up" ? "↑" : "↓";
              var time = intervalTime(GoodsData[goodsName]["sell"][cityName]["time"]);
              if (base_price_list.length > 1) {
                for (var price in base_price_list) {
                  profitText = profitText + buyCity[price][0] + Math.round(+GoodsData[goodsName]["sell"][cityName]["price"] * 1.2 - base_price_list[price] * 0.8) + " ";
                }
              } else {
                profitText = profitText + Math.round(+GoodsData[goodsName]["sell"][cityName]["price"] * 1.2 - base_price_list[0] * 0.8);
              }
              item_list[cityName] = cityName + " " + trend + trend_updown + " 时间 " + time + " 利润 " + profitText;
            }
          } else {
            for (var cityName in GoodsData[goodsName]["sell"]) {
              if (GoodsData[goodsName]["sell"][cityName]["variation"] == 0)
                continue;
              let item_str = "";
              var trend = GoodsData[goodsName]["sell"][cityName]["variation"] + "%";
              var trend_updown = GoodsData[goodsName]["sell"][cityName]["trend"] === "up" ? "↑" : "↓";
              var time = intervalTime(GoodsData[goodsName]["sell"][cityName]["time"]);
              item_str = cityName + " " + trend + trend_updown + " 时间 " + time + " 售价 " + GoodsData[goodsName]["sell"][cityName]["price"];
              item_list[cityName] = item_str;
            }
          }
          base_price_list = [];
          var base_price = 0;
          for (var good in PRODUCTS) {
            if (PRODUCTS[good].name === goodsName) {
              if (PRODUCTS[good].craft == null)
                break;
              let craftLines = "";
              for (var craftGood in PRODUCTS[good]["craft"]) {
                var craftBuyCity = "";
                var craftGoodsPrice = 99999;
                if (craftGood in GoodsData && Object.keys(GoodsData[craftGood]["buy"]).length != 0) {
                  for (var cityName in GoodsData[craftGood]["buy"]) {
                    if (GoodsData[craftGood]["buy"][cityName].price < craftGoodsPrice) {
                      let trend2 = GoodsData[craftGood]["buy"][cityName]["variation"] + "%";
                      let trend_updown2 = GoodsData[craftGood]["buy"][cityName]["trend"] === "up" ? "↑" : "↓";
                      let time2 = intervalTime(GoodsData[craftGood]["buy"][cityName]["time"]);
                      craftBuyCity = cityName;
                      craftGoodsPrice = GoodsData[craftGood]["buy"][cityName].price;
                      craftLines = craftLines + craftGood + " " + cityName + " " + trend2 + trend_updown2 + " 时间 " + time2 + " " + craftGoodsPrice + "\n";
                    }
                  }
                  base_price = base_price + PRODUCTS[good]["craft"][craftGood] * craftGoodsPrice;
                } else {
                  craftLines = craftLines + craftGood + " 无出售数据,未计入成本。\n";
                }
              }
              craftSection = craftSection + "\n原材料购入：\n" + craftLines;
              base_price_list.push(base_price);
              for (var cityName in GoodsData[goodsName]["sell"]) {
                if (GoodsData[goodsName]["sell"][cityName]["variation"] == 0)
                  continue;
                var trend = GoodsData[goodsName]["sell"][cityName]["variation"] + "%";
                var trend_updown = GoodsData[goodsName]["sell"][cityName]["trend"] === "up" ? "↑" : "↓";
                var time = intervalTime(GoodsData[goodsName]["sell"][cityName]["time"]);
                if (!(cityName in item_list))
                  item_list[cityName] = cityName + " " + trend + trend_updown + " 时间 " + time;
                if (base_price_list.length > 1) {
                  for (var price in base_price_list) {
                    item_list[cityName] = item_list[cityName] + " 制造物利润 " + Math.round(+GoodsData[goodsName]["sell"][cityName]["price"] * 1.2 - base_price_list[price] * 0.8);
                  }
                } else {
                  item_list[cityName] = item_list[cityName] + " 制造物利润 " + Math.round(+GoodsData[goodsName]["sell"][cityName]["price"] * 1.2 - base_price_list[0] * 0.8);
                }
              }
            }
          }
          let sellLines = "";
          for (const key in item_list) sellLines += item_list[key] + "\n";
          const wulinyuanSellPriceLine = getWulinyuanSellPriceLine(goodsName, steam);
          if (wulinyuanSellPriceLine) sellLines += "\n" + wulinyuanSellPriceLine;
          items_str = "查询到商品" + goodsName + "\n" + buySection + craftSection + "\n商品出售：\n" + sellLines;
          break;
        }
      }
      if (items_str == "") {
        const wulinyuanCityPriceOutput = getWulinyuanCityPriceOutput(item, steam);
        if (wulinyuanCityPriceOutput) {
          return h("quote", { id: session.event.message.id }) + marketOutput(wulinyuanCityPriceOutput, steam);
        }
        for (let cityName2 in cityItemList) {
          if (cityName2 === wulinyuan) continue;
          let nameFlag = true;
          for (let str of item) {
            if (cityName2.indexOf(str) == -1) {
              nameFlag = false;
              break;
            }
          }
          if (nameFlag) {
            let cityLines = "";
            for (let goodsName2 in cityItemList[cityName2]) {
              if (!GoodsData[cityItemList[cityName2][goodsName2]]?.buy?.[cityName2])
                continue;
              var trend_updown = GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["trend"] === "up" ? "↑" : "↓";
              let time2 = intervalTime(GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["time"]);
              cityLines = cityLines + cityItemList[cityName2][goodsName2] + " " + GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["variation"] + "%" + trend_updown + " 时间 " + time2 + " " + GoodsData[cityItemList[cityName2][goodsName2]]["buy"][cityName2]["price"].toString() + "\n";
            }
            items_str = "查询到城市" + cityName2 + "\n\n" + cityLines;
            break;
          }
        }
        if (items_str == "")
          items_str = "未查询到名为" + item + "的商品或城市。";
      }
      return h("quote", { id: session.event.message.id }) + marketOutput(items_str, steam);
    } else {
      return next();
    }
  });

  ctx.command("无往不利成就")
  .action(async ({ session }) => {
      var GoodsData: GetPricesProducts;
      if (SteamTeamList.indexOf(session.channelId) !== -1){
        GoodsData = responseDataSteam
      }
      else{
        GoodsData = responseData
      }
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", SteamTeamList.indexOf(session.channelId) !== -1);
      }
    if (updataNum < 5){
      var sellPrice = 0
      var sellCity = ""
      var sellVariation = ""
      var sellTrend_updown = ""
      for (var cityName in GoodsData["纯金线材"]['sell']){
          if ( GoodsData["纯金线材"]['sell'][cityName].price > sellPrice){
            sellPrice = GoodsData["纯金线材"]['sell'][cityName].price
            sellCity = cityName
            sellVariation = +GoodsData['纯金线材']['sell'][cityName].variation + "%"
            sellTrend_updown = GoodsData['纯金线材']['sell'][cityName].trend === "up" ? "↑" : "↓"
          }
      }

      var buyPrice = GoodsData['沙金']['buy']['淘金乐园'].price
      var buyVariation = +GoodsData['沙金']['buy']['淘金乐园'].variation + "%"
      var buyTrend_updown = GoodsData['沙金']['buy']['淘金乐园'].trend === "up" ? "↑" : "↓"

      var price = Math.round(sellPrice * 1.2 - buyPrice * 0.75 * 0.8)
      //console.log(sellPrice, buyPrice)
      var needNum = Math.ceil(5000000 / ((sellPrice * 1.2) - (buyPrice * 0.75 * 0.8)))

      const outputStr = "无往不利成就计算\n三级制造台 满抬满砍 未计算副产 未计算垃圾\n" +
        "当前最低沙金 淘金乐园 " + buyVariation + buyTrend_updown + " " + buyPrice + "\n" +
        "当前最高金线 " + sellCity + " " + sellVariation + sellTrend_updown + " 利润：" + price + "\n" +
        "大概所需金线数量" + needNum.toString();
      session.send(h('quote', { id: session.messageId }) + marketOutput(outputStr, SteamTeamList.indexOf(session.channelId) !== -1))
    }
    else
      session.send(h('quote', { id: session.messageId }) + "数据源出现严重错误，请通知管理员处理")

    //console.log(outputStr)
    //session.send(h('at', { id: session.userId }) + outputStr)
  });

  ctx.middleware(async (session, next) => {
    if (session.content.includes('点石成金成就计算') && session.content[0] == "点") {
      var GoodsData: GetPricesProducts;
      if (SteamTeamList.indexOf(session.channelId) !== -1){
        GoodsData = responseDataSteam
      }
      else{
        GoodsData = responseData
      }
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", SteamTeamList.indexOf(session.channelId) !== -1);
      }
      var num = session.content.slice(8)
      num = num.trim()
      if (num == "")
        num = "1136"

      if (updataNum > 5)
        return "数据源出现严重错误，请通知管理员处理"
      
      var sellPrice = 0
      var sellCity = ""
      var sellVariation = ""
      var sellTrend_updown = ""
      for (var cityName in GoodsData["纯金线材"]['sell']){
          if ( GoodsData["纯金线材"]['sell'][cityName].price > sellPrice){
            sellPrice = GoodsData["纯金线材"]['sell'][cityName].price
            sellCity = cityName
            sellVariation = +GoodsData['纯金线材']['sell'][cityName].variation + "%"
            sellTrend_updown = GoodsData['纯金线材']['sell'][cityName].trend === "up" ? "↑" : "↓"
          }
      }

      var buyPrice = GoodsData['沙金']['buy']['淘金乐园'].price
      var buyVariation = +GoodsData['沙金']['buy']['淘金乐园'].variation + "%"
      var buyTrend_updown = GoodsData['沙金']['buy']['淘金乐园'].trend === "up" ? "↑" : "↓"

      var price = Math.round(sellPrice * 1.2 - buyPrice * 0.75 * 0.8)
      //console.log(sellPrice, buyPrice)
      var needNum = Math.ceil(11360000 / ((sellPrice * 1.2) - (buyPrice * 0.75 * 0.8)))
      let outputStr: string
      if (needNum <= 1136 && +num >= needNum ){
        outputStr = "点石成金成就计算\n三级制造台 满抬满砍 未计算副产 未计算垃圾\n\n" +
          "当前最低沙金 淘金乐园 " + buyVariation + buyTrend_updown + " " + buyPrice + "\n" +
          "当前最高金线 " + sellCity + " " + sellVariation + sellTrend_updown + " 利润：" + price + "\n" +
          "当前行情可以直接完成点石成金成就\n" +
          "大概所需金线数量" + needNum.toString();
      }
      else{
        let needPrice = (+num * sellPrice * 1.2 - 11360000) / (+num * 0.75 * 0.8)
        //let needPrice = (+num * 8525 * 1.2 *  1.2 - 11360000) / (+num * 0.75 * 0.8)
        let needVariation =  Math.floor(needPrice / buyPrice * 100)
        //console.log(needPrice)
        //console.log(needVariation)
        if(needVariation >= 60){
          outputStr = "点石成金成就计算\n三级制造台 满抬满砍 未计算副产 未计算垃圾\n\n" +
            "当前最低沙金 淘金乐园 " + buyVariation + buyTrend_updown + " " + buyPrice + "\n" +
            "当前最高金线 " + sellCity + " " + sellVariation + sellTrend_updown + " 利润：" + price + "\n" +
            "当前价格无法直接完成点石成金成就\n\n" +
            "假如你已有金线数量为" + num + "\n\n" +
            "你需要保证你购买的沙金价格大概在" + needVariation + "%" + "及以下才能达成成就";
        }else{
          outputStr = "点石成金成就计算\n三级制造台 满抬满砍 未计算副产 未计算垃圾\n\n" +
            "当前最低沙金 淘金乐园 " + buyVariation + buyTrend_updown + " " + buyPrice + "\n" +
            "当前最高金线 " + sellCity + " " + sellVariation + sellTrend_updown + " 利润：" + price + "\n\n" +
            "假如你已有金线数量为" + num + "\n" +
            "当前无法以任何方式完成点石成金成就 请等待金线价格上涨";
        }
      }
      //console.log(outputStr)
      //session.send(h('at', { id: session.userId }) + outputStr)
      session.send(h('quote', { id: session.messageId }) + marketOutput(outputStr, SteamTeamList.indexOf(session.channelId) !== -1))
    }else {
      // 如果去掉这一行，那么不满足上述条件的消息就不会进入下一个中间件了
      return next()
    }
  })

  ctx.command("有行情吗")
  .action(async ({ session }) => {
    if (updataNum < 5){
      var GoodsData: GetPricesProducts;
      if (SteamTeamList.indexOf(session.channelId) !== -1){
        GoodsData = responseDataSteam
      }
      else{
        GoodsData = responseData
      }
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", SteamTeamList.indexOf(session.channelId) !== -1);
      }
      let out_str = ""
      const { score: min, lowScore: low_min } = SteamTeamList.includes(session.channelId) ? steamMarketState : marketState
      const big = min >= bigPrice
      const small = min >= smallPrice && min < bigPrice
      if (min < smallPrice && low_min < lowSmallPrice) {
        out_str = "没有"
      } else if (low_min >= lowSmallPrice && low_min < lowBigPrice) {
        out_str = big ? "有大行情和非海角城小行情" : small ? "有小行情和非海角城小行情" : "有非海角城小行情"
      } else if (low_min >= lowBigPrice) {
        out_str = big ? "有大行情和非海角城大行情" : small ? "有小行情和非海角城大行情" : "有非海角城大行情"
      } else {
        out_str = big ? "有大行情" : small ? "有小行情" : ""
      }
      session.send((h('quote', { id: session.messageId })) + marketOutput(out_str, SteamTeamList.indexOf(session.channelId) !== -1))
    }
    else
      session.send((h('quote', { id: session.messageId })) + "数据源出现严重错误，请通知管理员处理")  
  })

  ctx.command("有行情嗎")
  .action(async ({ session }) => {
    if (updataNum < 5){
      var GoodsData: GetPricesProducts;
      if (SteamTeamList.indexOf(session.channelId) !== -1){
        GoodsData = responseDataSteam
      }
      else{
        GoodsData = responseData
      }
      if (!GoodsData || Object.keys(GoodsData).length === 0) {
        return marketOutput("", SteamTeamList.indexOf(session.channelId) !== -1);
      }
      let out_str = ""
      const { score: min, lowScore: low_min } = SteamTeamList.includes(session.channelId) ? steamMarketState : marketState
      const big = min >= bigPrice
      const small = min >= smallPrice && min < bigPrice
      if (min < smallPrice && low_min < lowSmallPrice) {
        out_str = "没有"
      } else if (low_min >= lowSmallPrice && low_min < lowBigPrice) {
        out_str = big ? "有大行情和非海角城小行情" : small ? "有小行情和非海角城小行情" : "有非海角城小行情"
      } else if (low_min >= lowBigPrice) {
        out_str = big ? "有大行情和非海角城大行情" : small ? "有小行情和非海角城大行情" : "有非海角城大行情"
      } else {
        out_str = big ? "有大行情" : small ? "有小行情" : ""
      }
      session.send((h('quote', { id: session.messageId })) + marketOutput(out_str, SteamTeamList.indexOf(session.channelId) !== -1))
    }
    else
      session.send((h('quote', { id: session.messageId })) + "数据源出现严重错误，请通知管理员处理")  
  })

  ctx.command("数据更新")
  .action(async ({ session }) => {
    if (isAdminSession(session)){
      session.send("正在更新数据ing......")
      errorNum = 0
      updata_columba_data(ctx)
    }
    else{
      session.send("权限不足")
    }
  })
  ctx.middleware(async (session, next) => {
    if (session.channelId == "957035373") {
      const content = session.stripped?.content ?? session.content;
      if (isPersonalTradeMessage(content) || isWulinyuanControlMessage(content)) return next()
      if (isAdminSession(session) || isAllowedSpecialCurrencyMessage(session.content) || session.content.includes("数据更新") || session.content.includes("有行情嗎") || session.content.includes("有行情吗") || session.content.includes("无往不利成就") || session.content.includes("詳細行情") || session.content.includes("当前行情") || session.content.includes("详细行情") || session.content.includes("無海行情") || session.content.includes("當前行情") || session.content.includes("无海行情") || session.content.includes("菜单") || session.content.includes("wiki") || session.content.includes("科伦巴商会") || session.content.includes("配队攻略") || session.content.includes("乘员图鉴") || session.content.includes("装备图鉴") || session.content.includes("武装图鉴") || session.content.includes("词条图鉴") || session.content.includes("伤害公式") || session.content.includes("客运路线") || session.content.includes("雷索周报") || session.content.includes("兑换码") || session.content.includes("表情包制作") || session.content.includes("制造数据") || session.content.includes("新手攻略")) {
        let i;
        i = i;
      } else
        ctx.bots["onebot:" + qqID].deleteMessage(session.channelId, session.messageId);
    } else {
      return next();
    }
  });

}
