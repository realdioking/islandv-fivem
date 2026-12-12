import type { Vec3 } from '../core/player';

/** Farming-Daten (farming_field / farming_processor / farming_sell) */
export interface Field {
  id: number;
  name: string;
  pos: Vec3;
  itemId: number;
  min: number;
  max: number;
  distance: number;
  farmingTime: number;
  needItem: number;
  animDict: string;
  animName: string;
  animFlag: number;
}
export interface Processor {
  id: number;
  name: string;
  pos: Vec3;
  itemId: number;
  amount: number;
  outItem: number;
  outAmount: number;
  time: number;
  fractionId: number;
}
export interface Seller {
  id: number;
  name: string;
  pos: Vec3;
  itemId: number;
  amount: number;
  price: number;
  fractionId: number;
}
