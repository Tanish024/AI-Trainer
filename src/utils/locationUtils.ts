import { LatLng } from '@/types/maps';

/**
 * Calculate the distance between two points using the Haversine formula
 * @param point1 - First coordinate point
 * @param point2 - Second coordinate point
 * @returns Distance in kilometers
 */
export function calculateDistance(point1: LatLng, point2: LatLng): number {
  const R = 6371; // Earth's radius in kilometers
  const dLat = toRadians(point2.lat - point1.lat);
  const dLng = toRadians(point2.lng - point1.lng);
  
  const rawA =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(point1.lat)) * Math.cos(toRadians(point2.lat)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const a = Math.max(0, Math.min(1, rawA));

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Convert degrees to radians
 * @param degrees - Angle in degrees
 * @returns Angle in radians
 */
function toRadians(degrees: number): number {
  return degrees * (Math.PI / 180);
}

/**
 * Format distance for display
 * @param distance - Distance in kilometers
 * @returns Formatted distance string
 */
export function formatDistance(distance: number): string {
  if (!Number.isFinite(distance) || distance < 0) {
    return '0m';
  }
  if (distance < 1) {
    return `${Math.round(distance * 1000)}m`;
  }
  return `${distance.toFixed(1)}km`;
}

/**
 * Check if a point is within a certain radius of another point
 * @param center - Center point
 * @param point - Point to check
 * @param radiusKm - Radius in kilometers
 * @returns True if point is within radius
 */
export function isWithinRadius(center: LatLng, point: LatLng, radiusKm: number): boolean {
  if (!Number.isFinite(radiusKm) || radiusKm < 0) return false;
  const distance = calculateDistance(center, point);
  return distance <= radiusKm;
}

/**
 * Get the bounds for a given center point and radius
 * @param center - Center point
 * @param radiusKm - Radius in kilometers
 * @returns Bounds object with north, south, east, west coordinates
 */
export function getBoundsFromRadius(center: LatLng, radiusKm: number) {
  const safeRadius = Number.isFinite(radiusKm) && radiusKm >= 0 ? radiusKm : 0;
  const latDelta = safeRadius / 111; // Approximate km per degree latitude
  const cosLat = Math.max(Math.abs(Math.cos(toRadians(center.lat))), 0.01);
  const lngDelta = safeRadius / (111 * cosLat); // Clamped to avoid division by zero near poles

  return {
    north: Math.min(90, center.lat + latDelta),
    south: Math.max(-90, center.lat - latDelta),
    east: center.lng + lngDelta,
    west: center.lng - lngDelta,
  };
}

/**
 * Validate latitude and longitude values
 * @param lat - Latitude value
 * @param lng - Longitude value
 * @returns True if coordinates are valid
 */
export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !isNaN(lat) &&
    !isNaN(lng)
  );
}

/**
 * Validate a LatLng object
 * @param location - LatLng object to validate
 * @returns True if location is valid
 */
export function isValidLocation(location: LatLng): boolean {
  return Boolean(
    location &&
    typeof location === 'object' &&
    'lat' in location &&
    'lng' in location &&
    isValidCoordinate(location.lat, location.lng)
  );
}