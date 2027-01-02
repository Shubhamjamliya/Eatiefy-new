import mongoose from 'mongoose';
import { FoodSystemConfig } from '../models/systemConfig.model.js';
import { FoodZoneCustomizationSettings } from '../models/zoneCustomizationSettings.model.js';

const CACHE_TTL_MS = 3000;
const cache = new Map();
const inflight = new Map();

/**
 * Admin "Customization Settings" on/off switches, stored one row per key in FoodSystemConfig.
 * A key that was never touched uses its shipped default, and a failed read also falls back to the
 * default, so a DB blip can never silently turn a module off or waive a fee that is meant to be charged.
 */
export const CUSTOMIZATION_TOGGLES = [
    { key: 'takeaway_enabled', defaultValue: true, description: 'When disabled, takeaway is hidden and refused in every app' },
    { key: 'takeaway_pay_at_pickup_enabled', defaultValue: true, description: 'Master switch for takeaway Pay at Pickup (a restaurant must also opt in)' },
    { key: 'sweets_enabled', defaultValue: false, description: 'When disabled, the Sweets & Bakery tab and pages are hidden' },
    { key: 'cod_enabled', defaultValue: true, description: 'Global switch for Cash on Delivery' },
    { key: 'delivery_cod_enabled', defaultValue: true, description: 'Cash on Delivery for delivery orders' },
    { key: 'wallet_payment_enabled', defaultValue: true, description: 'Paying from the Eatiefy wallet at checkout' },
    { key: 'online_payment_enabled', defaultValue: true, description: 'Online (Razorpay) payment at checkout' },
    {
        key: 'restaurant_onboarding_razorpay_enabled',
        defaultValue: true,
        description: 'When disabled, restaurants are not asked for the one-time Razorpay onboarding payment. Admin approval is still required.'
    }
];

const TOGGLE_BY_KEY = new Map(CUSTOMIZATION_TOGGLES.map((t) => [t.key, t]));

const readFlag = async ({ key, defaultValue }) => {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && now - hit.at < CACHE_TTL_MS) {
        return hit.value;
    }

    if (inflight.has(key)) return inflight.get(key);

    const promise = (async () => {
        try {
            const doc = await FoodSystemConfig.findOne({ key }).lean();
            // No stored row means the toggle was never touched: use the default.
            const value = doc ? doc.value === true : defaultValue;
            cache.set(key, { value, at: Date.now() });
            return value;
        } catch {
            cache.set(key, { value: defaultValue, at: Date.now() });
            return defaultValue;
        } finally {
            inflight.delete(key);
        }
    })();

    inflight.set(key, promise);
    return promise;
};

/** One switch by key (unknown keys are refused rather than guessed). */
export const isToggleEnabled = (key) => {
    const meta = TOGGLE_BY_KEY.get(key);
    if (!meta) throw new Error(`Unknown customization toggle: ${key}`);
    return readFlag(meta);
};

export const isTakeawayEnabled = () => isToggleEnabled('takeaway_enabled');
export const isTakeawayPayAtPickupEnabled = () => isToggleEnabled('takeaway_pay_at_pickup_enabled');
export const isSweetsEnabled = () => isToggleEnabled('sweets_enabled');

// Fee collection is on unless the stored toggle says otherwise
export const isRestaurantOnboardingPaymentEnabled = () => isToggleEnabled('restaurant_onboarding_razorpay_enabled');

/** The checkout switches a zone may set differently. Module switches (takeaway, sweets, onboarding) stay platform-wide. */
export const ZONE_CUSTOMIZATION_KEYS = [
    'cod_enabled',
    'delivery_cod_enabled',
    'takeaway_pay_at_pickup_enabled',
    'wallet_payment_enabled',
    'online_payment_enabled'
];

/** The switches a zone document really overrides. */
export const zoneOverridesOf = (zoneDoc) =>
    Object.fromEntries(
        ZONE_CUSTOMIZATION_KEYS.filter((key) => typeof zoneDoc?.overrides?.[key] === 'boolean').map((key) => [key, zoneDoc.overrides[key]])
    );

/**
 * Every switch as { key: boolean } - the payload of both the admin page and the public app config.
 * With a zone, the switches that zone overrides win and the rest follow the platform.
 */
export async function loadCustomizationSettings({ zoneId } = {}) {
    const values = await Promise.all(CUSTOMIZATION_TOGGLES.map((t) => readFlag(t)));
    const platform = Object.fromEntries(CUSTOMIZATION_TOGGLES.map((t, i) => [t.key, values[i]]));
    if (!zoneId || !mongoose.Types.ObjectId.isValid(String(zoneId))) return platform;
    const zoneDoc = await FoodZoneCustomizationSettings.findOne({ zoneId: String(zoneId) }).lean();
    return { ...platform, ...zoneOverridesOf(zoneDoc) };
}

/** Called after an admin update so the next read reflects the new value. */
export const invalidateModuleAccessCache = () => {
    cache.clear();
};
