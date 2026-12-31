/**
 * Price markup, end to end, with the five rules of the previous Eatiefy.
 * Runs against an IN-MEMORY MongoDB replica set and never touches a real database or the network.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

// A stand-in for socket-server.js, so the events really sent to restaurants can be read.
const emitted = [];
const socketStub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
        try { emitted.push(JSON.parse(body)); } catch { /* not an emit */ }
        res.setHeader('content-type', 'application/json');
        res.end('{"ok":true}');
    });
});
await new Promise((resolve) => socketStub.listen(0, '127.0.0.1', resolve));

process.env.NODE_ENV = 'test';
process.env.REDIS_ENABLED = 'false';
process.env.SOCKET_PORT = String(socketStub.address().port);
process.env.JWT_ACCESS_SECRET = 'test-secret';
process.env.GOOGLE_MAPS_API_KEY = '';
process.env.VITE_GOOGLE_MAPS_API_KEY = '';

let replSet = null;
let skipReason = '';
try {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch {
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };
// Background jobs call connectDB(): give them the throwaway database, never the one in .env.
process.env.MONGODB_URI = replSet ? replSet.getUri('price_markup_test') : 'mongodb://127.0.0.1:1/none';

const id = (hex) => new mongoose.Types.ObjectId(hex);
const ZONE = { indore: id('6abb4a26e4a43c6ddce8db99'), ratlam: id('6ab8d3d8dd39064be19cc5f2'), other: id() };
const R = {
    kashuu: id('6afd9c6c97f974e783a103ff'), // 10% restaurant rule, 10% commission
    blabla: id('6abb69a6e4a43c6ddce8ff92'), // one dish with a fixed rule, else the Indore 15%
    offers: id(), ratlam: id(), plain: id(),
};
const D = {
    pizza: id(), swish: id('6abb6d14e4a43c6ddce90648'), thali: id(), plate: id(), flat: id(), dosa: id(), roll: id(),
};
const EXTRA = id();
const HALF = id();
const FULL = id();
const ADDON = id();
const USER = id();

let orderService, menu, foods, addons, restaurants, visibility, helpers, markups, earnings, copy;
let dashboard, finance, money, signAccessToken, FoodOrder, FoodTransaction, FoodPricingRule, api, apiUrl;

const address = {
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [75.8577, 22.7396] },
};

const round2 = (n) => Math.round(n * 100) / 100;

async function place(restaurantId, items) {
    const dto = { restaurantId: String(restaurantId), items };
    const { pricing } = await orderService.calculateOrder(String(USER), { ...dto, deliveryAddress: address });
    const { order } = await orderService.createOrder(String(USER), { ...dto, address, paymentMethod: 'cash', pricing });
    const stored = await FoodOrder.findById(order._id).lean();
    const ledger = await FoodTransaction.findOne({ orderId: stored._id }).lean();
    return { stored, ledger, response: order };
}

const line = (itemId, price, more = {}) => ({ itemId: String(itemId), name: 'Dish', price, quantity: 1, ...more });

async function menuPrices(restaurantId, read = menu.getPublicApprovedRestaurantMenu) {
    const { sections } = await read(String(restaurantId));
    return new Map(sections.flatMap((s) => s.items).map((i) => [String(i._id), i]));
}

before(async () => {
    if (!replSet) return;
    await mongoose.connect(process.env.MONGODB_URI);
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    const { default: app } = await import('../src/app.js');
    orderService = await import('../src/modules/food/orders/services/order.service.js');
    menu = await import('../src/modules/food/restaurant/services/restaurantMenu.service.js');
    foods = await import('../src/modules/food/restaurant/services/restaurantFood.service.js');
    addons = await import('../src/modules/food/restaurant/services/publicAddons.service.js');
    restaurants = await import('../src/modules/food/restaurant/services/restaurant.service.js');
    visibility = await import('../src/modules/food/orders/services/markupVisibility.js');
    helpers = await import('../src/modules/food/orders/services/order.helpers.js');
    markups = await import('../src/modules/food/admin/services/pricingRule.service.js');
    earnings = await import('../src/modules/food/orders/services/orderEarnings.js');
    dashboard = await import('../src/modules/food/restaurant/services/restaurantDashboard.service.js');
    finance = await import('../src/modules/food/restaurant/services/restaurantFinance.service.js');
    money = await import('../src/modules/food/admin/services/restaurantMoney.service.js');
    copy = await import('../scripts/copy-markup-rules.js');
    ({ signAccessToken } = await import('../src/core/auth/token.util.js'));
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodPricingRule } = await import('../src/modules/food/admin/models/foodPricingRule.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    const { FoodRestaurantCommission } = await import('../src/modules/food/admin/models/restaurantCommission.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    // Fee settings as on the live server: 17% global commission, no other restaurant charges.
    await FoodFeeSettings.create({
        deliveryFee: 30, deliveryFeeRanges: [{ min: 0, max: 50, fee: 30 }], freeDeliveryUpTo: 100000,
        platformFee: 0, packagingFee: 0, gstRate: 0, globalRestaurantCommission: 17, applyGlobalTaxes: false, isActive: true,
    });
    await FoodRestaurantCommission.create({ restaurantId: R.kashuu, defaultCommission: { type: 'percentage', value: 10 }, status: true });

    const db = mongoose.connection.db;
    await db.collection('food_zones').insertMany([
        { _id: ZONE.indore, name: 'Indore City' }, { _id: ZONE.ratlam, name: 'Ratlam' }, { _id: ZONE.other, name: 'Elsewhere' },
    ]);
    const restaurant = (_id, name, zoneId, more = {}) => ({
        _id, restaurantName: name, status: 'approved', isAcceptingOrders: true, zoneId,
        location: { type: 'Point', coordinates: [75.8577, 22.7196] }, ...more,
    });
    await db.collection('food_restaurants').insertMany([
        restaurant(R.kashuu, "Kashuu's Kitchen", ZONE.indore),
        restaurant(R.blabla, 'Bla Blu Ble', ZONE.indore),
        restaurant(R.offers, 'Offer House', ZONE.indore, { discount: 10, itemDiscounts: [{ itemId: String(D.flat), discountType: 'FLAT', discountValue: 40 }] }),
        restaurant(R.ratlam, 'Ratlam Cafe', ZONE.ratlam),
        restaurant(R.plain, 'Plain Place', ZONE.other),
    ]);
    const dish = (_id, restaurantId, name, price, more = {}) => ({
        _id, restaurantId, name, price, approvalStatus: 'approved', isAvailable: true, createdAt: new Date(), ...more,
    });
    await db.collection('food_items').insertMany([
        dish(D.pizza, R.kashuu, 'Paneer Pizza', 349),
        dish(D.swish, R.blabla, 'Swish Roll with Ice cream', 199),
        dish(D.thali, R.blabla, 'Thali', 100, {
            variants: [{ _id: HALF, name: 'Half', price: 100 }, { _id: FULL, name: 'Full', price: 180 }],
            extras: [{ _id: EXTRA, name: 'Cheese', price: 20, isAvailable: true }],
        }),
        dish(D.plate, R.offers, 'Plate', 200),
        dish(D.flat, R.offers, 'Flat offer plate', 200),
        dish(D.dosa, R.ratlam, 'Dosa', 250),
        dish(D.roll, R.plain, 'Roll', 100),
    ]);
    const published = { name: 'Extra dip', price: 30 };
    await mongoose.model('FoodAddon').collection.insertOne({
        _id: ADDON, restaurantId: R.blabla, draft: published, published, approvalStatus: 'approved', isAvailable: true,
    });
    // Orders are only accepted while a delivery partner is online nearby.
    await mongoose.model('FoodDeliveryPartner').collection.insertOne({
        _id: id(), name: 'Rider', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
        zoneId: ZONE.indore, lastLat: 22.7196, lastLng: 75.8577,
    });
    await mongoose.model('FoodUser').collection.insertOne({
        _id: USER, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });

    api = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => api.once('listening', resolve));
    apiUrl = `http://127.0.0.1:${api.address().port}/api/v1/food`;
});

after(async () => {
    socketStub.closeAllConnections();
    socketStub.close();
    api?.closeAllConnections();
    api?.close();
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
    setTimeout(() => process.exit(process.exitCode || 0), 1000).unref();
});

test('with no rules, prices and stored orders are exactly as before', opts, async () => {
    assert.equal((await menuPrices(R.kashuu)).get(String(D.pizza)).price, 349);
    const { stored, ledger, response } = await place(R.kashuu, [line(D.pizza, 349)]);
    assert.equal(stored.pricing.subtotal, 349);
    assert.equal(stored.pricing.restaurantCommission, 34.9);
    assert.equal(ledger.amounts.restaurantShare, 314.1);
    for (const object of [stored.pricing, ledger.pricing]) {
        assert.equal('markupTotal' in object, false);
        assert.equal('baseSubtotal' in object, false);
    }
    assert.equal('markupAmount' in stored.items[0], false);
    assert.equal('basePrice' in stored.items[0], false);
    const body = { order: response };
    assert.equal(visibility.hideMarkup(body, 'RESTAURANT'), body, 'payload is passed through untouched');
    await FoodOrder.deleteMany({});
    await FoodTransaction.deleteMany({});
});

test('copy script: preview writes nothing, then adds the five old rules exactly once', opts, async () => {
    const db = mongoose.connection.db;
    const log = [];
    assert.equal(await copy.copyMarkupRules(db, { log: (m) => log.push(m) }), 5);
    assert.equal(await FoodPricingRule.countDocuments(), 0);

    log.length = 0;
    assert.equal(await copy.copyMarkupRules(db, { apply: true, log: (m) => log.push(m) }), 5);
    assert.equal(await copy.copyMarkupRules(db, { apply: true, log: () => {} }), 0);
    assert.equal(await FoodPricingRule.countDocuments(), 5);
    assert.equal(log.filter((m) => m.includes('no longer exists')).length, 1, 'the rule for the deleted restaurant is reported');
});

test('customers see marked-up prices; the restaurant menu keeps its own', opts, async () => {
    assert.equal((await menuPrices(R.kashuu)).get(String(D.pizza)).price, 383.9, 'restaurant rule 10% beats zone 15%');
    const blabla = await menuPrices(R.blabla);
    assert.equal(blabla.get(String(D.swish)).price, 204, 'dish rule +5 beats zone 15%');
    const thali = blabla.get(String(D.thali));
    assert.deepEqual(thali.variants.map((v) => v.price), [115, 207]);
    assert.equal(thali.extras[0].price, 23);
    assert.equal((await menuPrices(R.ratlam)).get(String(D.dosa)).price, 280, 'Ratlam 12%');
    assert.equal((await menuPrices(R.plain)).get(String(D.roll)).price, 100, 'no rule in that zone');

    const own = await menuPrices(R.blabla, menu.getRestaurantMenu);
    assert.equal(own.get(String(D.swish)).price, 199);
    assert.deepEqual(own.get(String(D.thali)).variants.map((v) => v.price), [100, 180]);

    assert.equal((await addons.getPublicApprovedRestaurantAddons(String(R.blabla)))[0].price, 34.5);

    const cheap = await foods.listPublicApprovedFoods({ maxPrice: 200 });
    const names = cheap.foods.map((f) => f.name);
    assert.ok(!names.includes('Swish Roll with Ice cream'), '199 is now 204, above the limit');
    assert.equal(cheap.foods.find((f) => f.name === 'Thali').price, 115);

    const listing = await restaurants.listApprovedRestaurants({ zoneId: String(ZONE.indore) });
    const card = listing.restaurants.find((r) => String(r.restaurantId || r._id || r.id) === String(R.kashuu));
    assert.ok(card, `Kashuu not listed: ${JSON.stringify(listing.restaurants.map((r) => Object.keys(r).slice(0, 8)))}`);
    assert.equal(card.previewItems[0].price, 383.9);
});

test('the old menu price is refused once a rule is on', opts, async () => {
    await assert.rejects(place(R.kashuu, [line(D.pizza, 349)]), /have changed/);
});

test("Kashuu's 349 pizza: customer 383.90, restaurant paid on 349, platform keeps 34.90", opts, async () => {
    const { stored, ledger } = await place(R.kashuu, [line(D.pizza, 383.9, { basePrice: 1, markupAmount: 0 })]);
    assert.equal(stored.items[0].price, 383.9);
    assert.equal(stored.items[0].basePrice, 349, 'the split comes from the menu, not from the app');
    assert.equal(stored.items[0].markupAmount, 34.9);
    assert.equal(stored.pricing.subtotal, 383.9);
    assert.equal(stored.pricing.baseSubtotal, 349);
    assert.equal(stored.pricing.markupTotal, 34.9);
    assert.equal(stored.pricing.restaurantCommission, 34.9, '10% of 349, not of 383.90');
    assert.equal(ledger.amounts.restaurantShare, 314.1);
    assert.equal(ledger.pricing.markupTotal, 34.9);
    assert.equal(round2(stored.platformProfit), round2(Math.max(0, stored.pricing.deliveryFee + 34.9 + 34.9 - stored.riderEarning)));

    const split = earnings.splitOrderEarnings(stored, ledger.amounts.restaurantShare);
    assert.equal(round2(split.restaurantShare + split.riderShare + split.adminEarning + split.taxes.total), stored.pricing.total);
    await place(R.blabla, [line(D.swish, 204)]);
});

test('sizes, extras and add-ons are marked up and split line by line', opts, async () => {
    const { stored, ledger } = await place(R.blabla, [
        line(D.thali, 230, { quantity: 2, variantId: String(FULL), extras: [{ extraId: String(EXTRA) }] }),
        line(ADDON, 34.5),
    ]);
    const [thali, dip] = stored.items;
    assert.deepEqual([thali.price, thali.basePrice, thali.markupAmount, thali.variantPrice, thali.baseVariantPrice], [230, 200, 30, 207, 180]);
    assert.deepEqual([thali.extras[0].price, thali.extras[0].basePrice], [23, 20]);
    assert.deepEqual([dip.price, dip.basePrice, dip.markupAmount], [34.5, 30, 4.5]);
    assert.equal(stored.pricing.markupTotal, 64.5);
    assert.equal(stored.pricing.baseSubtotal, 430);
    assert.equal(stored.pricing.restaurantCommission, 73.1, '17% of 430');
    assert.equal(ledger.amounts.restaurantShare, 356.9);
});

test('restaurant discounts keep costing the restaurant what they did before', opts, async () => {
    // 200 is shown as 230. 10% off: customer pays 207, restaurant keeps 200 - 10% = 180.
    const percent = await place(R.offers, [line(D.plate, 207, { originalPrice: 230 })]);
    assert.deepEqual([percent.stored.items[0].basePrice, percent.stored.items[0].markupAmount, percent.stored.items[0].baseOriginalPrice], [180, 27, 200]);
    // Flat 40 off: customer pays 190, restaurant keeps 200 - 40 = 160, the markup stays 30.
    const flat = await place(R.offers, [line(D.flat, 190, { originalPrice: 230 })]);
    assert.deepEqual([flat.stored.items[0].basePrice, flat.stored.items[0].markupAmount], [160, 30]);
});

test('restaurant sees its own figures, rider and customer see the charged ones, without the split', opts, async () => {
    const stored = await FoodOrder.findOne({ 'items.itemId': String(D.thali) }).lean();
    const payload = { order: helpers.normalizeOrderForClient(stored) };

    const forRestaurant = visibility.hideMarkup(payload, 'RESTAURANT').order;
    assert.deepEqual([forRestaurant.items[0].price, forRestaurant.items[0].variantPrice, forRestaurant.items[0].extras[0].price], [200, 180, 20]);
    assert.equal(forRestaurant.items[1].price, 30);
    assert.equal(forRestaurant.pricing.subtotal, 430);
    assert.equal(forRestaurant.pricing.total, round2(stored.pricing.total - 64.5));
    assert.equal(forRestaurant.payment.amountDue, round2(stored.pricing.total - 64.5));
    assert.equal(forRestaurant.restaurantShare, 356.9);
    assert.doesNotMatch(JSON.stringify(forRestaurant), /markup|basePrice|baseSubtotal|platformProfit/i);

    for (const role of ['USER', 'DELIVERY_PARTNER']) {
        const seen = visibility.hideMarkup(payload, role).order;
        assert.equal(seen.items[0].price, 230);
        assert.equal(seen.pricing.total, stored.pricing.total);
        assert.doesNotMatch(JSON.stringify(seen), /markup|basePrice|baseSubtotal|platformProfit/i);
    }
    assert.equal(visibility.hideMarkup(payload, 'ADMIN'), payload);

    const rider = helpers.buildDeliverySocketPayload(stored);
    assert.equal(rider.total, stored.pricing.total);
    assert.doesNotMatch(JSON.stringify(rider), /markup|basePrice|baseSubtotal/i);
    assert.equal(helpers.buildRestaurantOrderCardData(stored).orderTotal, String(round2(stored.pricing.total - 64.5)));
});

test('over HTTP and the socket, the restaurant never receives the markup', opts, async () => {
    const token = signAccessToken({ userId: String(R.kashuu), role: 'RESTAURANT' });
    const res = await fetch(`${apiUrl}/restaurant/orders`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /"price":349/);
    assert.doesNotMatch(text, /383\.9|markup|basePrice|baseSubtotal/);

    await new Promise((resolve) => setTimeout(resolve, 500));
    const events = emitted.filter((e) => e.event === 'new_order' && e.rooms.includes(`restaurant:${R.kashuu}`));
    assert.ok(events.length >= 1, 'new order event was sent');
    const last = JSON.stringify(events.at(-1).payload);
    assert.match(last, /"price":349/);
    assert.doesNotMatch(last, /383\.9|markup|basePrice|baseSubtotal/);
});

test('reports: restaurant totals leave the markup out, admin earnings include it', opts, async () => {
    await FoodOrder.updateMany({ restaurantId: R.kashuu }, { $set: { orderStatus: 'delivered', 'deliveryState.deliveredAt': new Date() } });
    await FoodTransaction.updateMany({ restaurantId: R.kashuu }, { $set: { status: 'captured' } });
    const order = await FoodOrder.findOne({ restaurantId: R.kashuu }).lean();
    const own = round2(order.pricing.total - 34.9);

    const stats = await dashboard.getRestaurantDashboardStats(String(R.kashuu), {});
    assert.equal(stats.kpis.totalRevenue, Math.round(own));
    assert.equal(stats.recentOrders[0].total, own);
    const cycle = (await finance.getRestaurantFinance(String(R.kashuu), {})).currentCycle;
    assert.equal(cycle.orders[0].orderTotal, own);
    assert.equal(cycle.orders[0].payout, 314.1);

    const admin = await money.getAdminEarnings({});
    assert.equal(admin.summary.income.priceMarkup, 34.9);
    assert.equal(admin.summary.income.commission, 34.9);
});

test('admin screen: change, switch off and delete a rule', opts, async () => {
    const price = async () => (await menuPrices(R.ratlam)).get(String(D.dosa)).price;
    const actor = { userId: String(id()), role: 'ADMIN' };

    const saved = await markups.savePriceMarkup({ scope: 'GLOBAL', zoneId: String(ZONE.ratlam), type: 'PERCENTAGE', value: 20 }, actor);
    assert.equal(await price(), 300);
    assert.equal(await FoodPricingRule.countDocuments({ scope: 'GLOBAL', zoneId: ZONE.ratlam }), 1, 'replaced, not added');

    await markups.setPriceMarkupStatus(String(saved._id), 'inactive', actor);
    assert.equal(await price(), 250);
    await markups.setPriceMarkupStatus(String(saved._id), 'active', actor);
    await markups.deletePriceMarkup(String(saved._id), actor);
    assert.equal(await price(), 250);

    await markups.savePriceMarkup({ scope: 'MENU_ITEM', menuItemId: String(D.dosa), type: 'FIXED', value: 7 }, actor);
    assert.equal(await price(), 257);
    await assert.rejects(markups.savePriceMarkup({ scope: 'GLOBAL', zoneId: String(ZONE.ratlam), type: 'PERCENTAGE', value: 900 }, actor), /cannot exceed/);

    const list = await markups.listPriceMarkups();
    assert.equal(list.rules.filter((r) => r.targetMissing).length, 1);

    const token = signAccessToken({ userId: actor.userId, role: 'ADMIN' });
    const res = await fetch(`${apiUrl}/admin/price-markups`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.rules.length, list.rules.length);
});
