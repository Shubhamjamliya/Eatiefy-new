import mongoose from 'mongoose';

/**
 * Payment switches a zone sets differently from the platform. `overrides` holds only the keys the
 * zone changes; every other switch follows the platform value, so a zone with no document behaves
 * exactly like the platform.
 */
const zoneCustomizationSettingsSchema = new mongoose.Schema(
    {
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone', required: true, unique: true },
        overrides: { type: mongoose.Schema.Types.Mixed, default: {} },
        updatedBy: { role: String, adminId: mongoose.Schema.Types.ObjectId, at: Date }
    },
    { collection: 'food_zone_customization_settings', timestamps: true, minimize: false }
);

export const FoodZoneCustomizationSettings = mongoose.model('FoodZoneCustomizationSettings', zoneCustomizationSettingsSchema);
