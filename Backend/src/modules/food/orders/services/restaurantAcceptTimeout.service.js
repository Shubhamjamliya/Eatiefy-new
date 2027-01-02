import { FoodOrder } from '../models/order.model.js';
import {
    AUTO_REJECT_REASON,
    getRestaurantAcceptWindowMs,
    buildRestaurantNewOrderPush,
    canExposeOrderToRestaurant,
    notifyOwnersUrgentlySafely,
} from './order.helpers.js';
import { updateOrderStatusRestaurant } from './order.service.js';
import { logger } from '../../../../utils/logger.js';

/**
 * Server-side accept window for new restaurant orders, and the repeating new-order alarm.
 *
 * The restaurant app auto-rejects when its countdown ends, but only while the app is
 * open. A closed app or dead phone left the order "created" forever. This sweep enforces the
 * same window regardless, going through the normal restaurant rejection path so refunds,
 * notifications and socket events behave as if the restaurant had rejected it.
 *
 * It runs GRACE_MS behind the client so an open app still rejects first.
 *
 * The alarm re-sends the new-order push every RESTAURANT_ORDER_RING_INTERVAL_SECONDS
 * (default 25, 0 turns repeating off) until the order is answered or the window is over.
 * Each ring is claimed with a conditional update, so several instances send it once.
 */

export { AUTO_REJECT_REASON };
const GRACE_MS = 20 * 1000;
const BATCH_LIMIT = 100;
const DEFAULT_RING_INTERVAL_SECONDS = 25;
const MIN_RING_INTERVAL_SECONDS = 10;

const toMs = (value) => {
    const ms = value ? new Date(value).getTime() : NaN;
    return Number.isFinite(ms) ? ms : null;
};

export const getRestaurantOrderRingIntervalMs = () => {
    const raw = String(process.env.RESTAURANT_ORDER_RING_INTERVAL_SECONDS ?? '').trim();
    if (!raw) return DEFAULT_RING_INTERVAL_SECONDS * 1000;
    const seconds = Number(raw);
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    return Math.max(MIN_RING_INTERVAL_SECONDS, seconds) * 1000;
};

/** A scheduled order is not due for a decision until its time comes. */
const notDueYet = (order, now) => {
    const at = toMs(order.scheduledAt);
    return at != null && at > now;
};

export async function expireUnacceptedRestaurantOrders({ now = Date.now() } = {}) {
    const windowMs = await getRestaurantAcceptWindowMs();
    const cutoff = new Date(now - windowMs - GRACE_MS);
    // Only orders the restaurant was actually notified about (restaurantNotifiedAt is set when
    // the order becomes visible to it, i.e. after payment).
    const candidates = await FoodOrder.find({
        orderStatus: 'created',
        restaurantNotifiedAt: { $ne: null, $lte: cutoff },
    })
        .select('_id order_id restaurantId payment scheduledAt restaurantNotifiedAt')
        .sort({ restaurantNotifiedAt: 1 })
        .limit(BATCH_LIMIT)
        .lean();

    let rejected = 0;
    for (const order of candidates) {
        if (!canExposeOrderToRestaurant(order) || notDueYet(order, now)) continue;
        try {
            // The status guard inside makes this a no-op if the restaurant accepted meanwhile.
            await updateOrderStatusRestaurant(
                String(order._id),
                String(order.restaurantId),
                'cancelled_by_restaurant',
                AUTO_REJECT_REASON,
            );
            rejected += 1;
            logger.info(`[AcceptTimeout] Auto-rejected unanswered order ${order.order_id || order._id}`);
        } catch (err) {
            logger.warn(`[AcceptTimeout] Could not auto-reject ${order._id}: ${err?.message || err}`);
        }
    }
    return rejected;
}

export async function syncRestaurantOrderAlarms({ now = Date.now() } = {}) {
    const ringing = await FoodOrder.find({ 'restaurantAlarm.active': true })
        .select('_id order_id restaurantId orderStatus payment scheduledAt items pricing customerName deliveryAddress restaurantNotifiedAt restaurantAlarm')
        .sort({ 'restaurantAlarm.lastRingAt': 1 })
        .limit(200)
        .lean();
    if (!ringing.length) return { rung: 0, stopped: 0 };

    const intervalMs = getRestaurantOrderRingIntervalMs();
    const windowMs = await getRestaurantAcceptWindowMs();
    let rung = 0;
    let stopped = 0;
    for (const order of ringing) {
        try {
            const notifiedAt = toMs(order.restaurantNotifiedAt);
            const over = notifiedAt == null || now - notifiedAt >= windowMs;
            if (order.orderStatus !== 'created' || over) {
                const res = await FoodOrder.updateOne(
                    { _id: order._id, 'restaurantAlarm.active': true },
                    { $set: { 'restaurantAlarm.active': false, 'restaurantAlarm.stoppedAt': new Date(now) } },
                );
                if (res?.modifiedCount) stopped += 1;
                continue;
            }
            if (!intervalMs || !canExposeOrderToRestaurant(order) || notDueYet(order, now)) continue;
            const lastRingAt = toMs(order.restaurantAlarm?.lastRingAt);
            if (lastRingAt != null && now - lastRingAt < intervalMs) continue;

            const claimed = await FoodOrder.updateOne(
                {
                    _id: order._id,
                    orderStatus: 'created',
                    'restaurantAlarm.active': true,
                    'restaurantAlarm.lastRingAt': order.restaurantAlarm?.lastRingAt ?? null,
                },
                { $set: { 'restaurantAlarm.lastRingAt': new Date(now) }, $inc: { 'restaurantAlarm.ringCount': 1 } },
            );
            if (!claimed?.modifiedCount) continue;

            // Same offeredAt as the first push, so the card's countdown never restarts; the push
            // lives only as long as the window has left.
            const leftSeconds = Math.max(5, Math.ceil((notifiedAt + windowMs - now) / 1000));
            await notifyOwnersUrgentlySafely(
                [{ ownerType: 'RESTAURANT', ownerId: String(order.restaurantId) }],
                buildRestaurantNewOrderPush(order, notifiedAt, leftSeconds, windowMs),
            );
            rung += 1;
        } catch (err) {
            logger.warn(`[RestaurantAlarm] ${order.order_id || order._id}: ${err?.message || err}`);
        }
    }
    return { rung, stopped };
}
