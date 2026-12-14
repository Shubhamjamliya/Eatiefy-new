// New-order card shown OVER other apps / the lock screen while the app is not on screen
// (native module modules/offer-alert, Android only).
//
// Who shows it:
//   - the native FCM service, for the backend's data-only new_order push (works when the app is killed);
//   - DeliveryContext, for an offer that arrives over the socket / RTDB while the app is backgrounded.
// Both copies of one offer share orderMongoId + offeredAt, so the card appears once.
// What comes back: the card records accept / rejected / expired; DeliveryContext reads them with
// consumeOfferCardActions() (start + every return to the foreground) and the onOfferAction event.
// Reject / timeout already called PATCH /orders/:id/pass natively; accept is done here in JS.
// Everything is a no-op on iOS and in builds without the module (Expo Go).
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { API_BASE_URL } from "../config";
import { getCustomerDisplayInfo, getOrderPaymentInfo, getRestaurantDisplayInfo } from "./delivery/orderLocation";
import { getHaversineDistance } from "./delivery/geo";

const Native = Platform.OS === "android" ? requireOptionalNativeModule("OfferAlert") : null;

export const offerCardAvailable = Boolean(Native);

const DEFAULT_WINDOW_MS = 60000;
const CLOCK_SKEW_TOLERANCE_MS = 15000;
const MAX_STALE_MS = 5 * 60000;

const session = { token: null, enabled: false };

function pushSession() {
  if (!Native) return;
  try {
    Native.setSession(API_BASE_URL, session.token || null, Boolean(session.enabled && session.token));
  } catch {
    // never break auth / duty flows over the card
  }
}

/** client.js: the rider's current access token (null on logout). */
export function setOfferCardToken(token) {
  session.token = token || null;
  pushSession();
}

/** DeliveryContext: cards only while logged in and online. */
export function setOfferCardEnabled(enabled) {
  session.enabled = Boolean(enabled);
  pushSession();
}

export function clearOfferCardSession() {
  session.token = null;
  session.enabled = false;
  if (!Native) return;
  try {
    Native.clearSession();
  } catch {
    // ignore
  }
}

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Remaining accept window for an offer: the server's expiresAt - offeredAt window, minus the time since
 * offeredAt. A clearly wrong phone clock falls back to the full window (same rule as the native card).
 */
export function offerRemainingMs(order, now = Date.now()) {
  const offeredAt = num(order?.offeredAt) || 0;
  const expiresAt = num(order?.expiresAt) || 0;
  const windowMs = expiresAt > offeredAt && offeredAt > 0 ? expiresAt - offeredAt : DEFAULT_WINDOW_MS;
  if (!offeredAt) return windowMs;
  const elapsed = now - offeredAt;
  if (elapsed < -CLOCK_SKEW_TOLERANCE_MS || elapsed > windowMs + MAX_STALE_MS) return windowMs;
  return Math.min(windowMs, windowMs - Math.max(0, elapsed));
}

/** The card fields, computed the same way NewOrderModal shows them. */
export function toOfferCardData(order) {
  if (!order) return null;
  const mongoId = String(order.orderMongoId || order._id || "");
  if (!mongoId) return null;
  const restaurant = getRestaurantDisplayInfo(order) || {};
  const customer = getCustomerDisplayInfo(order) || {};
  const payment = getOrderPaymentInfo(order);
  // The native card shows "Prepaid" for !isCod. Without a known payment method, show no card (the
  // caller falls back to a plain notification); it appears once the offer has been filled in.
  if (payment.isUnknown) return null;
  const earning = Number(order.earnings || order.riderEarning || (order.orderAmount ? order.orderAmount * 0.1 : 0)) || 0;
  let dropKm = num(order.dropDistanceKm ?? order.deliveryDistanceKm);
  if (dropKm === null && restaurant.coords && customer.coords) {
    dropKm = getHaversineDistance(restaurant.coords.lat, restaurant.coords.lng, customer.coords.lat, customer.coords.lng) / 1000;
  }
  const offeredAt = num(order.offeredAt) || 0;
  return {
    orderMongoId: mongoId,
    displayOrderId: String(order.orderId || mongoId),
    earning,
    dropKm,
    pickupName: String(restaurant.name || order.restaurantName || ""),
    pickupAddress: String(restaurant.address || order.restaurantAddress || ""),
    dropAddress: String(customer.address || order.customerAddress || ""),
    isCod: Boolean(payment.isCod),
    orderTotal: Number(payment.totalAmount) || 0,
    offeredAt,
    expiresAt: num(order.expiresAt) || (offeredAt ? offeredAt + DEFAULT_WINDOW_MS : 0),
  };
}

/** Show the card for an offer received while backgrounded. true = the card took it. */
export function showOfferCard(order) {
  if (!Native) return false;
  const data = toOfferCardData(order);
  if (!data) return false;
  try {
    return Boolean(Native.showOffer(data));
  } catch {
    return false;
  }
}

export function dismissOfferCard(orderMongoId) {
  if (!Native || !orderMongoId) return;
  try {
    Native.dismissOffer(String(orderMongoId));
  } catch {
    // ignore
  }
}

export function dismissAllOfferCards() {
  if (!Native) return;
  try {
    Native.dismissAll();
  } catch {
    // ignore
  }
}

/** [{type: "accept" | "rejected" | "expired", at, offer: {orderMongoId, orderId, ...}}] */
export function consumeOfferCardActions() {
  if (!Native) return [];
  try {
    const list = Native.consumePendingActions();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** listener({type, at, offer}). Returns an unsubscribe. */
export function addOfferCardActionListener(listener) {
  if (!Native?.addListener) return () => {};
  const sub = Native.addListener("onOfferAction", listener);
  return () => sub?.remove?.();
}

/** {overlay, fullScreenIntent, notifications, batteryUnrestricted, manufacturer} or null off Android. */
export function getOfferCardPermissions() {
  if (!Native) return null;
  try {
    return Native.getPermissionStatus();
  } catch {
    return null;
  }
}

export const openOverlaySettings = () => Native?.openOverlaySettings?.();
export const openFullScreenIntentSettings = () => Native?.openFullScreenIntentSettings?.();
export const openBatterySettings = () => Native?.openBatterySettings?.();
export const openAppSettings = () => Native?.openAppSettings?.();
