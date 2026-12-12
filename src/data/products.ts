import { Product, ProductUnlockConditions } from "../interfaces/product";
import {
  GOODS_UNLOCK_CONDITIONS as goodsUnlockConditions,
  PRODUCTS as pdtData,
} from "resonance-data-columba/dist/columbabuild";


export var product = []

export var PRODUCT_UNLOCK_CONDITIONS: ProductUnlockConditions = goodsUnlockConditions;

// 商会接口按上游顺序从 1 编号。本地商品表还包含仅在官方行情出现的商品。
export const COLUMBA_PRODUCTS: Product[] = Object.values(pdtData) as Product[];

export var PRODUCTS: Product[] = COLUMBA_PRODUCTS;

export function products_set (pdtData, goodsUnlockConditions){
  const pdts: Product[] = Object.values(pdtData) as Product[];
  PRODUCTS = pdts
  PRODUCT_UNLOCK_CONDITIONS = goodsUnlockConditions;
}

export function products_set_new (pdtData){
  const pdts: Product[] = Object.values(pdtData) as Product[];
  PRODUCTS = pdts
}
