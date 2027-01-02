import mongoose from 'mongoose';
import { FoodFeeSettings } from '../models/feeSettings.model.js';
import { FoodDeliveryCommissionRule } from '../models/deliveryCommissionRule.model.js';

/*
 * Delivery/platform fees and rider pay, per zone. An order uses the settings of
 * its restaurant's zone; a zone that has none of its own follows the default, so
 * a newly added zone never prices an order at ₹0.
 */

/** Set on the Restaurant Commission page: one value for the whole platform, so every record carries the same. */
export const PLATFORM_FEE_FIELDS = [
    'globalRestaurantCommission',
    'globalGstOnItem',
    'globalGstOnCommission',
    'globalPaymentGatewayFee',
    'globalTcs',
    'applyGlobalTaxes'
];

/** A zone record that never set one of these follows the default record. */
const INHERITED_FEE_FIELDS = [
    'gstOnDeliveryFee',
    'gstOnPlatformFee',
    'gstOnPackagingFee',
    'deliveryBonusAmount',
    'dispatchRadiusExpansionEnabled',
    'dispatchRadiusTiers'
];

/** A zone id from an id, string or populated zone; null when there is none. */
export function toZoneId(value) {
    const raw = value && typeof value === 'object' && value._id ? value._id : value;
    if (raw == null) return null;
    const str = String(raw).trim();
    return mongoose.Types.ObjectId.isValid(str) ? new mongoose.Types.ObjectId(str) : null;
}

const newestActive = (filter = {}) =>
    FoodFeeSettings.findOne({ ...filter, isActive: true }).sort({ createdAt: -1 }).lean();

/** The record used when a zone has none: one without a zone if there is one, else the newest. */
export async function getDefaultFeeSettings() {
    return (await newestActive({ zoneId: null })) || newestActive();
}

/** The platform-wide values as the app reads them today: a value never set is 0, and taxes apply unless switched off. */
export const platformValuesOf = (record) =>
    Object.fromEntries(PLATFORM_FEE_FIELDS.map((field) => [field, record?.[field] ?? (field === 'applyGlobalTaxes' ? true : 0)]));

/**
 * Keeps a record without a zone, copied from the one in use, so that saving a
 * zone never changes what the zones without their own fees are charged.
 */
export async function ensureDefaultFeeSettings() {
    if (await FoodFeeSettings.exists({ zoneId: null, isActive: true })) return;
    const current = await newestActive();
    if (!current) return;
    const { _id, __v, zoneId, createdAt, updatedAt, ...values } = current;
    await FoodFeeSettings.create({ ...values, ...platformValuesOf(current) });
}

/** A zone's own record, or null when it follows the default. */
export async function getOwnFeeSettings(zoneId) {
    const oid = toZoneId(zoneId);
    return oid ? newestActive({ zoneId: oid }) : null;
}

/** The fee settings an order in this zone is priced with (null when none are configured at all). */
export async function resolveFeeSettingsForZone(zoneId) {
    const own = await getOwnFeeSettings(zoneId);
    const fallback = await getDefaultFeeSettings();
    if (!own) return fallback;

    const merged = { ...own };
    for (const field of INHERITED_FEE_FIELDS) {
        if (merged[field] === undefined && fallback?.[field] !== undefined) merged[field] = fallback[field];
    }
    // A fee the zone never set is not charged, rather than failing the order.
    merged.platformFee ??= 0;
    merged.packagingFee ??= 0;
    return merged;
}

const ACTIVE_RULE = { status: { $ne: false } };
const hasBaseSlab = (rules) => rules.some((rule) => Number(rule.minDistance || 0) === 0);

/**
 * The rider pay slabs for a zone: its own, else the rules without a zone, else
 * those of the most recently edited zone (paying another zone's rate beats
 * paying the rider nothing). A set without a base slab pays nothing, so it is skipped.
 */
export async function resolveCommissionRulesForZone(zoneId) {
    const oid = toZoneId(zoneId);
    if (oid) {
        const own = await FoodDeliveryCommissionRule.find({ ...ACTIVE_RULE, zoneId: oid }).lean();
        if (hasBaseSlab(own)) return own;
    }

    const unzoned = await FoodDeliveryCommissionRule.find({ ...ACTIVE_RULE, zoneId: null }).lean();
    if (hasBaseSlab(unzoned)) return unzoned;

    const latestBase = await FoodDeliveryCommissionRule.findOne({
        ...ACTIVE_RULE,
        zoneId: { $ne: null },
        minDistance: 0
    })
        .sort({ updatedAt: -1 })
        .lean();
    return latestBase
        ? FoodDeliveryCommissionRule.find({ ...ACTIVE_RULE, zoneId: latestBase.zoneId }).lean()
        : [];
}
