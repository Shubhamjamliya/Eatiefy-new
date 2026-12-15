import { FoodOrder } from '../models/order.model.js';
import * as financeService from './finance.service.js';
import { notifyOwnersSafely } from './order.helpers.js';
import { logger } from '../../../../utils/logger.js';

/**
 * Auto-expiry for takeaway "Pay at Pickup" orders the customer never paid.
 *
 * Such an order sits at orderStatus "created" with payment.status "awaiting_pickup_payment". The
 * restaurant is never shown it (the kitchen only sees paid orders), so no other sweep would ever
 * close it. After the window it is cancelled. No money was taken, so there is nothing to refund.
 *
 * Window: PAY_AT_PICKUP_EXPIRY_MINUTES (default 120).
 */

const DEFAULT_EXPIRY_MINUTES = 120;
const BATCH_LIMIT = 50;

function getExpiryMs() {
  const minutes = Number(process.env.PAY_AT_PICKUP_EXPIRY_MINUTES);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_EXPIRY_MINUTES) * 60 * 1000;
}

export async function expireUnpaidPickupOrders({ now = Date.now() } = {}) {
  const cutoff = new Date(now - getExpiryMs());
  const candidates = await FoodOrder.find({
    orderType: 'takeaway',
    orderStatus: 'created',
    'payment.payAtPickup': true,
    'payment.status': 'awaiting_pickup_payment',
    createdAt: { $lte: cutoff },
  })
    .select('_id order_id userId')
    .sort({ createdAt: 1 })
    .limit(BATCH_LIMIT)
    .lean();

  let expired = 0;
  for (const candidate of candidates) {
    try {
      // Atomic: only closes the order if it is still unpaid at this exact moment. If the customer
      // paid a second ago the payment status has already moved on and this matches nothing.
      const order = await FoodOrder.findOneAndUpdate(
        { _id: candidate._id, orderStatus: 'created', 'payment.status': 'awaiting_pickup_payment' },
        {
          $set: { orderStatus: 'cancelled_by_admin' },
          $push: {
            statusHistory: {
              at: new Date(),
              byRole: 'SYSTEM',
              from: 'created',
              to: 'cancelled_by_admin',
              note: 'Pay at Pickup order expired: payment was not completed.',
            },
          },
        },
        { new: true },
      );
      if (!order) continue;

      try {
        await financeService.settleCancellation(order._id, {
          reason: 'Pay at Pickup order expired unpaid',
          actor: { role: 'SYSTEM' },
          source: 'pickup_expiry',
        });
      } catch (err) {
        logger.warn(`[PickupExpiry] Ledger close skipped for ${order._id}: ${err?.message || err}`);
      }

      await notifyOwnersSafely([{ ownerType: 'USER', ownerId: String(order.userId) }], {
        title: 'Order expired',
        body: `Your takeaway order #${order.order_id || order._id} expired because it was not paid at pickup.`,
        data: {
          type: 'order_expired',
          orderId: String(order._id),
          orderMongoId: String(order._id),
          link: `/food/user/orders/${order._id}`,
        },
      });
      expired += 1;
    } catch (err) {
      logger.warn(`[PickupExpiry] Could not expire ${candidate._id}: ${err?.message || err}`);
    }
  }
  return expired;
}
