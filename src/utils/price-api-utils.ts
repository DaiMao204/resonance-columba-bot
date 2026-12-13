import { CITIES as COLUMBA_CITIES } from "resonance-data-columba/dist/columbabuild";
import { products_default } from "../data/data";
import { COLUMBA_PRODUCTS } from "../data/products";
import { cityList } from "../data/cicies";
import type {
  GetPricesProduct,
  GetPricesProductPrice,
  GetPricesProducts,
  LbGetPricesProductCityPrice,
  LbGetPricesProducts,
  NewGetPricesProducts,
  NewGetPricesProductCityPrice,
} from "../interfaces/get-prices";

// 商会没有整批刷新时间，按本批有效报价的最新时间标记缓存。
export function latestQuoteTime(prices: GetPricesProducts) {
  let latest = 0;
  for (const item of Object.values(prices)) {
    for (const side of [item.buy, item.sell]) {
      for (const quote of Object.values(side ?? {})) {
        if (quote.price > 0 && Number.isFinite(quote.time)) latest = Math.max(latest, quote.time);
      }
    }
  }
  return latest;
}

export const convertFirebaseDataToGetPricesData = (data: LbGetPricesProducts, cityNames = cityList): GetPricesProducts => {
  const responseData: GetPricesProducts = {};
  for (const productId in data) {
    const product = COLUMBA_PRODUCTS[+productId - 1];
    if (!product) throw new Error(`未知的商会商品编号：${productId}`);
    const pdt = data[productId];
    const pdtData: GetPricesProduct = {};
    for (const type in pdt) {
      const typeData: GetPricesProductPrice = {};
      const basePrices = type === "b" ? product.buyPrices : product.sellPrices;
      for (const cityId in pdt[type]) {
        const city = COLUMBA_CITIES[+cityId - 1];
        if (!cityNames.includes(city)) continue;
        const cityData: LbGetPricesProductCityPrice = pdt[type][cityId];
        let price = cityData.p;
        const basePrice = basePrices?.[city];
        if (!price && basePrice) {
          price = Math.round((basePrice * cityData.v) / 100);
        }
        typeData[city] = {
          trend: cityData.t === 0 ? "down" : "up",
          variation: cityData.v,
          time: cityData.ti,
          price,
        };
      }
      pdtData[type === "b" ? "buy" : "sell"] = typeData;
    }
    responseData[product.name] = pdtData;
  }
  return responseData;
};

export const convertFirebaseDataToGetPricesDataNew = (data: NewGetPricesProducts, cityList, fillMissingStaticPrices = false): GetPricesProducts => {
  const responseData2: GetPricesProducts = {};
  for (const pdtName in data) {
    const pdt = data[pdtName];
    const pdtData2:GetPricesProduct = {};
    pdtData2["buy"] = {};
    pdtData2["sell"] = {};
    for (const type in pdt) {
      const typeData:GetPricesProductPrice = {};
      for (let city in pdt[type]) {
        const cityData:NewGetPricesProductCityPrice = pdt[type][city];
        if (city == "7号自由港")
          city = "七号自由港";
        if (cityList.indexOf(city) === -1)
          continue;
        typeData[city] = {
          trend: cityData.trend === -1 ? "down" : "up",
          variation: Math.round(cityData.price / cityData.base_price * 100),
          time: cityData.ti,
          price: cityData.price
        };
      }
      if (type == "buy") {
        pdtData2["buy"] = typeData;
      } else {
        pdtData2["sell"] = typeData;
      }
    }
    if (fillMissingStaticPrices) {
      const product = products_default.find((item) => item.name === pdtName);
      if (product) {
        for (const city of cityList) {
          const buyPrice = product.buyPrices?.[city];
          if (!pdtData2["buy"][city]?.price && typeof buyPrice === "number" && buyPrice > 0) {
            pdtData2["buy"][city] = {
              trend: "up",
              variation: 100,
              time: 0,
              price: buyPrice,
            };
          }
          const sellPrice = product.sellPrices?.[city];
          if (!pdtData2["sell"][city]?.price && typeof sellPrice === "number" && sellPrice > 0) {
            pdtData2["sell"][city] = {
              trend: "up",
              variation: 100,
              time: 0,
              price: sellPrice,
            };
          }
        }
      }
    }
    responseData2[pdtName] = pdtData2;
  }
  return responseData2;
};
