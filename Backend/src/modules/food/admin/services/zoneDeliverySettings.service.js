import { FoodDeliveryCashLimit } from '../models/deliveryCashLimit.model.js';
import { FoodDeliveryEmergencyHelp } from '../models/deliveryEmergencyHelp.model.js';
import { FoodZoneDeliverySettings } from '../models/zoneDeliverySettings.model.js';
import { FoodZone } from '../models/zone.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { toZoneId } from './zoneScopedSettings.service.js';

/*
 * Rider settings per zone. Every rider follows the settings of their own zone;
 * a zone changes only the values it sets, and a rider without a zone gets the
 * platform default.
 */

export const CASH_LIMIT_FIELDS = ['deliveryCashLimit', 'deliveryWithdrawalLimit'];
export const EMERGENCY_FIELDS = ['medicalEmergency', 'accidentHelpline', 'contactPolice', 'insurance', 'teamLeader'];
const ALL_FIELDS = [...CASH_LIMIT_FIELDS, ...EMERGENCY_FIELDS];

const normalizeCashLimit = (src = {}) => ({
    deliveryCashLimit: Number(src.deliveryCashLimit) || 0,
    deliveryWithdrawalLimit: Number(src.deliveryWithdrawalLimit) || 100
});

const normalizeEmergency = (src = {}) =>
    Object.fromEntries(EMERGENCY_FIELDS.map((field) => [field, String(src[field] || '')]));

const zoneKey = (value) => String(toZoneId(value) || '');

/** The value a zone sets for a field, or null when it follows the default. */
const ownValue = (zoneDoc, field) => {
    const value = zoneDoc?.[field];
    return value == null || String(value).trim() === '' ? null : value;
};

const hasOwnValue = (zoneDoc, fields) => fields.some((field) => ownValue(zoneDoc, field) != null);

const withOverrides = (defaults, zoneDoc, fields) =>
    Object.fromEntries(fields.map((field) => [field, ownValue(zoneDoc, field) ?? defaults[field]]));

const applyCashLimit = (defaults, zoneDoc) => normalizeCashLimit(withOverrides(defaults, zoneDoc, CASH_LIMIT_FIELDS));
const applyEmergency = (defaults, zoneDoc) => normalizeEmergency(withOverrides(defaults, zoneDoc, EMERGENCY_FIELDS));

async function loadDefaultCashLimit() {
    const doc = await FoodDeliveryCashLimit.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    return normalizeCashLimit(doc || {});
}

async function loadDefaultEmergency() {
    const doc = await FoodDeliveryEmergencyHelp.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    return normalizeEmergency(doc || {});
}

const findZoneDoc = (zoneId) => {
    const oid = toZoneId(zoneId);
    return oid ? FoodZoneDeliverySettings.findOne({ zoneId: oid }).lean() : Promise.resolve(null);
};

/* ---------- what applies to riders ---------- */

export async function resolveDeliveryCashLimitSettings({ zoneId } = {}) {
    const [defaults, zoneDoc] = await Promise.all([loadDefaultCashLimit(), findZoneDoc(zoneId)]);
    return applyCashLimit(defaults, zoneDoc);
}

export async function resolveDeliveryEmergencyHelp({ zoneId } = {}) {
    const [defaults, zoneDoc] = await Promise.all([loadDefaultEmergency(), findZoneDoc(zoneId)]);
    return applyEmergency(defaults, zoneDoc);
}

async function partnerZoneId(partnerId) {
    if (!toZoneId(partnerId)) return null;
    const partner = await FoodDeliveryPartner.findById(partnerId).select('zoneId').lean();
    return partner?.zoneId || null;
}

export async function resolveDeliveryCashLimitForPartner(partnerId) {
    return resolveDeliveryCashLimitSettings({ zoneId: await partnerZoneId(partnerId) });
}

export async function resolveDeliveryEmergencyHelpForPartner(partnerId) {
    return resolveDeliveryEmergencyHelp({ zoneId: await partnerZoneId(partnerId) });
}

/** For lists of riders from many zones: `forZone(zoneId)` gives that zone's cash limit. */
export async function loadDeliveryCashLimitByZone() {
    const [defaults, zoneDocs] = await Promise.all([loadDefaultCashLimit(), FoodZoneDeliverySettings.find({}).lean()]);
    const byZone = new Map(zoneDocs.map((doc) => [String(doc.zoneId), applyCashLimit(defaults, doc)]));
    return { forZone: (zoneId) => byZone.get(zoneKey(zoneId)) || defaults };
}

/* ---------- admin pages ---------- */

/** Values in effect for a zone (or the default), which of them are the zone's own, and every zone that differs. */
async function adminView(zoneId, fields, loadDefaults, apply) {
    const oid = toZoneId(zoneId);
    const [defaults, zoneDocs] = await Promise.all([loadDefaults(), FoodZoneDeliverySettings.find({}).lean()]);
    const zoneDoc = oid ? zoneDocs.find((doc) => String(doc.zoneId) === String(oid)) : null;
    return {
        ...apply(defaults, zoneDoc),
        zoneId: oid ? String(oid) : null,
        defaults,
        overridden: Object.fromEntries(fields.map((field) => [field, ownValue(zoneDoc, field) != null])),
        zoneOverrides: zoneDocs
            .filter((doc) => hasOwnValue(doc, fields))
            .map((doc) => ({
                zoneId: String(doc.zoneId),
                ...Object.fromEntries(fields.map((field) => [field, ownValue(doc, field)]))
            }))
    };
}

export const getAdminDeliveryCashLimitSettings = (zoneId) =>
    adminView(zoneId, CASH_LIMIT_FIELDS, loadDefaultCashLimit, applyCashLimit);

export const getAdminDeliveryEmergencyHelp = (zoneId) =>
    adminView(zoneId, EMERGENCY_FIELDS, loadDefaultEmergency, applyEmergency);

async function saveZoneValues(zoneId, values) {
    const oid = toZoneId(zoneId);
    if (!oid || !(await FoodZone.exists({ _id: oid }))) throw new ValidationError('Selected zone does not exist');
    const doc = await FoodZoneDeliverySettings.findOneAndUpdate(
        { zoneId: oid },
        { $set: values },
        { upsert: true, new: true, runValidators: true }
    ).lean();
    // A zone that sets nothing is the default: drop the empty record.
    if (!hasOwnValue(doc, ALL_FIELDS)) await FoodZoneDeliverySettings.deleteOne({ _id: doc._id });
}

/** A zone's cash-limit value: blank or null goes back to the default. */
const parseZoneAmount = (field, value) => {
    if (value === null || value === '') return null;
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) {
        throw new ValidationError(`${field === 'deliveryCashLimit' ? 'Cash limit' : 'Minimum withdrawal'} must be 0 or more`);
    }
    return num;
};

async function saveDefaultCashLimit(body) {
    const existing = await FoodDeliveryCashLimit.findOne({ isActive: true }).sort({ createdAt: -1 });
    const amount = (value, fallback) => (value !== undefined ? Math.max(0, Number(value) || 0) : fallback);
    if (existing) {
        existing.deliveryCashLimit = amount(body.deliveryCashLimit, existing.deliveryCashLimit);
        existing.deliveryWithdrawalLimit = amount(body.deliveryWithdrawalLimit, existing.deliveryWithdrawalLimit);
        await existing.save();
        return;
    }
    await FoodDeliveryCashLimit.create({
        deliveryCashLimit: amount(body.deliveryCashLimit, 0),
        deliveryWithdrawalLimit: amount(body.deliveryWithdrawalLimit, 100),
        isActive: true
    });
}

async function saveDefaultEmergency(body) {
    const values = Object.fromEntries(
        EMERGENCY_FIELDS.filter((field) => body[field] !== undefined).map((field) => [field, String(body[field] || '').trim()])
    );
    const existing = await FoodDeliveryEmergencyHelp.findOne({ isActive: true }).sort({ createdAt: -1 });
    if (existing) {
        existing.set(values);
        await existing.save();
        return;
    }
    await FoodDeliveryEmergencyHelp.create({ ...values, isActive: true });
}

/** Without `zoneId` this sets the platform default; with it, that zone's own values. */
export async function updateDeliveryCashLimitSettings(body = {}) {
    if (toZoneId(body.zoneId)) {
        const values = Object.fromEntries(
            CASH_LIMIT_FIELDS.filter((field) => body[field] !== undefined).map((field) => [field, parseZoneAmount(field, body[field])])
        );
        await saveZoneValues(body.zoneId, values);
    } else if (body.zoneId) {
        throw new ValidationError('Invalid zone');
    } else {
        await saveDefaultCashLimit(body);
    }
    return getAdminDeliveryCashLimitSettings(body.zoneId);
}

export async function updateDeliveryEmergencyHelp(body = {}) {
    if (toZoneId(body.zoneId)) {
        const values = Object.fromEntries(
            EMERGENCY_FIELDS.map((field) => [field, String(body[field] || '').trim() || null])
        );
        await saveZoneValues(body.zoneId, values);
    } else if (body.zoneId) {
        throw new ValidationError('Invalid zone');
    } else {
        await saveDefaultEmergency(body);
    }
    return getAdminDeliveryEmergencyHelp(body.zoneId);
}
