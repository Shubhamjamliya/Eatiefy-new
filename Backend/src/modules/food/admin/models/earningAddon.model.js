import mongoose from 'mongoose';

const earningAddonSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true, index: true },
        description: { type: String, trim: true, default: '' },
        requiredOrders: { type: Number, required: true, min: 1 },
        earningAmount: { type: Number, required: true, min: 0 },
        startDate: { type: Date, required: true, index: true },
        endDate: { type: Date, required: true, index: true },
        maxRedemptions: { type: Number, min: 1, default: null },
        currentRedemptions: { type: Number, default: 0 },
        status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
        // Riders of this zone only; null = every zone.
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone', default: null, index: true }
    },
    { collection: 'food_earning_addons', timestamps: true }
);

earningAddonSchema.index({ status: 1, startDate: 1, endDate: 1 });

export const FoodEarningAddon = mongoose.model('FoodEarningAddon', earningAddonSchema);

// startDate/endDate are saved as UTC midnight of the chosen calendar day. An offer runs for whole days
// of India time: from 00:00 on the start day to 23:59:59.999 on the end day.
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;
const calendarDay = (date) => new Date(date).toISOString().slice(0, 10);
const istDayStart = (date) => new Date(`${calendarDay(date)}T00:00:00.000+05:30`);

export const offerWindow = (offer) => ({
    from: istDayStart(offer.startDate),
    to: new Date(istDayStart(offer.endDate).getTime() + DAY_MS - 1)
});

/** The India calendar day of `at`, in the saved form: offers running then have startDate <= it <= endDate. */
export const offerDay = (at = new Date()) =>
    new Date(`${calendarDay(new Date(at).getTime() + IST_OFFSET_MS)}T00:00:00.000Z`);

