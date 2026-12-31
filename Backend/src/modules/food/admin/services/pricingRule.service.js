/**
 * Admin management of price markup rules. A zone, restaurant or dish has at most one rule:
 * saving again replaces it.
 */
import mongoose from 'mongoose';
import { FoodPricingRule, FoodPricingRuleAudit } from '../models/foodPricingRule.model.js';
import { FoodItem } from '../models/food.model.js';
import { FoodZone } from '../models/zone.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { invalidateCache } from '../../../../middleware/cache.js';

const MAX_PERCENTAGE = 500;

const toId = (value, message) => {
    if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw new ValidationError(message);
    return new mongoose.Types.ObjectId(String(value));
};

// Cached customer responses carry prices, so a rule change has to drop them.
const refreshCustomerPrices = () => Promise.all(
    ['restaurant_menu:*', 'restaurant_detail:*', 'restaurant_addons:*', 'restaurants:*', 'foods:*']
        .map((pattern) => invalidateCache(pattern))
);

const snapshot = (rule) => ({
    type: rule.type, value: rule.value, status: rule.status, isDeleted: rule.isDeleted
});

const performer = (actor) => ({
    userId: mongoose.Types.ObjectId.isValid(String(actor?.userId || '')) ? actor.userId : null,
    role: actor?.role || '',
    actionAt: new Date()
});

async function record(rule, action, oldValue, actor) {
    await FoodPricingRuleAudit.create({
        ruleId: rule._id,
        action,
        scope: rule.scope,
        zoneId: rule.zoneId,
        restaurantId: rule.restaurantId,
        menuItemId: rule.menuItemId,
        oldValue,
        newValue: snapshot(rule),
        performedBy: performer(actor)
    });
}

export async function listPriceMarkups() {
    const [rules, zones, restaurants] = await Promise.all([
        FoodPricingRule.find({ isDeleted: false }).sort({ scope: 1, createdAt: 1 }).lean(),
        FoodZone.find({}).select('name zoneName isActive').sort({ name: 1 }).lean(),
        FoodRestaurant.find({ status: 'approved' }).select('restaurantName zoneId').sort({ restaurantName: 1 }).lean()
    ]);

    const itemIds = rules.map((r) => r.menuItemId).filter(Boolean);
    const restaurantIds = rules.map((r) => r.restaurantId).filter(Boolean);
    const [items, ruleRestaurants] = await Promise.all([
        FoodItem.find({ _id: { $in: itemIds } }).select('name price').lean(),
        FoodRestaurant.find({ _id: { $in: restaurantIds } }).select('restaurantName').lean()
    ]);

    const zoneName = new Map(zones.map((z) => [String(z._id), z.name || z.zoneName]));
    const restaurantName = new Map(ruleRestaurants.map((r) => [String(r._id), r.restaurantName]));
    const item = new Map(items.map((i) => [String(i._id), i]));

    return {
        rules: rules.map((rule) => {
            const dish = item.get(String(rule.menuItemId));
            return {
                ...rule,
                zoneName: zoneName.get(String(rule.zoneId)) || '',
                restaurantName: restaurantName.get(String(rule.restaurantId)) || '',
                itemName: dish?.name || '',
                itemPrice: dish?.price ?? null,
                // The restaurant or dish was deleted: the rule has nothing to apply to.
                targetMissing:
                    (rule.scope !== 'GLOBAL' && !restaurantName.has(String(rule.restaurantId))) ||
                    (rule.scope === 'MENU_ITEM' && !dish)
            };
        }),
        zones: zones.map((z) => ({ _id: z._id, name: z.name || z.zoneName, isActive: z.isActive !== false })),
        restaurants: restaurants.map((r) => ({ _id: r._id, name: r.restaurantName, zoneId: r.zoneId || null }))
    };
}

export async function listPriceMarkupDishes(restaurantId) {
    const rid = toId(restaurantId, 'restaurantId is required');
    const items = await FoodItem.find({ restaurantId: rid }).select('name price').sort({ name: 1 }).lean();
    return { items: items.map((i) => ({ _id: i._id, name: i.name, price: i.price })) };
}

export async function savePriceMarkup(payload = {}, actor = null) {
    const scope = String(payload.scope || '').toUpperCase();
    const type = String(payload.type || '').toUpperCase();
    const value = Number(payload.value);
    if (!['GLOBAL', 'RESTAURANT', 'MENU_ITEM'].includes(scope)) throw new ValidationError('Choose where the markup applies');
    if (!['PERCENTAGE', 'FIXED'].includes(type)) throw new ValidationError('Choose a percentage or a fixed amount');
    if (payload.value === '' || !Number.isFinite(value) || value < 0) throw new ValidationError('Enter a markup of 0 or more');
    if (type === 'PERCENTAGE' && value > MAX_PERCENTAGE) throw new ValidationError(`Percentage cannot exceed ${MAX_PERCENTAGE}%`);

    let zoneId = null;
    let restaurantId = null;
    let menuItemId = null;

    if (scope === 'MENU_ITEM') {
        menuItemId = toId(payload.menuItemId, 'Choose a dish');
        const dish = await FoodItem.findById(menuItemId).select('restaurantId').lean();
        if (!dish) throw new ValidationError('Dish not found');
        restaurantId = dish.restaurantId;
    } else if (scope === 'RESTAURANT') {
        restaurantId = toId(payload.restaurantId, 'Choose a restaurant');
    }

    if (scope === 'GLOBAL') {
        zoneId = toId(payload.zoneId, 'Choose a zone');
        if (!(await FoodZone.exists({ _id: zoneId }))) throw new ValidationError('Zone not found');
    } else {
        const restaurant = await FoodRestaurant.findById(restaurantId).select('zoneId').lean();
        if (!restaurant) throw new ValidationError('Restaurant not found');
        zoneId = restaurant.zoneId || null;
    }

    const key = scope === 'GLOBAL' ? { scope, zoneId } : scope === 'RESTAURANT' ? { scope, restaurantId } : { scope, menuItemId };
    // The active rule if there is one, else the most recently changed.
    let rule = await FoodPricingRule.findOne({ ...key, isDeleted: false }).sort({ status: 1, updatedAt: -1 });
    const oldValue = rule ? snapshot(rule) : null;
    const action = rule ? 'UPDATE' : 'CREATE';
    if (!rule) rule = new FoodPricingRule({ scope, restaurantId, menuItemId, createdBy: performer(actor) });
    rule.set({ zoneId, type, value, status: payload.status === 'inactive' ? 'inactive' : 'active', updatedBy: performer(actor) });
    await rule.save();

    await record(rule, action, oldValue, actor);
    await refreshCustomerPrices();
    return rule.toObject();
}

async function findRule(ruleId) {
    const rule = await FoodPricingRule.findOne({ _id: toId(ruleId, 'Invalid rule id'), isDeleted: false });
    if (!rule) throw new NotFoundError('Markup rule not found');
    return rule;
}

export async function setPriceMarkupStatus(ruleId, status, actor = null) {
    if (!['active', 'inactive'].includes(status)) throw new ValidationError('status must be active or inactive');
    const rule = await findRule(ruleId);
    const oldValue = snapshot(rule);
    rule.set({ status, updatedBy: performer(actor) });
    await rule.save();
    await record(rule, status === 'active' ? 'ACTIVATE' : 'DEACTIVATE', oldValue, actor);
    await refreshCustomerPrices();
    return rule.toObject();
}

export async function deletePriceMarkup(ruleId, actor = null) {
    const rule = await findRule(ruleId);
    const oldValue = snapshot(rule);
    rule.set({ isDeleted: true, status: 'inactive', updatedBy: performer(actor) });
    await rule.save();
    await record(rule, 'DELETE', oldValue, actor);
    await refreshCustomerPrices();
    return { ok: true };
}
