const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Who gets what from one order. The parts always add up to what the customer paid:
 *   customerPaid = restaurantShare + riderShare + adminEarning + taxes.total + paymentGatewayFee
 *
 * - restaurantShare: subtotal + packaging - commission - GST on item / commission - gateway fee - TCS
 *   (the ledger value from the order's transaction wins when it is passed in).
 * - platformEarning: price markup + delivery fee + platform fee + restaurant commission - rider pay.
 * - couponCost: coupon discount funded by the platform.
 * - adminEarning: platformEarning - couponCost.
 * - taxes: GST from the customer, GST on item / commission and TCS - owed to the government.
 */
export function splitOrderEarnings(order, restaurantShareOverride = null) {
    const p = order?.pricing || {};
    const customerPaid = num(p.total);
    const riderShare = num(order?.riderEarning);
    const restaurantShare = restaurantShareOverride !== null && restaurantShareOverride !== undefined
        ? num(restaurantShareOverride)
        : Math.max(
            0,
            num(p.baseSubtotal ?? p.subtotal) + num(p.packagingFee) - num(p.restaurantCommission) - num(p.gstOnItem)
                - num(p.gstOnCommission) - num(p.paymentGatewayFee) - num(p.tcs)
        );
    const platformEarning = num(p.markupTotal) + num(p.deliveryFee) + num(p.platformFee) + num(p.restaurantCommission) - riderShare;
    const couponCost = Math.max(0, num(p.discount));
    const taxes = {
        gstFromCustomer: round2(num(p.tax)),
        gstOnItem: round2(num(p.gstOnItem)),
        gstOnCommission: round2(num(p.gstOnCommission)),
        tcs: round2(num(p.tcs))
    };
    taxes.total = round2(taxes.gstFromCustomer + taxes.gstOnItem + taxes.gstOnCommission + taxes.tcs);
    return {
        customerPaid: round2(customerPaid),
        restaurantShare: round2(restaurantShare),
        riderShare: round2(riderShare),
        platformEarning: round2(platformEarning),
        couponCost: round2(couponCost),
        adminEarning: round2(platformEarning - couponCost),
        taxes,
        paymentGatewayFee: round2(num(p.paymentGatewayFee))
    };
}
