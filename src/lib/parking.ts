// Parking: car parks around a place from our /api/parking (OpenStreetMap + live free spaces from MobiData BW).
import { PARKING_URL } from './config';
import { fetchCell, km } from './api';

export type Kind = 'garage' | 'underground' | 'surface';
export type Spot = {
  id: string; lat: number; lng: number; name: string; kind: Kind; pr?: boolean; cap?: number; fee?: boolean; height?: number; free?: number; freeAt?: string;
};
export type ParkingData = { places: Spot[]; by: string[]; at: string };

export const fetchParking = (lat: number, lng: number, force = false) =>
  fetchCell<ParkingData>({ url: PARKING_URL, store: 'tanken-parking', ttlMs: 5 * 60_000, area: 'api:parking', ok: (d) => Array.isArray(d.places) }, lat, lng, force);

/** The nearest car parks within 5 km. */
export const nearest = (places: Spot[], lat: number, lng: number, n = 40): (Spot & { dist: number })[] =>
  places.map((s) => ({ ...s, dist: km(lat, lng, s.lat, s.lng) })).filter((s) => s.dist <= 5).sort((a, b) => a.dist - b.dist).slice(0, n);

const KIND: Record<Kind, string> = { garage: 'Parking garage', underground: 'Underground car park', surface: 'Open car park' };
export const nameOf = (s: Spot) => s.name || KIND[s.kind];
/** "Underground car park · 266 spaces · max 2,00 m · paid" with only what is known. */
export const facts = (s: Spot) => [
  s.name ? KIND[s.kind] : '', s.pr ? 'Park + Ride' : '', s.cap ? `${s.cap} spaces` : '',
  s.height ? `max ${(s.height / 100).toFixed(2).replace('.', ',')} m` : '', s.fee === true ? 'paid' : s.fee === false ? 'free of charge' : '',
].filter(Boolean).join(' · ');

/** Occupancy is shown for 30 minutes only (a saved list can be older than that). */
export const isLive = (s: Spot) => s.free != null && !!s.freeAt && Date.now() - Date.parse(s.freeAt) < 30 * 60_000;

/** Google Maps driving directions; opens the installed app, or the website. */
export const navUrl = (s: Spot) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=driving`;
