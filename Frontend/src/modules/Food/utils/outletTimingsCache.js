import { restaurantAPI } from "@food/api";

// Kept only briefly so a restaurant's timing change shows up without reloading the page.
const TTL_MS = 30000;
const cache = new Map(); // id -> { at, timings }
const remember = (id, timings) => cache.set(id, { at: Date.now(), timings });
const inFlight = new Map();

/** Session cache + in-flight dedupe for outlet timings (viewport-deferred fetch). */
export async function fetchOutletTimingsOnce(restaurantId) {
  const id = String(restaurantId || "").trim();
  if (!id) return null;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.timings;
  if (inFlight.has(id)) return inFlight.get(id);

  const promise = (async () => {
    try {
      const response = await restaurantAPI.getOutletTimingsByRestaurantId(id);
      const timings =
        response?.data?.data?.outletTimings ||
        response?.data?.outletTimings ||
        null;
      remember(id, timings);
      return timings;
    } catch {
      remember(id, null);
      return null;
    } finally {
      inFlight.delete(id);
    }
  })();

  inFlight.set(id, promise);
  return promise;
}

export function primeOutletTimingsCache(restaurantId, timings) {
  const id = String(restaurantId || "").trim();
  if (!id || timings == null) return;
  remember(id, timings);
}
