import mongoose from 'mongoose';
import { logger } from '../../../../utils/logger.js';
import { FoodRestaurantDelayAlertSettings } from '../../admin/models/restaurantDelayAlertSettings.model.js';
import {
  sendNotificationToOwner,
  sendNotificationToOwners,
  notifyAdminsSafely,
} from "../../../../core/notifications/firebase.service.js";
import {
  sendUrgentOrderNotificationToOwner,
  sendUrgentOrderNotificationsToOwners,
  sendVoipNotificationToOwner,
  listOwnerUrgentPushTargets,
} from "../../../../core/notifications/voip.service.js";
import { getIO, rooms } from '../../../../config/socket.js';
import { hideMarkup, restaurantOrderTotal } from './markupVisibility.js';
import { addOrderJob } from '../../../../queues/producers/order.producer.js';

export function enqueueOrderEvent(action, payload = {}) {
  try {
    void addOrderJob({ action, ...payload }).catch((err) => {
      logger.warn(`BullMQ enqueue order event failed: ${action} - ${err?.message || err}`);
    });
  } catch (err) {
    logger.warn(`BullMQ enqueue order event failed (sync): ${action} - ${err?.message || err}`);
  }
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return (R * c) * 1.35; // Apply routing multiplier for road distance approximation
}

export function generateFourDigitDeliveryOtp() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

// The restaurant only needs the pickup OTP until the rider has collected the order.
export function isPickupOtpNeeded(order) {
  const status = String(order?.orderStatus || "");
  if (order?.deliveryVerification?.pickupOtp?.verified) return false;
  return !["picked_up", "reached_drop", "delivered", "dead"].includes(status) && !status.startsWith("cancel");
}

export function sanitizeOrderForExternal(orderDoc) {
  const o = orderDoc?.toObject ? orderDoc.toObject() : { ...(orderDoc || {}) };
  delete o.deliveryOtp;
  delete o.pickupOtp;
  const dv = o.deliveryVerification;
  if (dv) {
    const d = dv.dropOtp || {};
    const p = dv.pickupOtp || {};
    o.deliveryVerification = {
      ...dv,
      dropOtp: {
        required: Boolean(d.required),
        verified: Boolean(d.verified),
      },
      pickupOtp: {
        required: Boolean(p.required !== false),
        verified: Boolean(p.verified),
      }
    };
  }
  o.orderMongoId = (o._id || orderDoc?._id || "").toString();
  // Ensure orderId field for UI always contains the pretty ID
  o.orderId = o.order_id || o.orderMongoId; 
  return o;
}

export function emitDeliveryDropOtpToUser(order, plainOtp, options = {}) {
  try {
    const rawUserId = order?.userId?._id || order?.userId;
    if (!plainOtp || !rawUserId) return;
    const userIdStr = String(rawUserId);

    const orderIdentifier = String(order.order_id || order.orderId || order._id || '');
    const orderMongoId = (order._id || '').toString();

    const io = getIO();
    if (io) {
      const socketPayload = {
        orderMongoId,
        orderId: orderIdentifier,
        otp: plainOtp,
        message:
          "Share this OTP with your delivery partner to hand over the order.",
      };
      io.to(rooms.user(userIdStr)).emit("delivery_drop_otp", socketPayload);
      if (orderIdentifier) {
        io.to(rooms.tracking(orderIdentifier)).emit("delivery_drop_otp", socketPayload);
      }
      if (orderMongoId && orderMongoId !== orderIdentifier) {
        io.to(rooms.tracking(orderMongoId)).emit("delivery_drop_otp", socketPayload);
      }
    }

    const isResend = Boolean(options.isResend);
    const title = isResend ? `Delivery OTP: ${plainOtp}` : `Your Delivery OTP: ${plainOtp}`;
    const body = isResend
      ? `Here is your delivery verification code: ${plainOtp}. Share it with your delivery partner for Order #${orderIdentifier}.`
      : `Your delivery partner has reached your location! Share OTP ${plainOtp} to collect Order #${orderIdentifier}.`;

    void notifyOwnerSafely(
      { ownerType: 'USER', ownerId: userIdStr },
      {
        title,
        body,
        data: {
          type: 'delivery_drop_otp',
          orderId: orderIdentifier,
          orderMongoId,
          otp: String(plainOtp),
          link: `/food/user/orders/${orderIdentifier}/tracking`,
        },
      }
    );
  } catch (e) {
    logger.warn(`emitDeliveryDropOtpToUser failed: ${e?.message || e}`);
  }
}

export async function notifyOwnersSafely(targets, payload) {
  try {
    return await sendNotificationToOwners(targets, payload);
  } catch (error) {
    logger.warn(`FCM notification failed: ${error?.message || error}`);
  }
}

export async function notifyOwnerSafely(target, payload) {
  try {
    await sendNotificationToOwner({ ...target, payload });
  } catch (error) {
    logger.warn(`FCM notification failed: ${error?.message || error}`);
  }
}

export async function notifyOwnersUrgentlySafely(targets, payload) {
  try {
    await sendUrgentOrderNotificationsToOwners(targets, payload);
  } catch (error) {
    logger.warn(`Urgent notification failed: ${error?.message || error}`);
  }
}

export async function notifyOwnerUrgentlySafely(target, payload) {
  try {
    await sendUrgentOrderNotificationToOwner({ ...target, payload });
  } catch (error) {
    logger.warn(`Urgent notification failed: ${error?.message || error}`);
  }
}

export async function notifyOwnerVoipOnlySafely(target, payload) {
  try {
    await sendVoipNotificationToOwner({ ...target, payload });
  } catch (error) {
    logger.warn(`VoIP notification failed: ${error?.message || error}`);
  }
}

export function buildOrderIdentityFilter(orderIdOrMongoId) {
  const raw = String(orderIdOrMongoId || "").trim();
  if (!raw) return null;
  if (mongoose.isValidObjectId(raw))
    return { _id: new mongoose.Types.ObjectId(raw) };
  
  // Search BOTH underscore and camelCase variants for robust lookup
  return { 
    $or: [
        { order_id: raw },
        { orderId: raw }
    ]
  };
}

export function toGeoPoint(lat, lng) {
  if (lat == null || lng == null) return undefined;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return { type: "Point", coordinates: [b, a] };
}

export function pushStatusHistory(order, { byRole, byId, from, to, note = "" }) {
  order.statusHistory.push({
    at: new Date(),
    byRole,
    byId: byId || undefined,
    from,
    to,
    note,
  });
}

export function normalizeOrderForClient(orderDoc) {
  const order = orderDoc?.toObject ? orderDoc.toObject() : orderDoc || {};
  const mongoId = (order._id || orderDoc?._id || "").toString();
  const displayId = order.order_id || mongoId;
  return {
    ...order,
    orderMongoId: mongoId,
    orderId: displayId,
    status: order?.orderStatus || order?.status || "",
    deliveredAt:
      order?.deliveryState?.deliveredAt || order?.deliveredAt || null,
    deliveryPartnerId:
      order?.dispatch?.deliveryPartnerId || order?.deliveryPartnerId || null,
    rating: order?.ratings?.restaurant?.rating ?? order?.rating ?? null,
    restaurantNote: order?.restaurantNote || "",
    cancellationReason: (order?.orderStatus?.includes('cancel') || order?.status?.includes('cancel')) 
      ? (order.statusHistory?.findLast(h => h.to?.includes('cancel'))?.note || "")
      : null,
    deliveryState: {
      ...(order?.deliveryState || {}),
      currentLocation: order?.lastRiderLocation?.coordinates?.length >= 2 ? {
        lat: order.lastRiderLocation.coordinates[1],
        lng: order.lastRiderLocation.coordinates[0]
      } : (order?.deliveryState?.currentLocation || null)
    },
    restaurantShare: (() => {
      const p = order?.pricing || {};
      const subtotal = Number(p.baseSubtotal ?? (p.subtotal || p.itemsTotal || p.itemSubtotal || 0)) || 0;
      const packagingFee = Number(p.packagingFee || 0) || 0;
      const commission = Number(p.restaurantCommission || 0) || 0;
      const gstOnItem = Number(p.gstOnItem || 0) || 0;
      const gstOnCommission = Number(p.gstOnCommission || 0) || 0;
      const paymentGatewayFee = Number(p.paymentGatewayFee || 0) || 0;
      const tcs = Number(p.tcs || 0) || 0;
      return Math.max(0, subtotal + packagingFee - commission - gstOnItem - gstOnCommission - paymentGatewayFee - tcs);
    })()
  };
}

export async function applyAggregateRating(model, entityId, newRating) {
  if (!entityId) return;
  const doc = await model.findById(entityId).select("rating totalRatings");
  if (!doc) return;

  const totalRatings = Number(doc.totalRatings || 0);
  const currentAverage = Number(doc.rating || 0);
  const nextTotal = totalRatings + 1;
  const nextAverage = Number(
    ((currentAverage * totalRatings + Number(newRating)) / nextTotal).toFixed(1),
  );

  doc.totalRatings = nextTotal;
  doc.rating = nextAverage;
  await doc.save();
}

// Restaurant -> customer km: the distance riderEarning was priced on, else straight-line (older orders).
function resolveDropDistanceKm(order, rLat, rLng, cLat, cLng) {
  if (order?.deliveryDistanceKm != null && Number.isFinite(Number(order.deliveryDistanceKm))) {
    return Number(order.deliveryDistanceKm);
  }
  const nums = [rLat, rLng, cLat, cLng].map((v) => (v == null || v === '' ? NaN : Number(v)));
  if (!nums.every(Number.isFinite)) return null;
  const km = haversineKm(nums[0], nums[1], nums[2], nums[3]);
  return Number.isFinite(km) ? Math.round(km * 100) / 100 : null;
}

export function buildDeliverySocketPayload(orderDoc, restaurantDoc = null) {
  const order = orderDoc?.toObject ? orderDoc.toObject() : orderDoc || {};
  const restaurant = restaurantDoc || order?.restaurantId || null;
  const restaurantLocation = restaurant?.location || order?.restaurantLocation || {};
  const deliveryAddress = order?.deliveryAddress || order?.address || {};

  const customerAddressParts = [
    deliveryAddress.street,
    deliveryAddress.additionalDetails,
    deliveryAddress.landmark,
    deliveryAddress.area,
    deliveryAddress.city,
    deliveryAddress.state,
    deliveryAddress.zipCode || deliveryAddress.pincode,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const customerAddress =
    (customerAddressParts.length ? customerAddressParts.join(', ') : '') ||
    deliveryAddress.formattedAddress ||
    deliveryAddress.address ||
    order.customerAddress ||
    order.customer_address ||
    order.address?.formattedAddress ||
    order.address ||
    '';

  const orderMongoId =
    orderDoc?._id?.toString?.() || order?._id?.toString?.() || order?._id;
  const displayOrderId = order?.order_id || orderMongoId;

  // Resolve restaurant coordinates [lng, lat] or latitude/longitude
  const rLat =
    restaurantLocation?.latitude ??
    restaurantLocation?.lat ??
    order?.restaurantLat ??
    order?.restaurant_lat ??
    (Array.isArray(restaurantLocation?.coordinates) && restaurantLocation.coordinates.length >= 2
      ? Number(restaurantLocation.coordinates[1])
      : undefined);

  const rLng =
    restaurantLocation?.longitude ??
    restaurantLocation?.lng ??
    order?.restaurantLng ??
    order?.restaurant_lng ??
    (Array.isArray(restaurantLocation?.coordinates) && restaurantLocation.coordinates.length >= 2
      ? Number(restaurantLocation.coordinates[0])
      : undefined);

  const restaurantAddress =
    restaurantLocation?.address ||
    restaurantLocation?.formattedAddress ||
    restaurant?.addressLine1 ||
    restaurant?.address ||
    order?.restaurantAddress ||
    order?.restaurant_address ||
    [restaurantLocation?.area || restaurant?.area, restaurantLocation?.city || restaurant?.city].filter(Boolean).join(', ') ||
    '';

  // Resolve customer coordinates [lng, lat] or latitude/longitude
  const cLat =
    (Array.isArray(deliveryAddress?.location?.coordinates) && deliveryAddress.location.coordinates.length >= 2
      ? Number(deliveryAddress.location.coordinates[1])
      : undefined) ??
    order?.customerLocation?.lat ??
    order?.customerLocation?.latitude ??
    order?.deliveryLocation?.lat ??
    order?.deliveryLocation?.latitude ??
    order?.customerLat ??
    order?.customer_lat;

  const cLng =
    (Array.isArray(deliveryAddress?.location?.coordinates) && deliveryAddress.location.coordinates.length >= 2
      ? Number(deliveryAddress.location.coordinates[0])
      : undefined) ??
    order?.customerLocation?.lng ??
    order?.customerLocation?.longitude ??
    order?.deliveryLocation?.lng ??
    order?.deliveryLocation?.longitude ??
    order?.customerLng ??
    order?.customer_lng;

  return hideMarkup({
    _id: orderMongoId,
    orderMongoId,
    orderId: displayOrderId,
    status: orderDoc?.orderStatus || order?.orderStatus,
    items: order?.items || [],
    pricing: order?.pricing,
    total: order?.pricing?.total ?? order?.total ?? order?.orderAmount,
    orderAmount: order?.orderAmount ?? order?.pricing?.total ?? order?.total,
    payment: order?.payment,
    paymentMethod: order?.payment?.method || order?.paymentMethod,
    restaurantId:
      order?.restaurantId?._id?.toString?.() ||
      order?.restaurantId?.toString?.() ||
      order?.restaurantId,
    restaurantName:
      restaurant?.restaurantName ||
      restaurant?.name ||
      order?.restaurantName ||
      order?.restaurant_name ||
      'Restaurant',
    restaurantAddress,
    restaurantPhone: restaurant?.phone || order?.restaurantPhone || '',
    restaurantLat: rLat,
    restaurantLng: rLng,
    restaurant_lat: rLat,
    restaurant_lng: rLng,
    restaurantLocation: {
      latitude: rLat,
      longitude: rLng,
      lat: rLat,
      lng: rLng,
      coordinates: rLng != null && rLat != null ? [rLng, rLat] : restaurantLocation?.coordinates,
      address: restaurantAddress,
      formattedAddress: restaurantLocation?.formattedAddress || restaurantAddress,
      area: restaurantLocation?.area || restaurant?.area || '',
      city: restaurantLocation?.city || restaurant?.city || '',
      state: restaurantLocation?.state || restaurant?.state || '',
    },
    deliveryAddress: {
      ...deliveryAddress,
      formattedAddress: deliveryAddress.formattedAddress || customerAddress,
      address: deliveryAddress.address || customerAddress,
    },
    customerAddress,
    customerLocation:
      cLat != null && cLng != null
        ? {
            lat: Number(cLat),
            lng: Number(cLng),
            latitude: Number(cLat),
            longitude: Number(cLng),
            coordinates: [Number(cLng), Number(cLat)],
          }
        : null,
    customerLat: cLat,
    customerLng: cLng,
    customer_lat: cLat,
    customer_lng: cLng,
    customerName:
      order?.customerName ||
      order?.deliveryAddress?.fullName ||
      order?.deliveryAddress?.name ||
      order?.userId?.name ||
      '',
    customerPhone:
      order?.customerPhone ||
      order?.deliveryAddress?.phone ||
      order?.userId?.phone ||
      '',
    userName:
      order?.customerName ||
      order?.deliveryAddress?.fullName ||
      order?.deliveryAddress?.name ||
      order?.userId?.name ||
      '',
    userPhone:
      order?.customerPhone ||
      order?.deliveryAddress?.phone ||
      order?.userId?.phone ||
      '',
    note: order?.note || '',
    riderEarning: order?.riderEarning || 0,
    deliveryDistanceKm: resolveDropDistanceKm(order, rLat, rLng, cLat, cLng),
    dropDistanceKm: resolveDropDistanceKm(order, rLat, rLng, cLat, cLng),
    deliveryBonusAmount: order?.deliveryBonusAmount || 0,
    earnings: order?.riderEarning || order?.pricing?.deliveryFee || 0,
    deliveryFee: order?.pricing?.deliveryFee || 0,
    deliveryFleet: order?.deliveryFleet,
    dispatch: order?.dispatch,
    createdAt: order?.createdAt,
    updatedAt: order?.updatedAt,
  }, 'DELIVERY_PARTNER');
}

export function canExposeOrderToRestaurant(orderLike) {
  const method = String(orderLike?.payment?.method || "").toLowerCase();
  const status = String(orderLike?.payment?.status || "").toLowerCase();
  if (["cash", "wallet"].includes(method)) return true;
  return ["paid", "authorized", "captured", "settled"].includes(status);
}

// How long a restaurant has to accept a new order: set by the admin (Restaurant Delay
// Alerts page). Apps get it as acceptWindowSeconds, the Android card as expiresAt.
export const DEFAULT_ACCEPT_WINDOW_MS = 10 * 60 * 1000;
export async function getRestaurantAcceptWindowMs() {
  try {
    const settings = await FoodRestaurantDelayAlertSettings.findOne({ key: 'global' }).select('acceptTimeMinutes').lean();
    const minutes = Number(settings?.acceptTimeMinutes);
    return minutes >= 1 && minutes <= 60 ? minutes * 60 * 1000 : DEFAULT_ACCEPT_WINDOW_MS;
  } catch (err) {
    logger.warn(`[AcceptTimeout] Using the default accept time: ${err?.message || err}`);
    return DEFAULT_ACCEPT_WINDOW_MS;
  }
}
export const AUTO_REJECT_REASON = 'No response from restaurant (Auto-rejected)';

// Real order data for the restaurant's Android new-order card (FCM data values must be strings;
// the whole data payload must stay under 4 KB, so the item list is capped).
export function buildRestaurantOrderCardData(orderDoc, offeredAt = Date.now(), windowMs = DEFAULT_ACCEPT_WINDOW_MS) {
  const items = Array.isArray(orderDoc?.items) ? orderDoc.items : [];
  const itemQty = items.reduce((sum, it) => sum + (Number(it?.quantity) > 0 ? Number(it.quantity) : 1), 0);
  let itemsSummary = items
    .map((it) => {
      const name = [it?.name, it?.variantName].map((v) => String(v || "").trim()).filter(Boolean).join(" ");
      return name ? `${Number(it?.quantity) > 0 ? Number(it.quantity) : 1} x ${name}` : "";
    })
    .filter(Boolean)
    .join(", ");
  if (itemsSummary.length > 300) itemsSummary = `${itemsSummary.slice(0, 297)}...`;
  const total = orderDoc?.pricing
    ? restaurantOrderTotal(orderDoc.pricing)
    : Number(orderDoc?.payment?.amountDue ?? 0);
  const customerName = String(
    orderDoc?.customerName ||
      orderDoc?.deliveryAddress?.fullName ||
      orderDoc?.deliveryAddress?.name ||
      orderDoc?.userId?.name ||
      "",
  ).trim();
  return {
    displayOrderId: String(orderDoc?.order_id || orderDoc?._id || ""),
    orderTotal: String(Number.isFinite(total) ? total : 0),
    itemCount: String(itemQty),
    itemsSummary,
    customerName: customerName.slice(0, 60),
    paymentMethod: String(orderDoc?.payment?.method || ""),
    scheduledAt: orderDoc?.scheduledAt ? String(new Date(orderDoc.scheduledAt).getTime()) : "",
    offeredAt: String(offeredAt),
    expiresAt: String(offeredAt + windowMs),
  };
}

// The new-order push. Repeats carry the original offeredAt, so the card's countdown never restarts.
export function buildRestaurantNewOrderPush(orderDoc, offeredAt = Date.now(), ttlSeconds = null, windowMs = DEFAULT_ACCEPT_WINDOW_MS) {
  return {
    title: "New order received",
    body: `Order #${orderDoc.order_id || orderDoc._id} is waiting for review.`,
    sound: "default",
    // Android: data-only, so the restaurant app's own service shows the new-order card
    // (modules/order-alert) instead of the system drawing a plain notification. iOS / web unchanged.
    androidDataOnly: true,
    androidTtl: `${ttlSeconds || Math.round(windowMs / 1000)}s`,
    data: {
      type: "new_order",
      orderId: orderDoc._id.toString(),
      orderMongoId: orderDoc._id?.toString?.() || "",
      link: `/restaurant/orders/${orderDoc._id?.toString?.() || ""}`,
      ...buildRestaurantOrderCardData(orderDoc, offeredAt, windowMs),
    },
  };
}

// The live "new order" event. Sent again for a waiting order, restaurant apps show its popup again.
export function emitRestaurantNewOrder(orderDoc, windowMs = DEFAULT_ACCEPT_WINDOW_MS) {
  const io = getIO();
  if (!io) return;
  const payload = {
    ...(orderDoc.toObject ? orderDoc.toObject() : orderDoc),
    ...normalizeOrderForClient(orderDoc),
    orderMongoId: orderDoc._id?.toString?.() || undefined,
    orderId: orderDoc.order_id || orderDoc._id?.toString?.(),
    acceptWindowSeconds: Math.round(windowMs / 1000),
  };
  logger.info(
    `[RestaurantOrders] Emitting new_order to ${rooms.restaurant(orderDoc.restaurantId)} for order ${orderDoc._id?.toString?.() || ''}`,
  );
  io.to(rooms.restaurant(orderDoc.restaurantId)).emit("new_order", hideMarkup(payload, 'RESTAURANT'));
}

export async function notifyRestaurantNewOrder(orderDoc) {
  try {
    if (!orderDoc || !canExposeOrderToRestaurant(orderDoc)) return;

    const io = getIO();
    const windowMs = await getRestaurantAcceptWindowMs();
    emitRestaurantNewOrder(orderDoc, windowMs);

    // Admin panel: live alert for open tabs, web push for closed or minimised ones.
    const adminOrderId = String(orderDoc.order_id || orderDoc._id);
    const total = Number(orderDoc.pricing?.total) || 0;
    io?.to("admin").emit("admin_new_order", { orderId: adminOrderId, orderMongoId: String(orderDoc._id), total });
    void notifyAdminsSafely({
      title: "New order received",
      body: `Order ${adminOrderId} • ₹${total}`,
      dataOnly: true, // the service worker shows it, so it appears exactly once
      data: {
        type: "admin_new_order",
        orderId: adminOrderId,
        notificationId: `admin-order-${adminOrderId}`,
        link: "/admin/food/orders/all",
      },
    });

    const pushTargets = await listOwnerUrgentPushTargets({ ownerType: "RESTAURANT", ownerId: orderDoc.restaurantId });
    if (String(process.env.PUSH_DEBUG || "").toLowerCase() === "true") {
      logger.info(
        `[PushDebug][RestaurantOrder] order=${orderDoc._id?.toString?.() || ""} restaurant=${orderDoc.restaurantId?.toString?.() || ""} voip=${pushTargets.iosVoipTokens?.length || 0} fcm=${pushTargets.fcmTokens?.length || 0} voipPreview=${pushTargets.iosVoipTokens?.[0] ? `${String(pushTargets.iosVoipTokens[0]).slice(0, 8)}...` : "none"} fcmPreview=${pushTargets.fcmTokens?.[0] ? `${String(pushTargets.fcmTokens[0]).slice(0, 8)}...` : "none"}`
      );
    }

    // Start the accept window and the repeating alarm (restaurantAcceptTimeout.service).
    const offeredAt = new Date();
    try {
      const { FoodOrder } = await import('../models/order.model.js');
      const started = await FoodOrder.findOneAndUpdate(
        { _id: orderDoc._id, restaurantNotifiedAt: null },
        { $set: { restaurantNotifiedAt: offeredAt, 'restaurantAlarm.active': true, 'restaurantAlarm.lastRingAt': offeredAt, 'restaurantAlarm.ringCount': 1 } },
        { new: false },
      ).select('_id').lean();
      if (started) orderDoc.restaurantNotifiedAt = offeredAt;
    } catch {
      // Alarm bookkeeping must never block the first push.
    }

    await notifyOwnerUrgentlySafely(
      { ownerType: "RESTAURANT", ownerId: orderDoc.restaurantId },
      buildRestaurantNewOrderPush(orderDoc, offeredAt.getTime(), null, windowMs),
    );
    const { scheduleRestaurantResponseDelayAlert } = await import('../../admin/services/restaurantDelayAlert.service.js');
    await scheduleRestaurantResponseDelayAlert(orderDoc);
  } catch {
    // Do not block order/payment flow if notification fails.
  }
}

export const STATUS_PRIORITY = {
  created: 10,
  confirmed: 20,
  preparing: 30,
  ready_for_pickup: 40,
  reached_pickup: 50,
  picked_up: 60,
  reached_drop: 70,
  delivered: 80,
  cancelled_by_user: 100,
  cancelled_by_restaurant: 100,
  cancelled_by_admin: 100,
  dead: 100,
};

/**
 * Returns true if the next status is a valid forward progression from the current status.
 * Prevents "reversing" order status (e.g. from Preparing back to Created).
 */
export function isStatusAdvance(current, next) {
  // If current status is missing, it's effectively 'created' or start of flow
  if (!current) return true;
  
  const currentPrio = STATUS_PRIORITY[current] || 0;
  const nextPrio = STATUS_PRIORITY[next] || 0;

  // Terminal states (100) cannot transition to anything else
  if (currentPrio >= 100) return false;
  
  // Delivered (80) cannot transition to anything (except maybe cancellation if allowed, but here we say no)
  if (currentPrio === 80) return false;

  // Special case: Cancellation is almost always an advance unless already delivered
  if (nextPrio === 100 && currentPrio < 80) return true;

  return nextPrio > currentPrio;
}
