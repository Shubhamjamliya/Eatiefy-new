// Live order tracking: a plain map, one solid road line from the rider to the destination and three
// image pins (restaurant, customer, rider). Markers are bundled PNGs, not custom views, so they stay
// light and always draw on Android. A dashed straight line stands in while there is no road route.
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { GOOGLE_MAPS_API_KEY } from "../../config";
import useLatest from "../../hooks/useLatest";
import { subscribeToOrder } from "../../lib/socket";
import { useTheme } from "../../theme/ThemeContext";
import { shadow } from "../../theme/tokens";
import { Text } from "../ui";
import {
  decodePolyline,
  distanceToPathMeters,
  fetchDrivingRoute,
  findClosestPointIndex,
  getHeadingFromRoutePath,
  normEncodedPolyline,
  resolveRiderHeading,
} from "./mapGeo";

const RIDER_PIN = require("../../../assets/images/pin-rider.png");
const RESTAURANT_PIN = require("../../../assets/images/pin-restaurant.png");
const CUSTOMER_PIN = require("../../../assets/images/pin-customer.png");
// The pin artwork ends a little above the bottom edge (its shadow sits there).
const PIN_ANCHOR = { x: 0.5, y: 0.96 };
const OFF_ROUTE_THRESHOLD_M = 120;
const LIVE_ROUTE_RECALC_MS = 15000;
const MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#f3f4f6" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8a8f98" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f3f4f6" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#d6e6f2" }] },
];

const toLatLng = (p) => ({ latitude: p.lat, longitude: p.lng });

export default function DeliveryTrackingMap({
  orderId,
  orderTrackingIds = [],
  restaurantCoords,
  customerCoords,
  order = null,
  onEtaUpdate = null,
}) {
  const { colors } = useTheme();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [riderLocation, setRiderLocation] = useState(null);
  const [smoothLocation, setSmoothLocation] = useState(null);
  const [currentEta, setCurrentEta] = useState(null);
  const [fullRoutePath, setFullRoutePath] = useState(null);
  const fullRoutePathRef = useLatest(fullRoutePath);
  const interpRef = useRef({ lastPos: null, nextPos: null, startTime: 0, durationMs: 1500 });
  const frameRef = useRef(null);
  const lastUpdateAtRef = useRef(0);
  const lastSmoothSetRef = useRef(0);
  const baselineRequestedRef = useRef(false);
  const lastEncodedPolylineRef = useRef("");
  const lastLiveRouteAtRef = useRef(0);
  const currentEtaRef = useLatest(currentEta);
  const onEtaUpdateRef = useLatest(onEtaUpdate);

  const trackingKey = useMemo(() => {
    const ids = [orderId, ...(Array.isArray(orderTrackingIds) ? orderTrackingIds : [])]
      .map((id) => String(id || "").trim())
      .filter(Boolean);
    return [...new Set(ids)].join("|");
  }, [orderId, orderTrackingIds]);

  const tripStatus = order?.status || order?.orderStatus || "pending";
  const isOrderPickedUp = ["picked_up", "out_for_delivery", "delivered"].includes(String(tripStatus).toLowerCase());

  // 1. Initial rider position from the order payload.
  const initialLoc = order?.deliveryState?.currentLocation;
  if (initialLoc && !riderLocation) {
    const lat = typeof initialLoc.lat === "number" ? initialLoc.lat : Array.isArray(initialLoc.coordinates) ? Number(initialLoc.coordinates[1]) : null;
    const lng = typeof initialLoc.lng === "number" ? initialLoc.lng : Array.isArray(initialLoc.coordinates) ? Number(initialLoc.coordinates[0]) : null;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const heading = resolveRiderHeading(initialLoc.bearing || initialLoc.heading, null, lat, lng, fullRoutePath);
      setRiderLocation({ lat, lng, heading });
    }
  }

  // Align the rider heading with the route once the route is known.
  useEffect(() => {
    if (!fullRoutePath || fullRoutePath.length < 2) return;
    setRiderLocation((prev) => {
      if (!prev || prev.heading) return prev;
      const pathHead = getHeadingFromRoutePath(fullRoutePath, prev);
      if (!Number.isFinite(pathHead) || pathHead === 0) return prev;
      if (interpRef.current?.nextPos) interpRef.current.nextPos.heading = pathHead;
      return { ...prev, heading: pathHead };
    });
  }, [fullRoutePath]);

  // Smooth glide between socket positions (the web's 30 fps requestAnimationFrame loop).
  const startGlide = () => {
    if (frameRef.current) return;
    const step = () => {
      const { lastPos, nextPos, startTime, durationMs } = interpRef.current;
      if (!lastPos || !nextPos) {
        frameRef.current = null;
        return;
      }
      const duration = Math.max(600, durationMs || 1500);
      const raw = Math.min((Date.now() - startTime) / duration, 1);
      const progress = raw * raw * (3 - 2 * raw);
      let lastHead = lastPos.heading || 0;
      let nextHead = nextPos.heading || 0;
      if (Math.abs(nextHead - lastHead) > 180) {
        if (nextHead > lastHead) lastHead += 360;
        else nextHead += 360;
      }
      const now = Date.now();
      if (now - lastSmoothSetRef.current >= 33 || raw >= 1) {
        lastSmoothSetRef.current = now;
        setSmoothLocation({
          lat: lastPos.lat + (nextPos.lat - lastPos.lat) * progress,
          lng: lastPos.lng + (nextPos.lng - lastPos.lng) * progress,
          heading: (lastHead + (nextHead - lastHead) * progress) % 360,
        });
      }
      frameRef.current = raw >= 1 ? null : requestAnimationFrame(step);
    };
    frameRef.current = requestAnimationFrame(step);
  };
  const startGlideRef = useLatest(startGlide);

  useEffect(
    () => () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    },
    [],
  );

  // 2. Live rider location over the shared socket (joins tracking rooms for every id).
  const riderLocationRef = useLatest(riderLocation);
  useEffect(() => {
    const ids = trackingKey.split("|").filter(Boolean);
    if (!ids.length) return undefined;
    const apply = (data) => {
      const dataOrderId = data?.orderId || data?.order_id || data?.trackingId || data?.order?.id || data?.order?._id;
      const matchedId = dataOrderId
        ? ids.find((id) => String(id) === String(dataOrderId))
        : ids.length === 1
          ? ids[0]
          : null;
      const lat = Number(data?.lat ?? data?.boy_lat ?? data?.location?.lat ?? data?.location?.coordinates?.[1]);
      const lng = Number(data?.lng ?? data?.boy_lng ?? data?.location?.lng ?? data?.location?.coordinates?.[0]);
      if (!data || !matchedId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const prevPos = interpRef.current?.nextPos || riderLocationRef.current;
      const rawHeading = data?.heading ?? data?.bearing ?? data?.location?.heading;
      const heading = resolveRiderHeading(rawHeading, prevPos, lat, lng, fullRoutePathRef.current);
      const nextPos = { lat, lng, heading };
      const now = Date.now();
      const delta = Math.max(300, Math.min(now - (lastUpdateAtRef.current || now), 4000));
      lastUpdateAtRef.current = now;
      interpRef.current = { lastPos: interpRef.current.nextPos || nextPos, nextPos, startTime: now, durationMs: delta };
      setRiderLocation(nextPos);
      startGlideRef.current();

      if (data?.polyline) {
        const encoded = normEncodedPolyline(data.polyline);
        if (encoded && encoded !== lastEncodedPolylineRef.current) {
          lastEncodedPolylineRef.current = encoded;
          const plain = decodePolyline(encoded);
          if (plain.length > 1) setFullRoutePath(plain);
        }
      }
      if (data?.eta) {
        setCurrentEta(data.eta);
        onEtaUpdateRef.current?.(data.eta);
      }
    };
    return subscribeToOrder(ids, { onLocation: apply });
  }, [trackingKey, fullRoutePathRef, onEtaUpdateRef, riderLocationRef, startGlideRef]);

  const displayRiderLocation = smoothLocation || riderLocation;

  const routeDestination = isOrderPickedUp ? customerCoords || null : restaurantCoords || null;

  // Reset the route when the order or the leg (pickup / delivery) changes.
  const legKey = `${orderId}|${isOrderPickedUp}`;
  const firstLegRef = useRef(true);
  useEffect(() => {
    if (firstLegRef.current) {
      firstLegRef.current = false;
      return;
    }
    baselineRequestedRef.current = false;
    lastEncodedPolylineRef.current = "";
    lastLiveRouteAtRef.current = 0;
    setFullRoutePath(null);
  }, [legKey]);

  // Baseline restaurant -> customer route until the rider sends a polyline.
  const rLat = restaurantCoords?.lat;
  const rLng = restaurantCoords?.lng;
  const cLat = customerCoords?.lat;
  const cLng = customerCoords?.lng;
  const hasRoute = Boolean(fullRoutePath?.length);
  useEffect(() => {
    if (hasRoute || baselineRequestedRef.current) return undefined;
    if (![rLat, rLng, cLat, cLng].every(Number.isFinite)) return undefined;
    baselineRequestedRef.current = true;
    let active = true;
    fetchDrivingRoute({ lat: rLat, lng: rLng }, { lat: cLat, lng: cLng }).then((result) => {
      if (!active || !result) return;
      if (result.path.length > 1) setFullRoutePath(result.path);
      if (result.durationText && !currentEtaRef.current) {
        setCurrentEta(result.durationText);
        onEtaUpdateRef.current?.(result.durationText);
      }
    });
    return () => {
      active = false;
    };
  }, [hasRoute, rLat, rLng, cLat, cLng, legKey, currentEtaRef, onEtaUpdateRef]);

  // Recalculate rider -> destination when the rider leaves the current route.
  const isRiderOffRoute =
    Boolean(fullRoutePath?.length && displayRiderLocation) &&
    distanceToPathMeters(fullRoutePath, displayRiderLocation) > OFF_ROUTE_THRESHOLD_M;
  const displayRiderRef = useLatest(displayRiderLocation);
  const destRef = useLatest(routeDestination);
  useEffect(() => {
    if (!isRiderOffRoute) return;
    const origin = displayRiderRef.current;
    const destination = destRef.current;
    if (!origin || !destination) return;
    const now = Date.now();
    if (now - lastLiveRouteAtRef.current < LIVE_ROUTE_RECALC_MS) return;
    lastLiveRouteAtRef.current = now;
    fetchDrivingRoute({ lat: origin.lat, lng: origin.lng }, destination).then((result) => {
      if (!result) return;
      if (result.path.length > 1) setFullRoutePath(result.path);
      if (result.durationText) {
        setCurrentEta(result.durationText);
        onEtaUpdateRef.current?.(result.durationText);
      }
    });
  }, [isRiderOffRoute, displayRiderLocation, displayRiderRef, destRef, onEtaUpdateRef]);

  // Camera: fit restaurant, customer and rider; at most every 15 s unless the leg changed.
  const lastCameraRef = useRef({ time: 0, status: null });
  useEffect(() => {
    if (!mapReady || !restaurantCoords || !customerCoords) return;
    const now = Date.now();
    const statusChanged = lastCameraRef.current.status !== isOrderPickedUp;
    if (!statusChanged && now - lastCameraRef.current.time < 15000) return;
    lastCameraRef.current = { time: now, status: isOrderPickedUp };
    const points = [restaurantCoords, customerCoords, riderLocation].filter(Boolean).map(toLatLng);
    mapRef.current?.fitToCoordinates(points, {
      edgePadding: { top: 100, bottom: 120, left: 60, right: 60 },
      animated: true,
    });
  }, [mapReady, riderLocation, restaurantCoords, customerCoords, isOrderPickedUp]);

  // Only what is still ahead is drawn: the line shortens as the rider moves.
  const remainingPath = useMemo(() => {
    if (!fullRoutePath || fullRoutePath.length < 2) return [];
    if (!displayRiderLocation) return fullRoutePath;
    const splitIdx = findClosestPointIndex(fullRoutePath, displayRiderLocation);
    const here = { lat: displayRiderLocation.lat, lng: displayRiderLocation.lng };
    return [here, ...fullRoutePath.slice(splitIdx + 1)];
  }, [fullRoutePath, displayRiderLocation]);

  const center = isOrderPickedUp ? customerCoords || { lat: 0, lng: 0 } : restaurantCoords || { lat: 0, lng: 0 };
  const [initialCamera] = useState(() => ({ center: toLatLng(center), zoom: 15, heading: 0, pitch: 0 }));

  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <View style={[styles.message, { backgroundColor: "#f9fafb", borderColor: "#e5e7eb" }]}>
        <Text style={{ fontSize: 14, color: "#4a5565", textAlign: "center" }}>Loading map configuration...</Text>
      </View>
    );
  }

  const route = remainingPath.length > 1 ? remainingPath.map(toLatLng) : null;
  const fallbackFrom = displayRiderLocation || restaurantCoords;
  const fallbackTo = displayRiderLocation ? routeDestination : customerCoords;
  const fallback = !route && fallbackFrom && fallbackTo ? [fallbackFrom, fallbackTo].map(toLatLng) : null;

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialCamera={initialCamera}
        onMapReady={() => setMapReady(true)}
        customMapStyle={MAP_STYLE}
        toolbarEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        showsIndoors={false}
        rotateEnabled={false}
        pitchEnabled={false}
        showsPointsOfInterests={false}
      >
        {route ? (
          <Polyline coordinates={route} strokeColor="#ffffff" strokeWidth={8} lineCap="round" lineJoin="round" zIndex={6} />
        ) : null}
        {route ? (
          <Polyline coordinates={route} strokeColor={colors.primary} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={8} />
        ) : null}
        {fallback ? (
          <Polyline coordinates={fallback} strokeColor={colors.primary} strokeWidth={3} lineDashPattern={[12, 8]} geodesic zIndex={7} />
        ) : null}
        {restaurantCoords ? (
          <Marker coordinate={toLatLng(restaurantCoords)} anchor={PIN_ANCHOR} image={RESTAURANT_PIN} zIndex={15} />
        ) : null}
        {customerCoords ? (
          <Marker coordinate={toLatLng(customerCoords)} anchor={PIN_ANCHOR} image={CUSTOMER_PIN} zIndex={15} />
        ) : null}
        {displayRiderLocation ? (
          <Marker
            coordinate={toLatLng(displayRiderLocation)}
            anchor={{ x: 0.5, y: 0.5 }}
            rotation={displayRiderLocation.heading || 0}
            flat
            image={RIDER_PIN}
            zIndex={20}
          />
        ) : null}
      </MapView>
      {riderLocation && currentEta ? (
        <View pointerEvents="none" style={styles.eta}>
          <Text style={styles.etaText}>Arriving in {String(currentEta)}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: "hidden",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#f3f4f6",
  },
  message: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  eta: {
    position: "absolute",
    top: 12,
    left: 12,
    backgroundColor: "#ffffff",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    ...shadow.xl,
  },
  etaText: { fontSize: 13, fontWeight: "800", color: "#111827" },
});
