/**
 * The price a customer pays = the restaurant's price + the matching markup rule.
 * Every function here returns its input untouched when no rule matches.
 */
import mongoose from 'mongoose';
import { FoodPricingRule } from '../models/foodPricingRule.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';

const SCOPE_RANK = { MENU_ITEM: 3, RESTAURANT: 2, GLOBAL: 1 };

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** PERCENTAGE: base + value%. FIXED: base + value. Never below base; free items stay free. */
export function markupPrice(price, rule) {
    const base = Number(price);
    if (!rule || !Number.isFinite(base) || base <= 0) return price;
    const value = Number(rule.value) || 0;
    const selling = rule.type === 'PERCENTAGE' ? base + (base * value) / 100 : base + value;
    return Math.max(base, round2(selling));
}

/** The single rule that applies to a dish (or add-on), or null. */
export function resolveRule(rules, { itemId, restaurantId, zoneId }) {
    let best = null;
    let bestRank = -1;
    for (const rule of rules) {
        const matches =
            (rule.scope === 'MENU_ITEM' && String(rule.menuItemId) === String(itemId)) ||
            (rule.scope === 'RESTAURANT' && String(rule.restaurantId) === String(restaurantId)) ||
            (rule.scope === 'GLOBAL' && Boolean(zoneId) && String(rule.zoneId) === String(zoneId));
        if (!matches) continue;

        const rank = (SCOPE_RANK[rule.scope] || 0) * 1000 + (Number(rule.priority) || 0);
        const newer = rank === bestRank && new Date(rule.updatedAt || 0) > new Date(best.updatedAt || 0);
        if (rank > bestRank || newer) {
            best = rule;
            bestRank = rank;
        }
    }
    return best;
}

/**
 * Returns (itemId, restaurantId) => rule, or null when no rule is active at all.
 * Read on every call: the API runs as several processes, so nothing is cached here.
 */
export async function getMarkupResolver(restaurantIds = []) {
    const rules = await FoodPricingRule.find({ status: 'active', isDeleted: false }).lean();
    if (!rules.length) return null;

    const ids = [...new Set(restaurantIds.map(String))].filter((id) => mongoose.Types.ObjectId.isValid(id));
    const restaurants = rules.some((r) => r.scope === 'GLOBAL') && ids.length
        ? await FoodRestaurant.find({ _id: { $in: ids } }).select('zoneId').lean()
        : [];
    const zoneOf = new Map(restaurants.map((r) => [String(r._id), r.zoneId ? String(r.zoneId) : '']));

    return (itemId, restaurantId) =>
        resolveRule(rules, { itemId, restaurantId, zoneId: zoneOf.get(String(restaurantId)) });
}

/**
 * A dish with customer prices: base price and every size. Extras get percentage rules only,
 * because a fixed amount is added once per dish.
 */
export function markupFood(food, rule) {
    if (!rule) return food;
    const priced = (row) => ({ ...row, price: markupPrice(row.price, rule) });
    return {
        ...food,
        price: markupPrice(food.price, rule),
        ...(Array.isArray(food.variants) ? { variants: food.variants.map(priced) } : {}),
        ...(Array.isArray(food.extras) && rule.type === 'PERCENTAGE' ? { extras: food.extras.map(priced) } : {})
    };
}

/** Lean dish docs as a customer sees them. `restaurantId` must be given for projections without it. */
export async function markupFoods(foods = [], restaurantId = null) {
    if (!foods.length) return foods;
    const restaurantOf = (food) => restaurantId || food.restaurantId;
    const resolve = await getMarkupResolver(foods.map(restaurantOf));
    if (!resolve) return foods;
    return foods.map((food) => markupFood(food, resolve(food._id, restaurantOf(food))));
}
