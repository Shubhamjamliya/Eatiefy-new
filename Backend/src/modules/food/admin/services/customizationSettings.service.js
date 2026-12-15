import { FoodSystemConfig } from '../models/systemConfig.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import {
    CUSTOMIZATION_TOGGLES,
    invalidateModuleAccessCache,
    loadCustomizationSettings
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
