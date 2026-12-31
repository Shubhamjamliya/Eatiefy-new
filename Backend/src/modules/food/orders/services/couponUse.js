/**
 * How often a coupon has been used. A use is counted once an order is real (cash or wallet: when
 * placed; online: when the money arrives) and given back if the order is cancelled.
 * The `couponCounted` flag on the order makes each of those happen at most once.
 */
import { FoodOrder } from '../models/order.model.js';
import { FoodOffer } from '../../admin/models/offer.model.js';
import { FoodOfferUsage } from '../../admin/models/offerUsage.model.js';
import Promocode from '../../../../models/Promocode.js';
import { logger } from '../../../../utils/logger.js';

const CANCELLED = ['cancelled_by_user', 'cancelled_by_restaurant', 'cancelled_by_admin', 'dead'];

async function move(orderId, step) {
    const order = await FoodOrder.findOneAndUpdate(
        {
            _id: orderId,
            'pricing.couponCode': { $gt: '' },
            couponCounted: step > 0 ? { $ne: true } : true,
            ...(step > 0 ? { orderStatus: { $nin: CANCELLED } } : {}),
        },
        { $set: { couponCounted: step > 0 } },
        { new: true },
    ).select('userId restaurantId pricing.couponCode').lean();
    if (!order) return;

    const code = order.pricing.couponCode;
    // A count never goes below zero.
    const floor = (field) => (step > 0 ? {} : { [field]: { $gt: 0 } });

    // Same lookup order as pricing: an admin coupon first, else the restaurant's own promo code.
    const offer = await FoodOffer.findOne({ couponCode: code }).select('_id').lean();
    if (!offer) {
        await Promocode.updateOne(
            { code, restaurantId: order.restaurantId, ...floor('usageCount') },
            { $inc: { usageCount: step } },
        );
        return;
    }
    await FoodOffer.updateOne({ _id: offer._id, ...floor('usedCount') }, { $inc: { usedCount: step } });
    if (order.userId) {
        await FoodOfferUsage.updateOne(
            { offerId: offer._id, userId: order.userId, ...floor('count') },
            { $inc: { count: step }, $set: { lastUsedAt: new Date() } },
            { upsert: step > 0 },
        );
    }
}

/** Counting must never stop an order or a payment from going through. */
const safely = (orderId, step) => move(orderId, step).catch((err) => {
    logger.error(`Coupon use count (${step}) failed for order ${orderId}: ${err?.message || err}`);
});

export const countCouponUse = (orderId) => safely(orderId, 1);
export const releaseCouponUse = (orderId) => safely(orderId, -1);
