export interface BrowserCoords {
  latitude: number;
  longitude: number;
}

export function getBrowserCoords(timeoutMs = 7000): Promise<BrowserCoords> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(
      new Error('Browser geolocation is not available on this device.')
    );
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }),
      (err) => reject(new Error(err?.message || 'Location permission denied.')),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 }
    );
  });
}

export async function tryGetBrowserCoords(): Promise<BrowserCoords | null> {
  try {
    return await getBrowserCoords(5000);
  } catch {
    return null;
  }
}
