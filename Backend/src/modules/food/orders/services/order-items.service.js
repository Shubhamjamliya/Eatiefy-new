/**
 * Checks the items of a new order against the menu. The apps send their own prices (with dish
 * discounts already applied), so each price is held to the lowest the menu allows.
 */
import mongoose from 'mongoose';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodAddon } from '../../restaurant/models/foodAddon.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { serializeFoodVariants } from '../../admin/services/foodVariant.service.js';
import { serializeFoodExtras } from '../../admin/services/foodExtra.service.js';
import { ValidationError } from '../../../../core/auth/errors.js';

// Apps round discounted prices to whole rupees.
const TOLERANCE = 1;

/** Largest discount any app screen may apply to a dish at this price. */
function maxDiscount(restaurant, itemId, price) {
    const percent = (value) => (price * (Number(value) || 0)) / 100;
    const amounts = [0, percent(restaurant?.discount)];
    for (const d of restaurant?.itemDiscounts || []) {
        if (String(d.itemId) !== itemId) continue;
        // Some screens read a flat value as a percentage, so allow whichever is larger.
        amounts.push(percent(d.discountValue));
        if (String(d.discountType).toUpperCase() === 'FLAT') amounts.push(Number(d.discountValue) || 0);
    }
    for (const rule of restaurant?.discountRules || []) {
        const limit = Number(rule.conditionValue);
        const matches =
            (rule.conditionType === 'PRICE_ABOVE' && price > limit) ||
            (rule.conditionType === 'PRICE_BELOW' && price < limit);
        if (matches) amounts.push(percent(rule.discountValue));
    }
    return Math.min(price, Math.max(...amounts));
}

/** Returns the items with variant and extra details taken from the menu; throws if one doesn't match. */
export async function verifyOrderItems(restaurantId, items = []) {
    const ids = items.map((it) => String(it.itemId)).filter((id) => mongoose.Types.ObjectId.isValid(id));
    const [restaurant, dishes, addons] = await Promise.all([
        FoodRestaurant.findById(restaurantId).select('discount itemDiscounts discountRules').lean(),
        FoodItem.find({ _id: { $in: ids }, restaurantId }).lean(),
        FoodAddon.find({ _id: { $in: ids }, restaurantId, isDeleted: { $ne: true } }).lean(),
    ]);
    const dishById = new Map(dishes.map((d) => [String(d._id), d]));
    const addonById = new Map(addons.map((a) => [String(a._id), a]));

    return items.map((item) => {
        const id = String(item.itemId);
        const unavailable = () =>
            new ValidationError(`"${item.name}" is no longer available. Please remove it from your cart.`);
        const changed = () =>
            new ValidationError(`The price or options of "${item.name}" have changed. Please remove it from your cart and add it again.`);
        const requested = Array.isArray(item.extras) ? item.extras : [];
        const price = Number(item.price);
        const dish = dishById.get(id);

        if (!dish) {
            const addon = addonById.get(id)?.published;
            if (!addon || requested.length) throw unavailable();
            if (price < Number(addon.price) - TOLERANCE) throw changed();
            return { ...item, extras: [] };
        }

        if (dish.isAvailable === false || (dish.approvalStatus || 'approved') !== 'approved') throw unavailable();

        const variants = serializeFoodVariants(dish.variants);
        let base = Number(dish.price);
        let variant = null;
        if (variants.length) {
            const extraPaid = requested.length
                ? serializeFoodExtras(dish.extras).filter((e) => requested.some((r) => String(r?.extraId) === e.id))
                    .reduce((sum, e) => sum + e.price, 0)
                : 0;
            // Reorders from older apps send no size: take the largest one the price paid covers.
            variant = item.variantId
                ? variants.find((v) => v.id === String(item.variantId))
                : [...variants]
                    .sort((a, b) => b.price - a.price)
                    .find((v) => price >= v.price - maxDiscount(restaurant, id, v.price) + extraPaid - TOLERANCE);
            if (!variant) throw changed();
            base = variant.price;
        }

        const available = serializeFoodExtras(dish.extras).filter((e) => e.isAvailable);
        const picked = [...new Set(requested.map((e) => String(e?.extraId || e?.id || '')))];
        const extras = picked.map((extraId) => {
            const extra = available.find((e) => e.id === extraId);
            if (!extra) throw changed();
            return { extraId, name: extra.name, price: extra.price };
        });

        const extrasTotal = extras.reduce((sum, e) => sum + e.price, 0);
        if (price < base - maxDiscount(restaurant, id, base) + extrasTotal - TOLERANCE) throw changed();

        return {
            ...item,
            // Written into the name so every order screen and ticket (older apps too) shows the extras.
            name: extras.length ? [dish.name, ...extras.map((e) => e.name)].join(' + ') : item.name,
            variantId: variant?.id || '',
            variantName: variant?.name || '',
            variantPrice: variant?.price || Number(item.variantPrice) || 0,
            extras,
        };
    });
}
