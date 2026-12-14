// Seeds the "Eatiefy Kitchen" restaurant (owner phone 9999988888) in the J&K zone (Jammu).
// Creates or updates the restaurant, its outlet timings and its menu items. Never deletes anything.
// Safe to re-run: existing items (matched by restaurant + name) are updated, not duplicated.
//
//   node scripts/seed-eatiefy-kitchen-jammu.js           -> dry run, prints the plan only
//   node scripts/seed-eatiefy-kitchen-jammu.js --apply   -> writes to the database in .env (MONGODB_URI)

import { connectDB, disconnectDB } from '../src/config/db.js';
import { FoodRestaurant } from '../src/modules/food/restaurant/models/restaurant.model.js';
import { FoodRestaurantOutletTimings } from '../src/modules/food/restaurant/models/outletTimings.model.js';
import { FoodCategory } from '../src/modules/food/admin/models/category.model.js';
import { FoodItem } from '../src/modules/food/admin/models/food.model.js';
import { FoodZone } from '../src/modules/food/admin/models/zone.model.js';

const APPLY = process.argv.includes('--apply');

const PHONE = '9999988888';
const ZONE_NAME = /^j\s*&\s*k/i;
const OPEN = '10:00';
const CLOSE = '23:00';

const LAT = 32.7095; // Gandhi Nagar, Jammu
const LNG = 74.8605;
const ADDRESS_LINE1 = 'Shop No. 12, Gandhi Nagar Main Road';
const AREA = 'Gandhi Nagar';
const CITY = 'Jammu';
const STATE = 'Jammu and Kashmir';
const PINCODE = '180004';
const LANDMARK = 'Near Apsara Road';
const FULL_ADDRESS = `${ADDRESS_LINE1}, ${AREA}, ${CITY}, ${STATE} ${PINCODE}`;

const img = (id, w = 600) => `https://images.unsplash.com/photo-${id}?w=${w}&q=80`;

// Global (admin) categories already in the database; created only if missing.
const CATEGORIES = {
    'North Indian': { image: img('1546833999-b9f581a1996d', 400), foodTypeScope: 'Both' },
    Biryani: { image: img('1563379091339-03b21ab4a4f8', 400), foodTypeScope: 'Both' },
    Chinese: { image: img('1585032226651-759b368d7246', 400), foodTypeScope: 'Both' },
    'Fast Food': { image: img('1568901346375-23c9450c58cd', 400), foodTypeScope: 'Both' },
    Beverages: { image: img('1517256064527-09c73fc73e38', 400), foodTypeScope: 'Both' },
    Desserts: { image: img('1587314168485-3236d6710814', 400), foodTypeScope: 'Veg' },
};

// Each image was checked by eye to match the dish.
const MENU = [
    // North Indian + Tandoor
    { name: 'Kashmiri Mutton Rogan Josh', category: 'North Indian', foodType: 'Non-Veg', price: 399, prep: '30-35 mins', recommended: true,
      image: '1596797038530-2c107229654b', description: 'Signature Kashmiri curry of tender mutton slow-cooked with ratan jot, fennel and dry ginger. A Jammu favourite.' },
    { name: 'Butter Chicken', category: 'North Indian', foodType: 'Non-Veg', price: 329, prep: '25-30 mins', recommended: true,
      variants: [{ name: 'Half', price: 199 }, { name: 'Full', price: 329 }],
      image: '1565557623262-b51c2513a641', description: 'Tandoor-roasted chicken simmered in a smooth tomato, butter and cream makhani gravy.' },
    { name: 'Chicken Tikka Masala', category: 'North Indian', foodType: 'Non-Veg', price: 319, prep: '25-30 mins',
      image: '1603894584373-5ac82b2ae398', description: 'Charred chicken tikka tossed in a rich, spiced onion-tomato masala.' },
    { name: 'Tandoori Chicken', category: 'North Indian', foodType: 'Non-Veg', price: 449, prep: '30-35 mins', recommended: true,
      variants: [{ name: 'Half', price: 249 }, { name: 'Full', price: 449 }],
      image: '1626074353765-517a681e40be', description: 'Bone-in chicken marinated overnight in yoghurt and Kashmiri chilli, roasted in a clay oven.' },
    { name: 'Chicken Malai Tikka', category: 'North Indian', foodType: 'Non-Veg', price: 289, prep: '20-25 mins',
      image: '1599487488170-d11ec9c172f0', description: 'Boneless chicken in a creamy cheese and cardamom marinade, grilled on skewers. 8 pieces.' },
    { name: 'Paneer Tikka', category: 'North Indian', foodType: 'Veg', price: 239, prep: '20-25 mins', recommended: true,
      image: '1567188040759-fb8a883dc6d8', description: 'Cottage cheese, capsicum and onion marinated in spiced hung curd, char-grilled in the tandoor.' },
    { name: 'Paneer Butter Masala', category: 'North Indian', foodType: 'Veg', price: 249, prep: '20-25 mins', recommended: true,
      image: '1631452180519-c014fe946bc7', description: 'Soft paneer cubes in a velvety tomato and cashew gravy finished with butter and cream.' },
    { name: 'Kadhai Paneer', category: 'North Indian', foodType: 'Veg', price: 259, prep: '20-25 mins',
      image: '1588166524941-3bf61a9c41db', description: 'Paneer and bell peppers cooked with freshly ground kadhai masala.' },
    { name: 'Eatiefy Special Veg Thali', category: 'North Indian', foodType: 'Veg', price: 219, prep: '20-25 mins',
      image: '1546833999-b9f581a1996d', description: 'Dal makhani, seasonal sabzi, paneer curry, jeera rice, 2 butter rotis, salad and raita.' },

    // Biryani
    { name: 'Chicken Dum Biryani', category: 'Biryani', foodType: 'Non-Veg', price: 299, prep: '25-30 mins', recommended: true,
      variants: [{ name: 'Half', price: 189 }, { name: 'Full', price: 299 }],
      image: '1589302168068-964664d93dc0', description: 'Long-grain basmati layered with marinated chicken, saffron and fried onions, sealed and slow-cooked on dum. Served with raita.' },
    { name: 'Mutton Dum Biryani', category: 'Biryani', foodType: 'Non-Veg', price: 379, prep: '30-35 mins',
      variants: [{ name: 'Half', price: 239 }, { name: 'Full', price: 379 }],
      image: '1633945274405-b6c8069047b0', description: 'Tender mutton and aromatic basmati cooked together on dum with whole spices. Served with raita.' },
    { name: 'Veg Dum Biryani', category: 'Biryani', foodType: 'Veg', price: 219, prep: '20-25 mins',
      variants: [{ name: 'Half', price: 149 }, { name: 'Full', price: 219 }],
      image: '1563379091339-03b21ab4a4f8', description: 'Fragrant basmati with garden vegetables, mint and saffron, slow-cooked on dum. Served with raita.' },

    // Chinese
    { name: 'Veg Hakka Noodles', category: 'Chinese', foodType: 'Veg', price: 169, prep: '15-20 mins', recommended: true,
      image: '1585032226651-759b368d7246', description: 'Wok-tossed noodles with cabbage, carrot, capsicum and spring onion.' },
    { name: 'Chicken Hakka Noodles', category: 'Chinese', foodType: 'Non-Veg', price: 199, prep: '15-20 mins',
      image: '1612929633738-8fe44f7ec841', description: 'Hakka noodles stir-fried with shredded chicken, vegetables and a dash of soy.' },
    { name: 'Veg Fried Rice', category: 'Chinese', foodType: 'Veg', price: 159, prep: '15-20 mins',
      image: '1603133872878-684f208fb84b', description: 'Fluffy rice tossed on high flame with finely chopped vegetables and spring onion.' },
    { name: 'Veg Steamed Momos', category: 'Chinese', foodType: 'Veg', price: 119, prep: '15-20 mins', recommended: true,
      variants: [{ name: '6 Pcs', price: 119 }, { name: '10 Pcs', price: 179 }],
      image: '1534422298391-e4f8c172dddb', description: 'Thin-skinned dumplings stuffed with spiced vegetables, served with fiery red chutney.' },

    // Fast Food
    { name: 'Chicken Cheese Burger', category: 'Fast Food', foodType: 'Non-Veg', price: 169, prep: '15-20 mins',
      image: '1568901346375-23c9450c58cd', description: 'Juicy grilled chicken patty, cheddar slice, lettuce, onion, tomato and house sauce in a toasted bun.' },
    { name: 'Paneer Tikka Roll', category: 'Fast Food', foodType: 'Veg', price: 139, prep: '10-15 mins',
      image: '1626700051175-6818013e1d4f', description: 'Smoky paneer tikka and onions wrapped in a flaky paratha with mint chutney.' },
    { name: 'Peri Peri Fries', category: 'Fast Food', foodType: 'Veg', price: 109, prep: '10-15 mins',
      image: '1576107232684-1279f390859f', description: 'Crispy golden fries tossed in tangy peri peri seasoning.' },
    { name: 'Punjabi Samosa (2 Pcs)', category: 'Fast Food', foodType: 'Veg', price: 49, prep: '10-15 mins',
      image: '1601050690597-df0568f70950', description: 'Crisp pastry filled with spiced potato and peas, served with green and tamarind chutney.' },

    // Beverages
    { name: 'Virgin Mint Mojito', category: 'Beverages', foodType: 'Veg', price: 109, prep: '5-10 mins',
      image: '1551538827-9c037cb4f32a', description: 'Fresh mint, lime and soda over crushed ice.' },
    { name: 'Chocolate Thick Shake', category: 'Beverages', foodType: 'Veg', price: 149, prep: '5-10 mins', recommended: true,
      image: '1563805042-7684c019e1cb', description: 'Thick chocolate shake blended with ice cream and topped with whipped cream.' },
    { name: 'Hot Cappuccino', category: 'Beverages', foodType: 'Veg', price: 99, prep: '5-10 mins',
      image: '1517256064527-09c73fc73e38', description: 'Freshly brewed espresso with steamed milk and a thick layer of foam.' },

    // Desserts
    { name: 'Walnut Chocolate Brownie', category: 'Desserts', foodType: 'Veg', price: 129, prep: '5-10 mins',
      image: '1606313564200-e75d5e30476c', description: 'Fudgy dark chocolate brownie loaded with walnuts.' },
    { name: 'Strawberry Cream Crepes', category: 'Desserts', foodType: 'Veg', price: 159, prep: '10-15 mins',
      image: '1587314168485-3236d6710814', description: 'Soft crepes rolled with fresh cream and topped with strawberries.' },
];

const pointInPolygon = (lat, lng, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [yi, xi] = [poly[i].latitude, poly[i].longitude];
        const [yj, xj] = [poly[j].latitude, poly[j].longitude];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
};

async function run() {
    await connectDB();
    console.log(APPLY ? '\n*** APPLY MODE: writing to database ***\n' : '\n--- DRY RUN: nothing will be written (pass --apply) ---\n');

    const zone = await FoodZone.findOne({ name: ZONE_NAME });
    if (!zone) throw new Error('J&K zone not found');
    if (Array.isArray(zone.coordinates) && zone.coordinates.length >= 3 && !pointInPolygon(LAT, LNG, zone.coordinates)) {
        throw new Error(`Location ${LAT},${LNG} is outside zone "${zone.name}" polygon`);
    }
    console.log(`Zone: ${zone.name} (${zone._id}); location is inside the zone polygon`);

    const existing = await FoodRestaurant.findOne({
        $or: [{ ownerPhone: PHONE }, { ownerPhoneDigits: PHONE }, { ownerPhoneLast10: PHONE }, { primaryContactNumber: PHONE }],
    });
    const nameClash = await FoodRestaurant.findOne({ restaurantNameNormalized: 'eatiefy kitchen', ...(existing ? { _id: { $ne: existing._id } } : {}) }).lean();
    if (nameClash) console.log(`NOTE: another restaurant already uses the name "Eatiefy Kitchen": ${nameClash._id} (${nameClash.ownerPhone})`);

    const payload = {
        restaurantName: 'Eatiefy Kitchen',
        restaurantNameNormalized: 'eatiefy kitchen',
        ownerName: 'Eatiefy Partner',
        ownerPhone: PHONE,
        ownerPhoneDigits: PHONE,
        ownerPhoneLast10: PHONE,
        primaryContactNumber: PHONE,
        pureVegRestaurant: false,
        addressLine1: ADDRESS_LINE1,
        area: AREA,
        city: CITY,
        state: STATE,
        pincode: PINCODE,
        landmark: LANDMARK,
        location: {
            type: 'Point',
            coordinates: [LNG, LAT],
            latitude: LAT,
            longitude: LNG,
            formattedAddress: FULL_ADDRESS,
            address: FULL_ADDRESS,
            addressLine1: ADDRESS_LINE1,
            area: AREA,
            city: CITY,
            state: STATE,
            pincode: PINCODE,
            landmark: LANDMARK,
        },
        zoneId: zone._id,
        cuisines: ['North Indian', 'Tandoor', 'Biryani', 'Chinese', 'Fast Food', 'Beverages', 'Desserts'],
        openingTime: OPEN,
        closingTime: CLOSE,
        openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        isAcceptingOrders: true,
        estimatedDeliveryTime: '25-30 min',
        estimatedDeliveryTimeMinutes: 25,
        featuredDish: 'Kashmiri Mutton Rogan Josh',
        featuredPrice: 399,
        profileImage: img('1517248135467-4c7edcad34c4', 500),
        coverImages: [img('1555396273-367ea4eb4db5', 1200), img('1514933651103-005eec06c04b', 1200)],
        menuImages: [],
        diningSettings: { isEnabled: false, maxGuests: 6, diningType: ['family-dining'] },
        status: 'approved',
        approvedAt: existing?.approvedAt || new Date(),
        isBanned: false,
    };

    console.log(`Restaurant: ${existing ? `UPDATE ${existing._id}` : 'CREATE new'} -> "${payload.restaurantName}", ${FULL_ADDRESS}, ${OPEN}-${CLOSE} all days`);

    let restaurant = existing;
    if (APPLY) {
        if (restaurant) {
            Object.assign(restaurant, payload);
            await restaurant.save();
        } else {
            restaurant = await FoodRestaurant.create(payload);
        }
        const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        await FoodRestaurantOutletTimings.findOneAndUpdate(
            { restaurantId: restaurant._id },
            { $set: { timings: days.map((day) => ({ day, isOpen: true, openingTime: OPEN, closingTime: CLOSE })) } },
            { upsert: true, new: true },
        );
    }

    const categoryIds = {};
    for (const [name, data] of Object.entries(CATEGORIES)) {
        let cat = await FoodCategory.findOne({ name: new RegExp(`^${name}$`, 'i'), restaurantId: { $exists: false } });
        if (!cat) {
            console.log(`Category: CREATE "${name}"`);
            if (APPLY) cat = await FoodCategory.create({ name, ...data, isActive: true, isApproved: true });
        } else {
            console.log(`Category: use existing "${cat.name}" (${cat._id})`);
        }
        categoryIds[name] = cat?._id;
    }

    let created = 0;
    let updated = 0;
    for (const item of MENU) {
        const prev = restaurant ? await FoodItem.findOne({ restaurantId: restaurant._id, name: item.name }) : null;
        const doc = {
            restaurantId: restaurant?._id,
            categoryId: categoryIds[item.category],
            categoryName: item.category,
            name: item.name,
            description: item.description,
            price: item.price,
            variants: item.variants || [],
            image: img(item.image),
            foodType: item.foodType,
            isAvailable: true,
            isRecommended: Boolean(item.recommended),
            preparationTime: item.prep,
            approvalStatus: 'approved',
            approvedAt: prev?.approvedAt || new Date(),
            requestedAt: prev?.requestedAt || new Date(),
        };
        const v = item.variants ? ` [${item.variants.map((x) => `${x.name} ₹${x.price}`).join(', ')}]` : '';
        console.log(`  ${prev ? 'UPDATE' : 'CREATE'}  ${item.category.padEnd(12)} ${item.foodType.padEnd(7)} ₹${String(item.price).padEnd(4)} ${item.name}${v}`);
        if (APPLY) {
            if (prev) {
                Object.assign(prev, doc);
                await prev.save();
                updated++;
            } else {
                await FoodItem.create(doc);
                created++;
            }
        }
    }

    if (APPLY) {
        const total = await FoodItem.countDocuments({ restaurantId: restaurant._id });
        console.log(`\nDone. Restaurant ${restaurant._id}; items created ${created}, updated ${updated}, total items ${total}.`);
    } else {
        console.log(`\nDry run complete: ${MENU.length} menu items planned.`);
    }
    await disconnectDB();
}

run().then(() => process.exit(0)).catch(async (err) => {
    console.error('Seed failed:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
});
