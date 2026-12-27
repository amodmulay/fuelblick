// How much one fill-up is: litres of fuel. A device setting; shown as "50 L ≈ 89,50 €" next to the price.
import { read } from './api';

export type Fill = { l: number };
export const LITRES = [20, 30, 40, 50, 60, 70];
const KEY = 'tanken-fill';
export const loadFill = (): Fill => ({ l: read<Partial<Fill>>(KEY)?.l ?? 50 });
export const saveFill = (f: Fill) => { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* not remembered */ } };
export const eur = (v: number) => `${(Math.round(v * 100) / 100).toFixed(2).replace('.', ',')} €`;
