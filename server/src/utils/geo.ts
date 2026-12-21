export const CITY_CENTERS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: 'MG Road, Bengaluru' },
  Mumbai: { lat: 19.0760, lng: 72.8777, defaultAddress: 'Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.2090, defaultAddress: 'Connaught Place, Delhi' },
  Hyderabad: { lat: 17.3850, lng: 78.4867, defaultAddress: 'Banjara Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'T. Nagar, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Koregaon Park, Pune' },
};

export function getCityCenter(city: string): { lat: number; lng: number; defaultAddress: string } {
  const normalized = Object.keys(CITY_CENTERS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return normalized ? CITY_CENTERS[normalized] : CITY_CENTERS.Bengaluru;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculateTravelMinutes(
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  const km = haversineKm(restLat, restLng, userLat, userLng);
  // ~2.2 minutes per km in city traffic, minimum 5 minutes, capped at 35 for same-city
  return Math.max(5, Math.min(45, Math.round(km * 2.2)));
}

export function calculateEtaMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  return prepMinutes + calculateTravelMinutes(restLat, restLng, userLat, userLng);
}
