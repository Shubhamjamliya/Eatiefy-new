import mongoose from 'mongoose';

/*
 * One zone's own rider cash limit, minimum withdrawal and emergency numbers.
 * A value left null follows the platform default (FoodDeliveryCashLimit /
 * FoodDeliveryEmergencyHelp), so a zone without a record behaves like it.
 */
const zoneDeliverySettingsSchema = new mongoose.Schema(
    {
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone', required: true, unique: true },
        deliveryCashLimit: { type: Number, min: 0, default: null },
        deliveryWithdrawalLimit: { type: Number, min: 0, default: null },
        medicalEmergency: { type: String, trim: true, default: null },
        accidentHelpline: { type: String, trim: true, default: null },
        contactPolice: { type: String, trim: true, default: null },
        insurance: { type: String, trim: true, default: null },
        teamLeader: { type: String, trim: true, default: null }
    },
    { collection: 'food_zone_delivery_settings', timestamps: true }
);

export const FoodZoneDeliverySettings = mongoose.model('FoodZoneDeliverySettings', zoneDeliverySettingsSchema);
