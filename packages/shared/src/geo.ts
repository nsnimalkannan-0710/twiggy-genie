const EARTH_RADIUS_KM = 6371;
const AVG_SPEED_KM_PER_MIN = 15 / 60; // 15 km/h urban food delivery
const MIN_TRAVEL_MINUTES = 5;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function calculateTravelMinutes(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return MIN_TRAVEL_MINUTES;
  }
  return Math.max(MIN_TRAVEL_MINUTES, Math.round(distanceKm / AVG_SPEED_KM_PER_MIN));
}

export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): {
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
} {
  const safePrep = Math.max(0, Math.round(prepMinutes));
  const travelMinutes = calculateTravelMinutes(distanceKm);
  return {
    prepMinutes: safePrep,
    travelMinutes,
    etaMinutes: safePrep + travelMinutes,
  };
}
