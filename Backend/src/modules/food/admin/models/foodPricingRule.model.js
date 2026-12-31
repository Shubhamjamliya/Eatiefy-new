/**
 * Price markup rules ("Other Price"), same collections and shape as the previous Eatiefy.
 * Which rule wins for a dish: MENU_ITEM > RESTAURANT > GLOBAL (per zone).
 * Menu prices in food_items are never changed by these rules.
 */
import mongoose from 'mongoose';

const performerSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, default: null },
        name: { type: String, default: '' },
        email: { type: String, default: '' },
        phone: { type: String, default: '' },
        role: { type: String, default: '' },
        roleName: { type: String, default: '' },
        actionAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const ref = (model) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, default: null });

const foodPricingRuleSchema = new mongoose.Schema(
    {
        zoneId: ref('FoodZone'),
        scope: { type: String, enum: ['GLOBAL', 'RESTAURANT', 'MENU_ITEM'], required: true },
        restaurantId: ref('FoodRestaurant'),
        menuItemId: ref('FoodItem'),
        type: { type: String, enum: ['PERCENTAGE', 'FIXED'], required: true },
        value: { type: Number, required: true, min: 0 },
        status: { type: String, enum: ['active', 'inactive'], default: 'active' },
        priority: { type: Number, default: 0 },
        isDeleted: { type: Boolean, default: false },
        createdBy: { type: performerSchema, default: null },
        updatedBy: { type: performerSchema, default: null }
    },
    { collection: 'food_pricing_rules', timestamps: true }
);

const activeOnly = (scope) => ({ scope, isDeleted: false, status: 'active' });

foodPricingRuleSchema.index({ status: 1, isDeleted: 1 });
foodPricingRuleSchema.index(
    { scope: 1, zoneId: 1 },
    { unique: true, name: 'uniq_active_global_pricing_per_zone', partialFilterExpression: activeOnly('GLOBAL') }
);
foodPricingRuleSchema.index(
    { restaurantId: 1 },
    { unique: true, name: 'uniq_active_restaurant_pricing', partialFilterExpression: activeOnly('RESTAURANT') }
);
foodPricingRuleSchema.index(
    { menuItemId: 1 },
    { unique: true, name: 'uniq_active_menu_item_pricing', partialFilterExpression: activeOnly('MENU_ITEM') }
);

export const FoodPricingRule = mongoose.model('FoodPricingRule', foodPricingRuleSchema);

const auditSchema = new mongoose.Schema(
    {
        ruleId: { ...ref('FoodPricingRule'), required: true, index: true },
        action: { type: String, enum: ['CREATE', 'UPDATE', 'DELETE', 'ACTIVATE', 'DEACTIVATE'], required: true },
        scope: { type: String, enum: ['GLOBAL', 'RESTAURANT', 'MENU_ITEM'] },
        zoneId: ref('FoodZone'),
        restaurantId: ref('FoodRestaurant'),
        menuItemId: ref('FoodItem'),
        oldValue: { type: mongoose.Schema.Types.Mixed, default: null },
        newValue: { type: mongoose.Schema.Types.Mixed, default: null },
        performedBy: { type: performerSchema, default: null }
    },
    { collection: 'food_pricing_rule_audits', timestamps: { createdAt: true, updatedAt: false } }
);

export const FoodPricingRuleAudit = mongoose.model('FoodPricingRuleAudit', auditSchema);
