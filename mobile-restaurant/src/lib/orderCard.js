// New-order card shown OVER other apps / the lock screen while the app is not on screen
// (native module modules/order-alert, Android only).
//
// Who shows it:
//   - the native FCM service, for the backend's data-only new_order push (works when the app is killed);
//   - RestaurantNotificationsContext, for an order that arrives over the socket while backgrounded.
// Both copies of one order share orderMongoId, so the card appears once.
// What comes back: the card records accept / view / dismissed / expired; the provider reads them with
// consumeOrderCardActions() (start + every return to the foreground) and the onOrderAction event.
// Expired = the app's 10 min auto-reject, already done natively (only if the order was still waiting);
// accept is done here in JS with the same acceptOrder() as the popup.
// Everything is a no-op on iOS and in builds without the module (Expo Go).
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { API_BASE_URL } from "../config";

const Native = Platform.OS === "android" ? requireOptionalNativeModule("OrderAlert") : null;

export const orderCardAvailable = Boolean(Native);

const session = { token: null };

/** client.js: the restaurant's current access token (null on logout). Cards only while logged in. */
export function setOrderCardToken(token) {
  session.token = token || null;
  if (!Native) return;
  try {
    Native.setSession(API_BASE_URL, session.token, Boolean(session.token));
  } catch {
    // never break auth flows over the card
  }
}

export function clearOrderCardSession() {
  session.token = null;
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

// NewOrderPopup getPopupOrderTotal
function orderTotal(o) {
  for (const v of [o?.total, o?.pricing?.total, o?.payment?.amountDue]) {
    const n = num(v);
    if (n !== null && n > 0) return n;
  }
  const items = Array.isArray(o?.items) ? o.items : [];
  return items.reduce((acc, it) => acc + (num(it?.price) || 0) * (num(it?.quantity) || 0), 0);
}

/**
 * The card fields from a socket / REST order (same values the backend puts in the push).
 * expiresAt: the popup's deadline when this order is on the popup, else offeredAt + the accept time.
 */
export function toOrderCardData(order, { offeredAt = Date.now(), expiresAt = null } = {}) {
  if (!order) return null;
  const mongoId = String(order.orderMongoId || order._id || "");
  if (!mongoId) return null;
  const items = Array.isArray(order.items) ? order.items : [];
  const qty = (it) => (num(it?.quantity) > 0 ? num(it.quantity) : 1);
  const itemsSummary = items
    .map((it) => {
      const name = [it?.name, it?.variantName].map((v) => String(v || "").trim()).filter(Boolean).join(" ");
      return name ? `${qty(it)} x ${name}` : "";
    })
    .filter(Boolean)
    .join(", ")
    .slice(0, 300);
  const customerName = String(
    order.customerName || order.deliveryAddress?.fullName || order.deliveryAddress?.name || order.userId?.name || order.userName || "",
  ).trim();
  return {
    orderMongoId: mongoId,
    displayOrderId: String(order.order_id || order.orderId || mongoId),
    total: orderTotal(order),
    itemCount: items.reduce((s, it) => s + qty(it), 0),
    itemsSummary,
    customerName: customerName.slice(0, 60),
    paymentMethod: String(order.paymentMethod || order.payment?.method || ""),
    scheduledAt: order.scheduledAt ? String(new Date(order.scheduledAt).getTime()) : "",
    offeredAt,
    expiresAt: expiresAt || offeredAt + (Number(order.acceptWindowSeconds) || 600) * 1000,
  };
}

/** Show the card for an order received while backgrounded. true = the card took it. */
export function showOrderCard(order, options) {
  if (!Native) return false;
  const data = toOrderCardData(order, options);
  if (!data) return false;
  try {
    return Boolean(Native.showOrder(data));
  } catch {
    return false;
  }
}

export function dismissOrderCard(orderMongoId) {
  if (!Native || !orderMongoId) return;
  try {
    Native.dismissOrder(String(orderMongoId));
  } catch {
    // ignore
  }
}

export function dismissAllOrderCards() {
  if (!Native) return;
  try {
    Native.dismissAll();
  } catch {
    // ignore
  }
}

/** [{type: "accept" | "view" | "dismissed" | "expired", at, offer: {orderMongoId, orderId, ...}}] */
export function consumeOrderCardActions() {
  if (!Native) return [];
  try {
    const list = Native.consumePendingActions();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** listener({type, at, offer}). Returns an unsubscribe. */
export function addOrderCardActionListener(listener) {
  if (!Native?.addListener) return () => {};
  const sub = Native.addListener("onOrderAction", listener);
  return () => sub?.remove?.();
}

/** {overlay, fullScreenIntent, notifications, batteryUnrestricted, manufacturer} or null off Android. */
export function getOrderCardPermissions() {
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
