/**
 * Zone-wise settings: fees, rider pay, coupons and rider limits follow the zone,
 * and a zone save never disturbs the platform-wide commission and taxes.
 * Runs against an IN-MEMORY MongoDB replica set and never touches a real database or the network.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

const socketStub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end('{"ok":true}'));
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
    skipReason = 'mongodb-memory-server is not installed';
}
const opts = { skip: skipReason || false };
process.env.MONGODB_URI = replSet ? replSet.getUri('zone_settings_test') : 'mongodb://127.0.0.1:1/none';

const id = () => new mongoose.Types.ObjectId();
const ZONE = { indore: id(), ratlam: id(), test: id() };
const R = { indore: id(), ratlam: id(), test: id() };
const D = { indore: id(), ratlam: id(), test: id() };
const RIDER = { indore: id(), ratlam: id(), none: id() };
const USER = id();

let orderService, adminService, restaurantService, zoneDelivery, zoneScoped;
let FoodOrder, FoodFeeSettings, FoodOffer;

const ADDRESS = {
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [75.8577, 22.7396] }, // 3 km by road from the restaurants
};

const dtoFor = (zone) => ({ restaurantId: String(R[zone]), items: [{ itemId: String(D[zone]), name: 'Dish', price: 200, quantity: 1 }] });
const price = async (zone, more = {}) =>
    (await orderService.calculateOrder(String(USER), { ...dtoFor(zone), ...more, deliveryAddress: ADDRESS })).pricing;

async function place(zone) {
    const pricing = await price(zone);
    const { order } = await orderService.createOrder(String(USER), {
        ...dtoFor(zone), address: ADDRESS, paymentMethod: 'cash', pricing,
    });
    return FoodOrder.findById(order._id).lean();
}

before(async () => {
    if (!replSet) return;
    await mongoose.connect(process.env.MONGODB_URI);
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    await import('../src/app.js');
    orderService = await import('../src/modules/food/orders/services/order.service.js');
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    restaurantService = await import('../src/modules/food/restaurant/services/restaurant.service.js');
    zoneDelivery = await import('../src/modules/food/admin/services/zoneDeliverySettings.service.js');
    zoneScoped = await import('../src/modules/food/admin/services/zoneScopedSettings.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js'));
    ({ FoodOffer } = await import('../src/modules/food/admin/models/offer.model.js'));
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    const db = mongoose.connection.db;
    await db.collection('food_zones').insertMany([
        { _id: ZONE.indore, name: 'Indore City' }, { _id: ZONE.ratlam, name: 'Ratlam' }, { _id: ZONE.test, name: 'Test' },
    ]);
    // As on the live database: Ratlam's record is older and has no commission/tax fields of its own.
    await db.collection('payment_fee_settings').insertMany([
        {
            zoneId: ZONE.ratlam, isActive: true, createdAt: new Date('2026-10-18'), deliveryFee: 20, freeDeliveryUpTo: 500,
            platformFee: 0, packagingFee: 0, gstRate: 0,
            deliveryFeeRanges: [{ min: 0, max: 2, fee: 25 }, { min: 2, max: 3, fee: 28 }, { min: 3, max: 4, fee: 32 }],
        },
        {
            zoneId: ZONE.indore, isActive: true, createdAt: new Date('2026-11-19'), deliveryFee: 50, freeDeliveryUpTo: 399,
            platformFee: 0, packagingFee: 0, gstRate: 0, globalRestaurantCommission: 12, applyGlobalTaxes: true,
            globalGstOnItem: 0, globalGstOnCommission: 0, globalPaymentGatewayFee: 0, globalTcs: 0,
            deliveryFeeRanges: [{ min: 0, max: 2, fee: 20 }, { min: 2, max: 3, fee: 27 }, { min: 3, max: 4, fee: 36 }],
        },
    ]);
    // Only Indore has rider pay slabs (20 base, 5 per km after 2 km).
    await db.collection('payment_delivery_commission_rules').insertMany([
        { zoneId: ZONE.indore, name: 'base', minDistance: 0, maxDistance: 2, basePayout: 20, commissionPerKm: 0, status: true, updatedAt: new Date() },
        { zoneId: ZONE.indore, name: 'extra', minDistance: 2, maxDistance: null, basePayout: 0, commissionPerKm: 5, status: true, updatedAt: new Date() },
    ]);
    const restaurant = (_id, name, zoneId) => ({
        _id, restaurantName: name, status: 'approved', isAcceptingOrders: true, zoneId,
        location: { type: 'Point', coordinates: [75.8577, 22.7196] },
    });
    await db.collection('food_restaurants').insertMany([
        restaurant(R.indore, 'Indore Cafe', ZONE.indore), restaurant(R.ratlam, 'Ratlam Cafe', ZONE.ratlam), restaurant(R.test, 'Test Cafe', ZONE.test),
    ]);
    await db.collection('food_items').insertMany(
        ['indore', 'ratlam', 'test'].map((z) => ({
            _id: D[z], restaurantId: R[z], name: 'Dish', price: 200, approvalStatus: 'approved', isAvailable: true, createdAt: new Date(),
        })),
    );
    await mongoose.model('FoodDeliveryPartner').collection.insertMany(
        [['indore', ZONE.indore, '9000000011'], ['ratlam', ZONE.ratlam, '9000000012'], ['none', null, '9000000013']]
            .map(([key, zoneId, phone]) => ({
                _id: RIDER[key], name: `Rider ${key}`, phone, status: 'approved', zoneId,
                availabilityStatus: 'online', lastLat: 22.7196, lastLng: 75.8577,
            })),
    );
    await mongoose.model('FoodUser').collection.insertOne({ _id: USER, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true });
    await db.collection('payment_delivery_cash_limits').insertOne({ deliveryCashLimit: 1500, deliveryWithdrawalLimit: 100, isActive: true, createdAt: new Date() });
});

after(async () => {
    socketStub.closeAllConnections();
    socketStub.close();
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
    setTimeout(() => process.exit(process.exitCode || 0), 1000).unref();
});

test('each zone is charged its own delivery fee; a zone without settings follows the newest record', opts, async () => {
    assert.equal((await price('indore')).deliveryFee, 36);
    assert.equal((await price('ratlam')).deliveryFee, 32);
    assert.equal((await price('test')).deliveryFee, 36);
    // what the app claims about the zone does not matter: the restaurant's zone decides
    assert.equal((await price('ratlam', { zoneId: String(ZONE.indore) })).deliveryFee, 32);
});

test('rider pay: a zone without slabs is paid by the other zone until it has its own', opts, async () => {
    assert.equal((await place('indore')).riderEarning, 25);
    assert.equal((await place('ratlam')).riderEarning, 25);
    const before = await adminService.getDeliveryCommissionRules(String(ZONE.ratlam));
    assert.equal(before.commissions.length, 0);
    assert.equal(before.usesOwnRules, false);
    assert.equal(before.usingZoneId, String(ZONE.indore));

    // Indore's base slab must not block Ratlam's
    await adminService.createDeliveryCommissionRule({
        zoneId: String(ZONE.ratlam), name: 'base', minDistance: 0, maxDistance: null, basePayout: 40, commissionPerKm: 0,
    });
    await assert.rejects(
        adminService.createDeliveryCommissionRule({
            zoneId: String(ZONE.ratlam), name: 'second base', minDistance: 0, maxDistance: null, basePayout: 10, commissionPerKm: 0,
        }),
        /base slab/,
    );
    await new Promise((resolve) => setTimeout(resolve, 10500)); // the 10 s rules cache
    assert.equal((await place('ratlam')).riderEarning, 40);
    assert.equal((await place('indore')).riderEarning, 25);
    const after = await adminService.getDeliveryCommissionRules(String(ZONE.ratlam));
    assert.equal(after.usesOwnRules, true);
});

test('saving a new zone keeps the platform commission and taxes, and the default', opts, async () => {
    const before = await adminService.getFeeSettings(String(ZONE.test));
    assert.equal(before.hasOwnSettings, false);
    assert.equal(before.usingZoneId, String(ZONE.indore));

    await adminService.upsertFeeSettings({
        zoneId: String(ZONE.test), deliveryFee: 10, platformFee: 3, packagingFee: 0,
        deliveryFeeRanges: [{ min: 0, max: 10, fee: 15 }], isActive: true,
    });
    const saved = await FoodFeeSettings.findOne({ zoneId: ZONE.test }).lean();
    assert.deepEqual(
        [saved.globalRestaurantCommission, saved.globalGstOnCommission, saved.globalPaymentGatewayFee, saved.globalTcs],
        [12, 0, 0, 0],
    );
    assert.equal((await price('test')).deliveryFee, 15);
    assert.equal((await price('test')).platformFee, 3);
    assert.equal((await price('indore')).deliveryFee, 36);
    // a default record was kept, so a zone without its own fees is still charged as before
    const unzoned = await FoodFeeSettings.findOne({ zoneId: null }).lean();
    assert.equal(unzoned.deliveryFeeRanges[2].fee, 36);
    assert.equal((await zoneScoped.resolveFeeSettingsForZone(id())).deliveryFeeRanges[2].fee, 36);
    const order = await place('indore');
    assert.equal(order.pricing.restaurantCommission, 24); // 12% of 200
    assert.equal(order.pricing.gstOnCommission, 0);
});

test('the platform commission is changed on every zone record', opts, async () => {
    await adminService.updateGlobalRestaurantCommissionSettings({ globalRestaurantCommission: 7 });
    const records = await FoodFeeSettings.find({}).lean();
    assert.deepEqual(records.map((r) => r.globalRestaurantCommission), records.map(() => 7));
    assert.equal(records.length, 4); // Ratlam, Indore, Test and the default
    assert.equal((await place('ratlam')).pricing.restaurantCommission, 14);
});

test('a zone coupon works only for restaurants of that zone', opts, async () => {
    await adminService.createAdminOffer({
        couponCode: 'RATLAM10', discountType: 'flat-price', discountValue: 10, customerScope: 'all',
        restaurantScope: 'all', zoneIds: [String(ZONE.ratlam)],
    });
    await FoodOffer.create({ couponCode: 'EVERY5', discountType: 'flat-price', discountValue: 5 });
    assert.equal((await price('ratlam', { couponCode: 'RATLAM10' })).discount, 10);
    const indore = await price('indore', { couponCode: 'RATLAM10' });
    assert.equal(indore.discount, 0);
    assert.match(indore.couponError, /not valid in your area/);
    assert.equal((await price('indore', { couponCode: 'EVERY5' })).discount, 5);

    const codes = async (zoneId) => (await restaurantService.listPublicOffers({ zoneId })).allOffers.map((o) => o.couponCode).sort();
    assert.deepEqual(await codes(String(ZONE.ratlam)), ['EVERY5', 'RATLAM10']);
    assert.deepEqual(await codes(String(ZONE.indore)), ['EVERY5']);
    assert.deepEqual(await codes(undefined), ['EVERY5', 'RATLAM10']);
    const page = await restaurantService.getApprovedRestaurantByIdOrSlug(String(R.indore));
    assert.deepEqual(page.offers.map((o) => o.code), ['EVERY5']);
});

test('a zone cash limit applies to its riders only; the rest follow the default', opts, async () => {
    await zoneDelivery.updateDeliveryCashLimitSettings({ zoneId: String(ZONE.ratlam), deliveryCashLimit: 800 });
    const limit = async (rider) => (await zoneDelivery.resolveDeliveryCashLimitForPartner(RIDER[rider])).deliveryCashLimit;
    assert.deepEqual([await limit('ratlam'), await limit('indore'), await limit('none')], [800, 1500, 1500]);
    assert.equal((await zoneDelivery.resolveDeliveryCashLimitForPartner(RIDER.ratlam)).deliveryWithdrawalLimit, 100);

    const view = await adminService.getDeliveryCashLimitSettings(String(ZONE.ratlam));
    assert.deepEqual([view.deliveryCashLimit, view.overridden.deliveryCashLimit, view.overridden.deliveryWithdrawalLimit], [800, true, false]);
    assert.equal((await adminService.getDeliveryCashLimitSettings()).deliveryCashLimit, 1500);

    // clearing the value removes the zone's record
    await zoneDelivery.updateDeliveryCashLimitSettings({ zoneId: String(ZONE.ratlam), deliveryCashLimit: null });
    assert.equal(await limit('ratlam'), 1500);
    assert.equal(await mongoose.connection.db.collection('food_zone_delivery_settings').countDocuments(), 0);
});

test('emergency numbers per zone, blank fields following the default', opts, async () => {
    await adminService.upsertDeliveryEmergencyHelp({ medicalEmergency: '108', contactPolice: '100' });
    await adminService.upsertDeliveryEmergencyHelp({ zoneId: String(ZONE.ratlam), medicalEmergency: '07412', contactPolice: '' });
    const ratlam = await zoneDelivery.resolveDeliveryEmergencyHelpForPartner(RIDER.ratlam);
    assert.deepEqual([ratlam.medicalEmergency, ratlam.contactPolice], ['07412', '100']);
    const indore = await zoneDelivery.resolveDeliveryEmergencyHelpForPartner(RIDER.indore);
    assert.deepEqual([indore.medicalEmergency, indore.contactPolice], ['108', '100']);
});

test('the dispatch rings and the bonus fall back to the default for a zone that never set them', opts, async () => {
    await FoodFeeSettings.updateOne({ zoneId: null }, { $set: { deliveryBonusAmount: 4 } });
    const ratlam = await zoneScoped.resolveFeeSettingsForZone(ZONE.ratlam);
    assert.equal(ratlam.deliveryBonusAmount, 4);
    assert.equal(ratlam.freeDeliveryUpTo, 500);
});

test('admin lists show only the chosen zone, and everything without one', opts, async () => {
    const db = mongoose.connection.db;
    const oid = (v) => new mongoose.Types.ObjectId(v);
    await db.collection('food_addons').insertMany(
        ['indore', 'ratlam'].map((z) => ({ restaurantId: R[z], approvalStatus: 'pending', draft: { name: z }, createdAt: new Date() })),
    );
    await db.collection('food_support_tickets').insertMany(
        ['indore', 'ratlam'].map((z) => ({ type: 'order', restaurantId: R[z], userId: USER, status: 'open', createdAt: new Date() })),
    );
    await db.collection('payment_restaurant_commissions').insertMany(
        ['indore', 'ratlam'].map((z) => ({ restaurantId: R[z], defaultCommission: { type: 'percentage', value: 5 }, status: true })),
    );
    await db.collection('food_items').insertOne({ _id: oid(), restaurantId: R.ratlam, name: 'New dish', price: 90, approvalStatus: 'pending', createdAt: new Date() });

    const zoneId = String(ZONE.ratlam);
    const counts = async (query) => ({
        foods: (await adminService.getFoods(query)).total,
        addons: (await adminService.getRestaurantAddonsAdmin(query)).total,
        complaints: (await adminService.getRestaurantComplaints(query)).total,
        partners: (await adminService.getDeliveryPartners(query)).pagination.total,
        commissions: (await adminService.getRestaurantCommissions(query)).commissions.length,
        orders: (await orderService.listOrdersAdmin({ ...query, limit: 100 })).orders.length,
    });
    const all = await counts({});
    const ratlam = await counts({ zoneId });
    const indore = await counts({ zoneId: String(ZONE.indore) });
    assert.deepEqual([all.foods, ratlam.foods, indore.foods], [4, 2, 1]);
    assert.deepEqual([all.addons, ratlam.addons, indore.addons], [2, 1, 1]);
    assert.deepEqual([all.complaints, ratlam.complaints, indore.complaints], [2, 1, 1]);
    assert.deepEqual([all.partners, ratlam.partners, indore.partners], [3, 1, 1]);
    assert.deepEqual([all.commissions, ratlam.commissions, indore.commissions], [2, 1, 1]);
    assert.ok(all.orders > ratlam.orders && ratlam.orders > 0);
    assert.equal(all.orders, ratlam.orders + indore.orders);

    const { listPendingFoodApprovals } = await import('../src/modules/food/admin/services/foodApproval.service.js');
    const approvals = await listPendingFoodApprovals({ zoneId });
    assert.equal(JSON.stringify(approvals).includes('Indore Cafe'), false);
    assert.equal(JSON.stringify(approvals).includes('Ratlam Cafe'), true);
    // a restaurant already chosen still applies together with the zone
    assert.equal((await adminService.getFoods({ zoneId, restaurantId: String(R.indore) })).total, 0);

    // these run with a zone; their records are covered by the same helper
    for (const list of ['getRestaurantReviews', 'getCashLimitSettlements', 'getDeliveryWithdrawals', 'getRestaurantCommissionBootstrap']) {
        await adminService[list]({ zoneId });
    }
});

test('the rider list names each rider\'s zone', opts, async () => {
    const { deliveryPartners } = await adminService.getDeliveryPartners({ zoneId: String(ZONE.ratlam) });
    assert.deepEqual(deliveryPartners.map((p) => [p.name, p.zone]), [['Rider ratlam', 'Ratlam']]);
});

test('a payment switch set for one zone leaves the others on the platform value', opts, async () => {
    const { loadCustomizationSettings } = await import('../src/modules/food/admin/services/moduleAccess.service.js');
    const switches = await import('../src/modules/food/admin/services/customizationSettings.service.js');

    const saved = await switches.updateZoneCustomizationSettings({ zoneId: String(ZONE.ratlam), cod_enabled: false });
    assert.equal(saved.overridden.cod_enabled, true);
    assert.equal((await loadCustomizationSettings({ zoneId: ZONE.ratlam })).cod_enabled, false);
    assert.equal((await loadCustomizationSettings({ zoneId: ZONE.indore })).cod_enabled, true);
    assert.equal((await loadCustomizationSettings()).cod_enabled, true);
    // A module switch cannot be set per zone.
    await assert.rejects(switches.updateZoneCustomizationSettings({ zoneId: String(ZONE.ratlam), sweets_enabled: true }), /at least one/);

    const cleared = await switches.updateZoneCustomizationSettings({ zoneId: String(ZONE.ratlam), cod_enabled: null });
    assert.equal(cleared.overridden.cod_enabled, false);
    assert.equal((await loadCustomizationSettings({ zoneId: ZONE.ratlam })).cod_enabled, true);
});

test('an earning offer for one zone is only for its riders', opts, async () => {
    const { validateEarningAddonUpsertDto } = await import('../src/modules/food/admin/validators/earningAddon.validator.js');
    const { getActiveEarningAddonsForPartner } = await import('../src/modules/food/delivery/services/delivery.service.js');
    const { FoodDeliveryPartner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const offer = (title, zoneId) =>
        adminService.createEarningAddon(
            validateEarningAddonUpsertDto({ title, requiredOrders: 1, earningAmount: 100, startDate: day(-1), endDate: day(1), zoneId })
        );
    await offer('Everywhere', '');
    await offer('Ratlam only', String(ZONE.ratlam));

    const titlesFor = async (zone) => {
        const rider = await FoodDeliveryPartner.findOne({ name: `Rider ${zone}` }).lean();
        return (await getActiveEarningAddonsForPartner(String(rider._id))).offers.map((o) => o.title).sort();
    };
    assert.deepEqual(await titlesFor('ratlam'), ['Everywhere', 'Ratlam only']);
    assert.deepEqual(await titlesFor('indore'), ['Everywhere']);

    const { earningAddons } = await adminService.getEarningAddons();
    assert.equal(earningAddons.find((a) => a.title === 'Ratlam only').zoneName, 'Ratlam');
});

test('a broadcast limited to a zone reaches only that zone', opts, async () => {
    const { createBroadcastNotification } = await import('../src/modules/food/admin/services/notificationBroadcast.service.js');
    const send = async (targetType, zoneId) => {
        const { broadcast } = await createBroadcastNotification({
            body: { title: 'Hi', message: 'Hello', targetType, zoneId },
            adminId: String(id()),
        });
        return broadcast;
    };
    const names = (broadcast) => broadcast.targets.map((t) => t.label).sort();

    const riders = await send('DELIVERY', String(ZONE.ratlam));
    assert.deepEqual(names(riders), ['Rider ratlam']);
    assert.equal(riders.zoneName, 'Ratlam');
    assert.equal((await send('DELIVERY', '')).targets.length, 3);
    // The customer has only ordered from Ratlam and Indore restaurants, so nothing reaches them for Test.
    await assert.rejects(send('USER', String(ZONE.test)), /No recipients/);
});

test('a restaurant the admin disables is no longer sent to customers', opts, async () => {
    const listed = async () => (await restaurantService.listApprovedRestaurants({ zoneId: String(ZONE.test) })).restaurants.map((r) => String(r._id));
    assert.deepEqual(await listed(), [String(R.test)]);

    await adminService.updateRestaurantStatus(String(R.test), { status: false });
    assert.deepEqual(await listed(), []);
    // One disabled before the isBanned flag was stored looks like this, and stays hidden too.
    await mongoose.connection.db.collection('food_restaurants').updateOne({ _id: R.test }, { $set: { isBanned: false } });
    assert.deepEqual(await listed(), []);

    await adminService.updateRestaurantStatus(String(R.test), { status: true });
    assert.deepEqual(await listed(), [String(R.test)]);
});
