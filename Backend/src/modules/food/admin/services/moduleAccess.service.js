import { FoodSystemConfig } from '../models/systemConfig.model.js';

const CACHE_TTL_MS = 3000;
const cache = new Map();
const inflight = new Map();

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
            // Fail open on config errors so a DB blip cannot take a module down.
            cache.set(key, { value: defaultValue, at: Date.now() });
            return defaultValue;
        } finally {
            inflight.delete(key);
        }
    })();

    inflight.set(key, promise);
    return promise;
};

// Fee collection is on unless the stored toggle says otherwise
export const isRestaurantOnboardingPaymentEnabled = () =>
    readFlag({ key: 'restaurant_onboarding_razorpay_enabled', defaultValue: true });
