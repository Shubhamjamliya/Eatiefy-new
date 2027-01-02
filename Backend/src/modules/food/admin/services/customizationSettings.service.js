import mongoose from 'mongoose';
import { FoodSystemConfig } from '../models/systemConfig.model.js';
import { FoodZoneCustomizationSettings } from '../models/zoneCustomizationSettings.model.js';
import { FoodZone } from '../models/zone.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import {
    CUSTOMIZATION_TOGGLES,
    ZONE_CUSTOMIZATION_KEYS,
    invalidateModuleAccessCache,
    loadCustomizationSettings,
    zoneOverridesOf
} from './moduleAccess.service.js';

export { loadCustomizationSettings };

/** Saves the switches in `body` (booleans only, known keys only) and returns every switch. */
export async function updateCustomizationSettings(body = {}, adminUser = null) {
    const byKey = new Map(CUSTOMIZATION_TOGGLES.map((t) => [t.key, t]));
    const updates = [];
    for (const [key, value] of Object.entries(body || {})) {
        if (!byKey.has(key)) continue;
        if (typeof value !== 'boolean') throw new ValidationError(`${key} must be a boolean`);
        updates.push({ key, value, description: byKey.get(key).description });
    }
    if (updates.length === 0) {
        throw new ValidationError(`No valid customization keys provided. Allowed: ${[...byKey.keys()].join(', ')}`);
    }

    await Promise.all(
        updates.map((u) =>
            FoodSystemConfig.findOneAndUpdate(
                { key: u.key },
                {
                    $set: {
                        key: u.key,
                        value: u.value,
                        description: u.description,
                        updatedBy: { role: adminUser?.role || 'ADMIN', adminId: adminUser?.userId || adminUser?._id, at: new Date() }
                    }
                },
                { upsert: true, new: true }
            )
        )
    );
    invalidateModuleAccessCache();
    return loadCustomizationSettings();
}

/** What the zone view of the admin page needs: effective values, platform values and the overrides. */
export async function getZoneCustomizationSettings(zoneId) {
    const id = mongoose.Types.ObjectId.isValid(String(zoneId || '')) ? String(zoneId) : null;
    const [defaults, zoneDocs] = await Promise.all([loadCustomizationSettings(), FoodZoneCustomizationSettings.find({}).lean()]);
    const overrides = zoneOverridesOf(zoneDocs.find((doc) => String(doc.zoneId) === id));

    return {
        zoneId: id,
        zoneKeys: ZONE_CUSTOMIZATION_KEYS,
        defaults,
        settings: { ...defaults, ...overrides },
        overridden: Object.fromEntries(ZONE_CUSTOMIZATION_KEYS.map((key) => [key, key in overrides])),
        zonesWithOverrides: zoneDocs.filter((doc) => Object.keys(zoneOverridesOf(doc)).length > 0).map((doc) => String(doc.zoneId))
    };
}

/** Sets (true / false) or clears (null, follow the platform) payment switches for one zone. */
export async function updateZoneCustomizationSettings(body = {}, adminUser = null) {
    const id = String(body.zoneId || '');
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('A valid zoneId is required');
    if (!(await FoodZone.exists({ _id: id }))) throw new ValidationError('Zone not found');

    const provided = ZONE_CUSTOMIZATION_KEYS.filter((key) => body[key] !== undefined);
    if (provided.length === 0) {
        throw new ValidationError(`Provide at least one of: ${ZONE_CUSTOMIZATION_KEYS.join(', ')}`);
    }
    const $set = { updatedBy: { role: adminUser?.role || 'ADMIN', adminId: adminUser?.userId || adminUser?._id, at: new Date() } };
    const $unset = {};
    for (const key of provided) {
        if (body[key] === null) $unset[`overrides.${key}`] = '';
        else if (typeof body[key] === 'boolean') $set[`overrides.${key}`] = body[key];
        else throw new ValidationError(`${key} must be true, false or null (follow the platform)`);
    }

    await FoodZoneCustomizationSettings.updateOne(
        { zoneId: id },
        { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
        { upsert: true }
    );
    return getZoneCustomizationSettings(id);
}
