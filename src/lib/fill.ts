// How much one fill-up is: litres of fuel, kWh of electricity. A device setting; shown as "50 L ≈ 89,50 €" next to the price.
import { read } from './api';

export type Fill = { l: number; kwh: number };
export const LITRES = [20, 30, 40, 50, 60, 70];
// 30 kWh: a typical top-up (about 10 to 80 % of a 40 to 75 kWh battery).
export const KWHS = [10, 20, 30, 40, 50, 60];
const KEY = 'tanken-fill';
export const loadFill = (): Fill => { const f = read<Partial<Fill>>(KEY); return { l: f?.l ?? 50, kwh: f?.kwh ?? 30 }; };
export const saveFill = (f: Fill) => { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* not remembered */ } };
export const eur = (v: number) => `${(Math.round(v * 100) / 100).toFixed(2).replace('.', ',')} €`;
