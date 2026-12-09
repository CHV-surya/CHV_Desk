export interface CapturedLocation {
  latitude: number;
  longitude: number;
  locationAccuracy: number;
  locationCapturedAt: string;
}

export type LocationErrorCode =
  | 'PERMISSION_DENIED'
  | 'PERMISSION_BLOCKED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNSUPPORTED';

export type LocationCaptureResult =
  | { ok: true; location: CapturedLocation }
  | {
      ok: false;
      code: LocationErrorCode;
      message: string;
      guidance: string;
    };

export const REQUIRED_LOCATION_MESSAGE =
  'Location permission is required to mark your attendance. Please allow location access and try again.';

export interface GeolocationCaptureDeps {
  geolocation?: Pick<Geolocation, 'getCurrentPosition'> | null;
  permissions?: Pick<Permissions, 'query'> | null;
  isSecureContext?: boolean;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15000;

async function queryGeolocationPermissionState(
  permissions?: Pick<Permissions, 'query'> | null
): Promise<PermissionState | null> {
  if (!permissions || typeof permissions.query !== 'function') {
    return null;
  }
  try {
    const status = await permissions.query({ name: 'geolocation' as PermissionName });
    return status?.state ?? null;
  } catch {
    return null;
  }
}

/**
 * Captures the employee's current geographical location on demand (only when clicking JOIN).
 * Uses the browser's native Geolocation API without continuous tracking.
 */
export async function captureJoinLocation(
  deps?: GeolocationCaptureDeps
): Promise<LocationCaptureResult> {
  const hasWindow = typeof window !== 'undefined';
  const hasNavigator = typeof navigator !== 'undefined';

  const isSecure =
    deps?.isSecureContext !== undefined
      ? deps.isSecureContext
      : hasWindow
        ? window.isSecureContext
        : true;

  const geolocation =
    deps && 'geolocation' in deps
      ? deps.geolocation
      : hasNavigator
        ? navigator.geolocation
        : null;

  const permissions =
    deps && 'permissions' in deps
      ? deps.permissions
      : hasNavigator
        ? navigator.permissions
        : null;

  if (!isSecure) {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      message: REQUIRED_LOCATION_MESSAGE,
      guidance:
        'Location access requires a secure connection (HTTPS or localhost). Please open WorkTrack over HTTPS and try again.',
    };
  }

  if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      message: REQUIRED_LOCATION_MESSAGE,
      guidance:
        'Your browser does not support location services. Please use a modern browser with location support and try again.',
    };
  }

  const initialPermissionState = await queryGeolocationPermissionState(permissions);
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<LocationCaptureResult>((resolve) => {
    geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;

        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          !Number.isFinite(accuracy) ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180 ||
          accuracy < 0
        ) {
          resolve({
            ok: false,
            code: 'POSITION_UNAVAILABLE',
            message: REQUIRED_LOCATION_MESSAGE,
            guidance:
              'Received invalid location coordinates from your device. Please ensure location services are enabled and click Retry.',
          });
          return;
        }

        const capturedAt = position.timestamp
          ? new Date(position.timestamp).toISOString()
          : new Date().toISOString();

        resolve({
          ok: true,
          location: {
            latitude: Number(latitude.toFixed(6)),
            longitude: Number(longitude.toFixed(6)),
            locationAccuracy: Math.round(accuracy * 100) / 100,
            locationCapturedAt: capturedAt,
          },
        });
      },
      async (error) => {
        const postPermissionState =
          initialPermissionState === 'denied'
            ? 'denied'
            : await queryGeolocationPermissionState(permissions);

        // 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
        if (error.code === 1) {
          const isPermanentlyBlocked =
            initialPermissionState === 'denied' || postPermissionState === 'denied';
          resolve({
            ok: false,
            code: isPermanentlyBlocked ? 'PERMISSION_BLOCKED' : 'PERMISSION_DENIED',
            message: REQUIRED_LOCATION_MESSAGE,
            guidance: isPermanentlyBlocked
              ? 'Location access is blocked in your browser settings for this site. Click the site settings/lock icon in the address bar, set Location to Allow, and click Retry.'
              : 'Please click Retry and choose Allow when your browser asks for location permission.',
          });
          return;
        }

        if (error.code === 2) {
          resolve({
            ok: false,
            code: 'POSITION_UNAVAILABLE',
            message: REQUIRED_LOCATION_MESSAGE,
            guidance:
              'Location is currently unavailable. Please make sure device and browser location services are turned on, then click Retry.',
          });
          return;
        }

        if (error.code === 3) {
          resolve({
            ok: false,
            code: 'TIMEOUT',
            message: 'Location request timed out. Please allow location access and try again.',
            guidance:
              'Your device took too long to determine your location. Ensure location services are enabled and click Retry.',
          });
          return;
        }

        resolve({
          ok: false,
          code: 'POSITION_UNAVAILABLE',
          message: REQUIRED_LOCATION_MESSAGE,
          guidance: 'Unable to verify your location. Please check browser location settings and click Retry.',
        });
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      }
    );
  });
}

export const captureAttendanceLocation = captureJoinLocation;

export function formatCompactCoordinates(latitude: number, longitude: number): string {
  const latDir = latitude >= 0 ? 'N' : 'S';
  const lngDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(4)}°${latDir}, ${Math.abs(longitude).toFixed(4)}°${lngDir}`;
}

export function formatAccuracyMeters(accuracy?: number | null): string {
  if (accuracy === null || accuracy === undefined || !Number.isFinite(accuracy)) {
    return 'Not recorded';
  }
  if (accuracy >= 1000) {
    return `±${(accuracy / 1000).toFixed(2)} km (${Math.round(accuracy)} m)`;
  }
  return `±${Math.round(accuracy)} m`;
}

export function formatLocationCapturedAtIST(iso?: string | null): string {
  if (!iso) return 'Not recorded';
  const date = new Date(iso);
  if (isNaN(date.getTime())) return 'Not recorded';

  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }) + ' IST';
}

export function getDisplayLocationLabel(record: {
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}): string | null {
  if (record.locationLabel && record.locationLabel.trim()) {
    return record.locationLabel.trim();
  }
  if (
    typeof record.latitude === 'number' &&
    typeof record.longitude === 'number' &&
    Number.isFinite(record.latitude) &&
    Number.isFinite(record.longitude)
  ) {
    return formatCompactCoordinates(record.latitude, record.longitude);
  }
  return null;
}
