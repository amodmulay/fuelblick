import type { ReactNode } from 'react';

// iPadOS reports itself as Macintosh, so this covers iPhone, iPad and Mac.
const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
const APP = apple ? 'Apple Maps' : 'Google Maps';

/** Driving directions from the current location: Apple Maps on Apple devices, Google Maps everywhere else. */
export const mapsUrl = (lat: number, lng: number) => apple
  ? `https://maps.apple.com/directions?destination=${lat},${lng}&mode=driving`
  : `https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lng}&travelmode=driving`;

/** An address that opens directions. Safe inside a tappable row: the tap does not reach the row. */
export default function MapLink({ lat, lng, children }: { lat: number; lng: number; children: ReactNode }) {
  return <a className="maplink muted small" href={mapsUrl(lat, lng)} target="_blank" rel="noopener noreferrer" title={`Directions in ${APP}`} data-track="directions" onClick={(e) => e.stopPropagation()}>{children}</a>;
}
