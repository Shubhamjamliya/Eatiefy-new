// Test drive: moves the rider along the way to the restaurant, then to the customer, without moving
// the phone. Offered only while the admin's "Delivery simulation" toggle is on. The made-up fixes go
// through the same path as real GPS (lib/locationTask), so tracking, the server and auto-arrival all
// behave as on a real trip. Real GPS is ignored until the simulation is stopped.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { getSimulationEnabled } from "../../api/content";
import { useDelivery } from "../../context/DeliveryContext";
import { calculateHeading } from "../../lib/delivery/geo";
import { getProximityTarget } from "../../lib/delivery/orders";
import { injectSimulatedFix, setSimulating } from "../../lib/locationTask";
import { toast } from "../ui/Toast";
import { distanceM, fetchDrivingRoute } from "./mapUtils";

const TICK_MS = 1000;
const STEP_M = 30; // per tick, about 100 km/h so that a test trip is short

// The next position STEP_M further along the path; consumes the points that were passed.
function advance(from, path) {
  let point = from;
  let left = STEP_M;
  while (path.length) {
    const gap = distanceM(point, path[0]);
    if (gap > left) {
      const t = left / gap;
      return { lat: point.lat + (path[0].lat - point.lat) * t, lng: point.lng + (path[0].lng - point.lng) * t };
    }
    left -= gap;
    point = path.shift();
  }
  return point;
}

export default function useSimulation() {
  const { isOnline, activeOrder, tripStatus, riderLocation } = useDelivery();
  const [allowed, setAllowed] = useState(false);
  const [running, setRunning] = useState(false);
  const riderRef = useRef(riderLocation);

  useEffect(() => {
    riderRef.current = riderLocation;
  }, [riderLocation]);

  const orderId = activeOrder?._id || null;

  // Re-read the admin toggle on open, on return to the app and when the order changes.
  useEffect(() => {
    let alive = true;
    const load = () =>
      getSimulationEnabled()
        .then((on) => alive && setAllowed(on))
        .catch(() => {});
    load();
    const sub = AppState.addEventListener("change", (state) => state === "active" && load());
    return () => {
      alive = false;
      sub.remove();
    };
  }, [orderId]);

  const target = useMemo(() => getProximityTarget(activeOrder, tripStatus), [activeOrder, tripStatus]);
  const active = running && allowed && isOnline && Boolean(activeOrder);
  const targetLat = target?.lat;
  const targetLng = target?.lng;

  // Ignore real GPS for as long as the simulation is on, including between the two legs.
  useEffect(() => {
    if (!active) return undefined;
    setSimulating(true);
    return () => setSimulating(false);
  }, [active]);

  useEffect(() => {
    if (!active || targetLat == null || targetLng == null) return undefined;
    let timer = null;
    let cancelled = false;
    const destination = { lat: targetLat, lng: targetLng };
    let position = riderRef.current
      ? { lat: Number(riderRef.current.lat), lng: Number(riderRef.current.lng) }
      : { lat: targetLat + 0.005, lng: targetLng + 0.005 };

    fetchDrivingRoute(position, destination).then((route) => {
      if (cancelled) return;
      // Without a road route (Directions unavailable) drive in a straight line.
      const path = [...(route?.path || []), destination];
      let heading = 0;
      timer = setInterval(() => {
        const next = advance(position, path);
        const moved = distanceM(position, next) > 0.5;
        if (moved) heading = calculateHeading(position.lat, position.lng, next.lat, next.lng);
        position = next;
        injectSimulatedFix({
          coords: { latitude: next.lat, longitude: next.lng, heading, speed: moved ? STEP_M : 0, accuracy: 5 },
          timestamp: Date.now(),
        }).catch(() => {});
      }, TICK_MS);
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, targetLat, targetLng]);

  const toggle = useCallback(() => {
    if (active) {
      setRunning(false);
      toast.info("Simulation stopped");
      return;
    }
    if (!activeOrder) {
      toast.error("Simulation needs an active order");
      return;
    }
    setRunning(true);
    toast.warning("Simulation started. Keep the app open.");
  }, [active, activeOrder]);

  // A finished or lost trip ends the run, so the next order does not start driving by itself.
  if (running && (!orderId || !isOnline)) setRunning(false);

  return { allowed: allowed && isOnline, active, toggle };
}
