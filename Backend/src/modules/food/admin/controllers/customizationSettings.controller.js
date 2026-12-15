import { loadCustomizationSettings, updateCustomizationSettings } from '../services/customizationSettings.service.js';

export async function getCustomizationSettings(req, res, next) {
    try {
        res.json({ success: true, data: await loadCustomizationSettings() });
    } catch (error) {
        next(error);
    }
}

export async function patchCustomizationSettings(req, res, next) {
    try {
        res.json({ success: true, data: await updateCustomizationSettings(req.body ?? {}, req.user) });
    } catch (error) {
        next(error);
    }
}
