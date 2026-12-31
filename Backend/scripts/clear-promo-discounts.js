/**
 * Creating a restaurant promo code used to set that restaurant's menu-wide discount, so every dish
 * was sold at the coupon's percentage without the coupon being entered. That no longer happens;
 * this clears the values it left behind.
 *
 * Only a discount that equals one of the same restaurant's percentage promo codes is cleared.
 * A discount an admin set to some other value is left alone.
 *
 *   node scripts/clear-promo-discounts.js            (dry run: lists what would change)
 *   node scripts/clear-promo-discounts.js --apply    (writes)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

export async function clearPromoDiscounts(db, { apply = false, log = console.log } = {}) {
    const restaurants = db.collection('food_restaurants');
    const promos = await db.collection('promocodes').find({ discountType: 'PERCENTAGE' }).toArray();

    const percentagesByRestaurant = new Map();
    for (const promo of promos) {
        const key = String(promo.restaurantId);
        if (!percentagesByRestaurant.has(key)) percentagesByRestaurant.set(key, new Set());
        percentagesByRestaurant.get(key).add(Number(promo.discountValue));
    }

    let cleared = 0;
    for (const restaurant of await restaurants.find({ discount: { $gt: 0 } }).toArray()) {
        const fromPromo = percentagesByRestaurant.get(String(restaurant._id))?.has(Number(restaurant.discount));
        const label = `${restaurant.restaurantName || restaurant._id}: ${restaurant.discount}%`;
        if (!fromPromo) {
            log(`keep   ${label} (does not match a promo code)`);
            continue;
        }
        if (apply) await restaurants.updateOne({ _id: restaurant._id }, { $set: { discount: 0 } });
        cleared += 1;
        log(`${apply ? 'cleared ' : 'would clear'} ${label}`);
    }
    return cleared;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const { default: dotenv } = await import('dotenv');
    dotenv.config();
    const uri = String(process.env.MONGODB_URI || process.env.MONGO_URI || '').trim();
    if (!uri) throw new Error('MONGODB_URI is missing');
    const apply = process.argv.includes('--apply');
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
    const count = await clearPromoDiscounts(mongoose.connection.db, { apply });
    console.log(apply ? `${count} discount(s) cleared.` : `${count} discount(s) to clear. Nothing was written; use --apply.`);
    await mongoose.disconnect();
}
