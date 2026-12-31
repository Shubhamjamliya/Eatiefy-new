/**
 * Order data is stored with the price the customer paid. The platform's markup is removed before
 * anything leaves for a restaurant, rider or customer:
 *   - restaurants see their own prices and totals
 *   - riders and customers keep the charged prices, without the split
 * Admins see everything. Payloads without markup are returned as they are.
 */
const VIEWER_ROLES = new Set(['USER', 'RESTAURANT', 'DELIVERY_PARTNER']);

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const lower = (target, key, by) => {
    if (typeof target?.[key] === 'number') target[key] = round2(Math.max(0, target[key] - by));
};

function cleanItem(item, asRestaurant) {
    if (asRestaurant) {
        const own = item.basePrice ?? round2(item.price - item.markupAmount);
        item.price = own;
        if (item.variantPrice > 0) item.variantPrice = item.baseVariantPrice ?? own;
        if (item.originalPrice != null) item.originalPrice = item.baseOriginalPrice ?? own;
        for (const extra of item.extras || []) extra.price = extra.basePrice ?? extra.price;
    }
    for (const extra of item.extras || []) delete extra.basePrice;
    delete item.basePrice;
    delete item.baseVariantPrice;
    delete item.baseOriginalPrice;
    delete item.markupAmount;
}

function cleanPricing(pricing, asRestaurant) {
    if (asRestaurant) {
        pricing.subtotal = pricing.baseSubtotal ?? round2(pricing.subtotal - pricing.markupTotal);
        lower(pricing, 'total', pricing.markupTotal);
    }
    delete pricing.baseSubtotal;
    delete pricing.markupTotal;
}

/** Fields that sit beside `pricing` on an order or ledger row. */
function cleanOrder(order, markup, role) {
    delete order.platformProfit;
    delete order.amounts?.platformNetProfit;
    if (role === 'USER') delete order.restaurantShare;
    if (role !== 'RESTAURANT') return;
    for (const key of ['total', 'totalAmount', 'orderAmount']) lower(order, key, markup);
    lower(order.payment, 'amountDue', markup);
    lower(order.amounts, 'totalCustomerPaid', markup);
}

function walk(node, role) {
    if (Array.isArray(node)) {
        for (const child of node) walk(child, role);
        return;
    }
    if (!node || typeof node !== 'object') return;
    // Read before the children are rewritten.
    const orderMarkup = Number(node.pricing?.markupTotal) || 0;
    for (const child of Object.values(node)) walk(child, role);
    if (orderMarkup > 0) cleanOrder(node, orderMarkup, role);
    if (Number(node.markupTotal) > 0) cleanPricing(node, role === 'RESTAURANT');
    if (Number(node.markupAmount) > 0) cleanItem(node, role === 'RESTAURANT');
}

export function hideMarkup(payload, role) {
    if (!VIEWER_ROLES.has(role) || !payload || typeof payload !== 'object') return payload;
    const json = JSON.stringify(payload);
    if (!json.includes('"markupAmount"') && !json.includes('"markupTotal"')) return payload;
    const copy = JSON.parse(json);
    walk(copy, role);
    return copy;
}

/** The order total a restaurant is shown. */
export const restaurantOrderTotal = (pricing) =>
    round2((Number(pricing?.total) || 0) - (Number(pricing?.markupTotal) || 0));

/** Express middleware: applies hideMarkup to every JSON response for the signed-in viewer. */
export function hideMarkupInResponses(req, res, next) {
    const json = res.json.bind(res);
    res.json = (body) => json(hideMarkup(body, req.user?.role));
    next();
}
