// Go-online prerequisites:
//   1. a live GPS fix (getCurrentPosition, high accuracy, 10 s timeout) — else "Please enable your GPS
//      for current location";
//   2. the shift-start address: Google Geocoding -> (native geocoder) -> Nominatim -> "lat, lng".
// Then DeliveryContext.goOnline({address, coords}) PATCHes availability.
import * as Location from "expo-location";
import { GOOGLE_MAPS_API_KEY } from "../config";

const GPS_TIMEOUT_MS = 10000;

function withTimeout(promise, ms, code) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error(code), { code })), ms)),
  ]);
}

/**
 * Step 1. Asks for foreground permission if needed and returns {lat, lng, heading, accuracy}.
 * Throws Error with code "PERMISSION_DENIED" | "SERVICES_DISABLED" | "TIMEOUT" | "UNAVAILABLE".
 */
export async function getCurrentFix() {
  let { status } = await Location.getForegroundPermissionsAsync();
  if (status !== "granted") ({ status } = await Location.requestForegroundPermissionsAsync());
  if (status !== "granted") throw Object.assign(new Error("PERMISSION_DENIED"), { code: "PERMISSION_DENIED" });
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
    throw Object.assign(new Error("SERVICES_DISABLED"), { code: "SERVICES_DISABLED" });
  }
  try {
    const pos = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      GPS_TIMEOUT_MS,
      "TIMEOUT",
    );
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      heading: pos.coords.heading || 0,
      accuracy: pos.coords.accuracy ?? null,
    };
  } catch (err) {
    if (err?.code === "TIMEOUT") throw err;
    throw Object.assign(new Error("UNAVAILABLE"), { code: "UNAVAILABLE", cause: err });
  }
}

/** Step 2. Human-readable address for the shift start (never throws). */
export async function resolveShiftAddress(lat, lng) {
  if (GOOGLE_MAPS_API_KEY) {
    try {
      const res = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}`,
      );
      const data = await res.json();
      if (data?.results?.[0]?.formatted_address) return data.results[0].formatted_address;
    } catch {
      // fall through
    }
  }
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    const text =
      place?.formattedAddress ||
      [place?.name, place?.street, place?.district, place?.city, place?.region, place?.postalCode]
        .filter(Boolean)
        .join(", ");
    if (text) return text;
  } catch {
    // fall through
  }
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { headers: { "User-Agent": "EatiefyDelivery/1.0 (com.eatiefy.delivery)" } },
    );
    const data = await res.json();
    if (data?.display_name) return data.display_name;
  } catch {
    // fall through
  }
  return `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
}
