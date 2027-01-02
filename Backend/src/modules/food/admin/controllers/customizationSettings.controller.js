import mongoose from 'mongoose';
import {
    loadCustomizationSettings,
    updateCustomizationSettings,
    getZoneCustomizationSettings,
    updateZoneCustomizationSettings
} from '../services/customizationSettings.service.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';

export async function getCustomizationSettings(req, res, next) {
    try {
        // A checkout asks for one restaurant (or zone) so that zone's payment switches apply.
        const { zoneId, restaurantId } = req.query || {};
        const restaurant =
            restaurantId && mongoose.Types.ObjectId.isValid(String(restaurantId))
                ? await FoodRestaurant.findById(String(restaurantId)).select('zoneId').lean()
                : null;
        res.json({ success: true, data: await loadCustomizationSettings({ zoneId: restaurant?.zoneId || zoneId }) });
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

export async function getZoneCustomization(req, res, next) {
    try {
        res.json({ success: true, data: await getZoneCustomizationSettings(req.query?.zoneId) });
    } catch (error) {
        next(error);
    }
}

export async function patchZoneCustomization(req, res, next) {
    try {
        res.json({ success: true, data: await updateZoneCustomizationSettings(req.body ?? {}, req.user) });
    } catch (error) {
        next(error);
    }
}
