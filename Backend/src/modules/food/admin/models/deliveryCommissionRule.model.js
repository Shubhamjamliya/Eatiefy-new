import mongoose from 'mongoose';

const deliveryCommissionRuleSchema = new mongoose.Schema(
    {
        // The zone these slabs pay for. Each zone is its own set of slabs.
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone' },
        name: { type: String, trim: true, default: '' },
        minDistance: { type: Number, required: true, min: 0 },
        maxDistance: { type: Number, default: null },
        commissionPerKm: { type: Number, required: true, min: 0 },
        basePayout: { type: Number, required: true, min: 0 },
        status: { type: Boolean, default: true, index: true }
    },
    { collection: 'payment_delivery_commission_rules', timestamps: true }
);

deliveryCommissionRuleSchema.index({ createdAt: -1 });
deliveryCommissionRuleSchema.index({ zoneId: 1, status: 1 });

export const FoodDeliveryCommissionRule = mongoose.model('FoodDeliveryCommissionRule', deliveryCommissionRuleSchema);

