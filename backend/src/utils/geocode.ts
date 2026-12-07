/**
 * Best-effort reverse geocoding helper using OpenStreetMap Nominatim.
 * Always fails gracefully (returns null label/address) so attendance JOIN
 * is never blocked if geocoding is unavailable or times out.
 */

export interface ReverseGeocodeResult {
  label: string | null;
  address: string | null;
}

interface NominatimAddress {
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  residential?: string;
  city_district?: string;
  village?: string;
  hamlet?: string;
  road?: string;
  city?: string;
  town?: string;
  municipality?: string;
  county?: string;
  state_district?: string;
  state?: string;
  country?: string;
}

interface NominatimResponse {
  display_name?: string;
  address?: NominatimAddress;
}

const REVERSE_GEOCODE_TIMEOUT_MS = 3500;

export function buildCompactLocationLabel(address?: NominatimAddress, displayName?: string): string | null {
  if (address) {
    const locality = (
      address.suburb ||
      address.neighbourhood ||
      address.quarter ||
      address.residential ||
      address.city_district ||
      address.village ||
      address.hamlet ||
      address.road ||
      ''
    ).trim();

    const city = (
      address.city ||
      address.town ||
      address.municipality ||
      address.state_district ||
      address.county ||
      address.state ||
      ''
    ).trim();

    const parts: string[] = [];
    if (locality) parts.push(locality);
    if (city && city.toLowerCase() !== locality.toLowerCase()) parts.push(city);

    if (parts.length > 0) {
      return parts.join(', ').slice(0, 250);
    }

    if (address.country?.trim()) {
      return address.country.trim().slice(0, 250);
    }
  }

  if (displayName && displayName.trim()) {
    const shortParts = displayName
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .slice(0, 2);
    if (shortParts.length > 0) {
      return shortParts.join(', ').slice(0, 250);
    }
  }

  return null;
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number
): Promise<ReverseGeocodeResult> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { label: null, address: null };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REVERSE_GEOCODE_TIMEOUT_MS);

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', latitude.toFixed(6));
    url.searchParams.set('lon', longitude.toFixed(6));
    url.searchParams.set('zoom', '16');
    url.searchParams.set('addressdetails', '1');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'en',
        'User-Agent': 'WorkTrack-CHVApps/1.0 (attendance-join-geocoder)',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return { label: null, address: null };
    }

    const data = (await response.json()) as NominatimResponse;
    const fullAddress =
      typeof data.display_name === 'string' && data.display_name.trim()
        ? data.display_name.trim()
        : null;
    const label = buildCompactLocationLabel(data.address, fullAddress ?? undefined);

    return {
      label,
      address: fullAddress,
    };
  } catch {
    return { label: null, address: null };
  } finally {
    clearTimeout(timeout);
  }
}
