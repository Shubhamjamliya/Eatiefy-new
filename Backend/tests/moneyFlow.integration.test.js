/**
 * Who gets what, over whole orders: place -> restaurant -> rider -> delivered / cancelled,
 * then every wallet, balance and admin report is checked. Price markup is on.
 * Runs against an IN-MEMORY MongoDB replica set and never touches a real database or the network.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';

// A stand-in for socket-server.js, so dispatch runs as it does on the server.
const socketStub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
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
process.env.MONGODB_URI = replSet ? replSet.getUri('money_flow_test') : 'mongodb://127.0.0.1:1/none';

const id = (hex) => new mongoose.Types.ObjectId(hex);
const ZONE = { indore: id('6abb4a26e4a43c6ddce8db99'), ratlam: id('6ab8d3d8dd39064be19cc5f2') };
const R = { kashuu: id('6afd9c6c97f974e783a103ff'), blabla: id('6abb69a6e4a43c6ddce8ff92'), offers: id(), ratlam: id() };
const D = { pizza: id(), swish: id('6abb6d14e4a43c6ddce90648'), plate: id(), dosa: id() };
const USER = id();
const RIDER = id();

let orderService, adminService, money, payouts, balances, finance, wallet, earnings, FoodOrder, FoodTransaction;
let FoodFeeSettings, FoodOffer;

const at = (lat) => ({
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [75.8577, lat] },
});
const NEAR = at(22.7396); // ~2.2 km from the restaurants

const round2 = (n) => Math.round(n * 100) / 100;
const line = (itemId, price, more = {}) => ({ itemId: String(itemId), name: 'Dish', price, quantity: 1, ...more });
const table = [];

async function place(restaurantId, items, { method = 'cash', couponCode, orderType, tamper } = {}) {
    const dto = { restaurantId: String(restaurantId), items, orderType };
    const { pricing } = await orderService.calculateOrder(String(USER), { ...dto, couponCode, deliveryAddress: NEAR });
    const sent = tamper ? tamper({ ...pricing }) : pricing;
    const { order } = await orderService.createOrder(String(USER), {
        ...dto, address: NEAR, paymentMethod: method, pricing: { ...sent, couponCode: pricing.appliedCoupon?.code },
    });
    return FoodOrder.findById(order._id).lean();
}

const read = (orderId) => FoodOrder.findById(orderId).select('+deliveryOtp +pickupOtp').lean();

/** The real steps of a delivery, as the three apps take them. */
async function deliver(orderId) {
    const o = String(orderId);
    const rest = String((await read(o)).restaurantId);
    const rider = String(RIDER);
    for (const status of ['confirmed', 'preparing', 'ready_for_pickup']) {
        await orderService.updateOrderStatusRestaurant(o, rest, status);
    }
    await orderService.acceptOrderDelivery(o, rider);
    await orderService.confirmReachedPickupDelivery(o, rider);
    await orderService.confirmPickupDelivery(o, rider, null, (await read(o)).pickupOtp);
    await orderService.confirmReachedDropDelivery(o, rider);
    await orderService.completeDelivery(o, rider, { otp: (await read(o)).deliveryOtp });
    return read(o);
}

const snapshot = async (restaurantId) => ({
    restaurant: (await balances.getRestaurantBalances(restaurantId)).available,
    rider: await balances.getRiderBalances(RIDER),
});

/**
 * Run an order and work out who really ended up with the money, from the balances the
 * restaurant and rider can withdraw - not from the order's own fields.
 */
async function settle(label, restaurantId, run) {
    const before = await snapshot(restaurantId);
    const order = await run();
    const after = await snapshot(restaurantId);
    const tx = await FoodTransaction.findOne({ orderId: order._id }).lean();
    const split = earnings.splitOrderEarnings(order, tx.amounts.restaurantShare);
    const got = {
        customer: order.pricing.total,
        restaurant: round2(after.restaurant - before.restaurant),
        rider: round2(after.rider.totalEarned - before.rider.totalEarned),
        cash: round2(after.rider.cashInHand - before.rider.cashInHand),
        taxes: split.taxes.total,
        gateway: split.paymentGatewayFee,
    };
    got.admin = round2(got.customer - got.restaurant - got.rider - got.taxes - got.gateway);
    assert.equal(order.orderStatus, 'delivered', label);
    assert.equal(tx.status, 'captured', label);
    assert.equal(got.restaurant, split.restaurantShare, `${label}: restaurant balance matches the order`);
    assert.equal(got.rider, split.riderShare, `${label}: rider balance matches the order`);
    assert.equal(got.admin, split.adminEarning, `${label}: admin figure matches the money left over`);
    assert.equal(got.cash, order.payment.method === 'cash' ? got.customer : 0, `${label}: cash held by the rider`);
    table.push({ order: label, ...got });
    return { order, got };
}

before(async () => {
    if (!replSet) return;
    await mongoose.connect(process.env.MONGODB_URI);
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    await import('../src/app.js');
    orderService = await import('../src/modules/food/orders/services/order.service.js');
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    money = await import('../src/modules/food/admin/services/restaurantMoney.service.js');
    payouts = await import('../src/modules/food/admin/services/payouts.service.js');
    balances = await import('../src/core/payments/payoutBalances.service.js');
    finance = await import('../src/modules/food/orders/services/finance.service.js');
    wallet = await import('../src/core/payments/wallet.service.js');
    earnings = await import('../src/modules/food/orders/services/orderEarnings.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js'));
    ({ FoodOffer } = await import('../src/modules/food/admin/models/offer.model.js'));
    const { FoodRestaurantCommission } = await import('../src/modules/food/admin/models/restaurantCommission.model.js');
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    const { copyMarkupRules } = await import('../scripts/copy-markup-rules.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    // Sample delivery figures (the live ones are not known here); commission as on the live server.
    await FoodFeeSettings.create({
        deliveryFee: 30, deliveryFeeRanges: [{ min: 0, max: 50, fee: 30 }], freeDeliveryUpTo: 100000,
        platformFee: 5, packagingFee: 0, gstRate: 0, globalRestaurantCommission: 17, applyGlobalTaxes: false, isActive: true,
    });
    await FoodRestaurantCommission.create({ restaurantId: R.kashuu, defaultCommission: { type: 'percentage', value: 10 }, status: true });
    // Rider: 25 base + 5 per km after 2 km. Road distance is straight line x 1.35 = 3 km, so 30.
    await FoodDeliveryCommissionRule.collection.insertMany([
        { name: 'base', minDistance: 0, maxDistance: 2, basePayout: 25, commissionPerKm: 0, status: true },
        { name: 'extra', minDistance: 2, maxDistance: null, basePayout: 0, commissionPerKm: 5, status: true },
    ]);

    const db = mongoose.connection.db;
    await db.collection('food_zones').insertMany([{ _id: ZONE.indore, name: 'Indore City' }, { _id: ZONE.ratlam, name: 'Ratlam' }]);
    const restaurant = (_id, name, zoneId, more = {}) => ({
        _id, restaurantName: name, status: 'approved', isAcceptingOrders: true, zoneId,
        takeawaySettings: { isEnabled: true }, location: { type: 'Point', coordinates: [75.8577, 22.7196] }, ...more,
    });
    await db.collection('food_restaurants').insertMany([
        restaurant(R.kashuu, "Kashuu's Kitchen", ZONE.indore),
        restaurant(R.blabla, 'Bla Blu Ble', ZONE.indore),
        restaurant(R.offers, 'Offer House', ZONE.indore, { discount: 10 }),
        restaurant(R.ratlam, 'Ratlam Cafe', ZONE.ratlam),
    ]);
    const dish = (_id, restaurantId, name, price) => ({
        _id, restaurantId, name, price, approvalStatus: 'approved', isAvailable: true, createdAt: new Date(),
    });
    await db.collection('food_items').insertMany([
        dish(D.pizza, R.kashuu, 'Paneer Pizza', 349),
        dish(D.swish, R.blabla, 'Swish Roll', 199),
        dish(D.plate, R.offers, 'Plate', 200),
        dish(D.dosa, R.ratlam, 'Dosa', 250),
    ]);
    await mongoose.model('FoodDeliveryPartner').collection.insertOne({
        _id: RIDER, name: 'Rider', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
        zoneId: ZONE.indore, lastLat: 22.7196, lastLng: 75.8577,
    });
    await mongoose.model('FoodUser').collection.insertOne({
        _id: USER, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });
    await wallet.creditWallet({ entityId: USER, amount: 5000, description: 'test money', category: 'admin_topup' });
    await copyMarkupRules(db, { apply: true, log: () => {} });
});

after(async () => {
    if (table.length) console.table(table);
    socketStub.closeAllConnections();
    socketStub.close();
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
    setTimeout(() => process.exit(process.exitCode || 0), 1000).unref();
});

test('cash delivery: customer 418.90 = restaurant 314.10 + rider 30 + admin 74.80', opts, async () => {
    const { got } = await settle('COD pizza', R.kashuu, async () => deliver((await place(R.kashuu, [line(D.pizza, 383.9)]))._id));
    assert.deepEqual(
        [got.customer, got.restaurant, got.rider, got.admin, got.cash],
        [418.9, 314.1, 30, 74.8, 418.9],
    );
});

test('wallet delivery on 17% commission', opts, async () => {
    const before = await wallet.getWalletBalance(USER);
    const { got } = await settle('Wallet roll', R.blabla, async () => deliver((await place(R.blabla, [line(D.swish, 204)], { method: 'wallet' }))._id));
    assert.deepEqual([got.customer, got.restaurant, got.rider, got.admin], [239, 165.17, 30, 43.83]);
    assert.ok(before);
});

test('takeaway: no rider, no delivery fee', opts, async () => {
    const { got } = await settle('Takeaway dosa', R.ratlam, async () => {
        const order = await place(R.ratlam, [line(D.dosa, 280)], { method: 'wallet', orderType: 'takeaway' });
        await orderService.updateOrderStatusRestaurant(String(order._id), String(R.ratlam), 'confirmed');
        await orderService.completeTakeawayOrderRestaurant(String(order._id), String(R.ratlam), (await read(order._id)).deliveryOtp);
        return read(order._id);
    });
    assert.deepEqual([got.customer, got.restaurant, got.rider, got.admin], [285, 207.5, 0, 77.5]);
});

test('restaurant discount comes out of the restaurant, not the admin', opts, async () => {
    const { got } = await settle('10% offer plate', R.offers, async () =>
        deliver((await place(R.offers, [line(D.plate, 207, { originalPrice: 230 })]))._id));
    // restaurant: 180 - 17% = 149.40; admin: 27 markup + 30.60 commission + 30 + 5 - 30
    assert.deepEqual([got.customer, got.restaurant, got.rider, got.admin], [242, 149.4, 30, 62.6]);
});

test('with GST, TCS and gateway fee switched on, the split still adds up', opts, async () => {
    const off = await FoodFeeSettings.findOne({ isActive: true }).lean();
    await FoodFeeSettings.updateOne({ _id: off._id }, { $set: {
        applyGlobalTaxes: true, gstRate: 5, packagingFee: 10,
        globalGstOnItem: 5, globalGstOnCommission: 18, globalPaymentGatewayFee: 2, globalTcs: 1,
    } });
    try {
        const { got } = await settle('Online, all taxes on', R.kashuu, async () => {
            const order = await place(R.kashuu, [line(D.pizza, 383.9)], { method: 'razorpay' });
            await finance.capturePayment(order._id, { method: 'razorpay', source: 'test', gatewayPaymentId: 'pay_test' });
            return deliver(order._id);
        });
        assert.equal(got.cash, 0);
        assert.ok(got.taxes > 0 && got.gateway > 0);
        assert.ok(got.admin > 34.9, 'admin still keeps at least the markup');
    } finally {
        await FoodFeeSettings.updateOne({ _id: off._id }, { $set: { applyGlobalTaxes: false, gstRate: 0, packagingFee: 0 } });
    }
});

test('cancelled order: customer gets everything back, nobody earns', opts, async () => {
    for (const cancelledBy of ['customer', 'restaurant']) {
        const walletBefore = await wallet.getWalletBalance(USER);
        const before = await snapshot(R.kashuu);
        const adminBefore = (await money.getAdminEarnings({})).summary.netEarning;
        const order = await place(R.kashuu, [line(D.pizza, 383.9)], { method: 'wallet' });
        assert.notDeepEqual(await wallet.getWalletBalance(USER), walletBefore, 'money was taken');
        if (cancelledBy === 'customer') await orderService.cancelOrder(String(order._id), String(USER), 'test');
        else await orderService.updateOrderStatusRestaurant(String(order._id), String(R.kashuu), 'cancelled_by_restaurant');
        assert.deepEqual(await wallet.getWalletBalance(USER), walletBefore, `${cancelledBy}: full refund`);
        const after = await snapshot(R.kashuu);
        assert.equal(after.restaurant, before.restaurant);
        assert.equal(after.rider.totalEarned, before.rider.totalEarned);
        assert.equal((await money.getAdminEarnings({})).summary.netEarning, adminBefore);
    }
});

test('admin reports agree with the balances', opts, async () => {
    // The order with taxes on is left out of the restaurant report check: that report ignores GST/TCS.
    const delivered = await FoodOrder.find({ orderStatus: 'delivered' }).lean();
    const sum = (rows, pick) => round2(rows.reduce((total, row) => total + pick(row), 0));
    const expected = {
        customer: sum(table, (r) => r.customer),
        restaurant: sum(table, (r) => r.restaurant),
        rider: sum(table, (r) => r.rider),
        admin: sum(table, (r) => r.admin),
    };
    assert.equal(delivered.length, table.length);

    const { summary } = await adminService.getTransactionReport({});
    assert.deepEqual(
        [round2(summary.completedTransaction), round2(summary.restaurantEarning), round2(summary.deliverymanEarning), round2(summary.adminEarning)],
        [expected.customer, expected.restaurant, expected.rider, expected.admin],
        'transaction report',
    );
    assert.equal((await payouts.getPayoutSummary({})).totalPayout, expected.restaurant, 'payout screen');

    const earningsScreen = (await money.getAdminEarnings({})).summary;
    // That screen also counts the GST collected from customers as admin income.
    assert.equal(earningsScreen.netEarning, round2(expected.admin + sum(delivered, (o) => o.pricing.tax || 0)), 'admin earnings screen');
    assert.equal(earningsScreen.income.priceMarkup, sum(delivered, (o) => o.pricing.markupTotal || 0));
});

test('payouts: admin cannot overpay a restaurant; rider cash comes back to admin', opts, async () => {
    const due = (await balances.getRestaurantBalances(R.kashuu)).available;
    await assert.rejects(payouts.markPayoutAsPaid({ restaurantId: String(R.kashuu), amount: due + 1 }), /exceeds/);
    await payouts.markPayoutAsPaid({ restaurantId: String(R.kashuu), amount: due });
    assert.equal((await balances.getRestaurantBalances(R.kashuu)).available, 0);
    await assert.rejects(payouts.markPayoutAsPaid({ restaurantId: String(R.kashuu), amount: 1 }), /exceeds/);

    const rider = await balances.getRiderBalances(RIDER);
    const cashOrders = table.reduce((total, row) => total + row.cash, 0);
    assert.equal(rider.cashInHand, round2(cashOrders), 'rider owes the full price, markup included');
    assert.equal(rider.totalEarned, round2(table.reduce((total, row) => total + row.rider, 0)));
});

test('admin loses when a coupon is bigger than the admin margin', opts, async () => {
    await FoodOffer.create({ couponCode: 'BIG100', discountType: 'flat-price', discountValue: 100, status: 'active', restaurantScope: 'all', customerScope: 'all' });
    const { got } = await settle('Coupon 100', R.kashuu, async () =>
        deliver((await place(R.kashuu, [line(D.pizza, 383.9)], { couponCode: 'BIG100' }))._id));
    assert.deepEqual([got.customer, got.restaurant, got.admin], [318.9, 314.1, -25.2]);
    // The dashboard's profit figure does not take coupons off.
    assert.equal(round2((await FoodOrder.findOne({ 'pricing.discount': 100 }).lean()).platformProfit), 74.8);
});

test('an edited app cannot set its own discount and fees', opts, async () => {
    const before = await FoodOrder.countDocuments();
    await assert.rejects(
        place(R.kashuu, [line(D.pizza, 383.9)], {
            tamper: (p) => ({ ...p, deliveryFee: 0, platformFee: 0, discount: 380, total: 3.9 }),
        }),
        /Prices have changed/,
    );
    assert.equal(await FoodOrder.countDocuments(), before, 'no order was created');

    // Right total, made-up breakdown: the server's own figures are what gets stored.
    const order = await place(R.kashuu, [line(D.pizza, 383.9)], {
        tamper: (p) => ({ ...p, deliveryFee: 0, platformFee: 0, discount: 380 }),
    });
    assert.deepEqual(
        [order.pricing.deliveryFee, order.pricing.platformFee, order.pricing.discount || 0, order.pricing.total],
        [30, 5, 0, 418.9],
    );
    await orderService.cancelOrder(String(order._id), String(USER), 'test');
});

test('a coupon use is counted when the order is real and given back on cancel', opts, async () => {
    const offer = await FoodOffer.create({
        couponCode: 'TWICE', discountType: 'flat-price', discountValue: 10, status: 'active',
        restaurantScope: 'all', customerScope: 'all', usageLimit: 5, perUserLimit: 3,
    });
    const { FoodOfferUsage } = await import('../src/modules/food/admin/models/offerUsage.model.js');
    const usage = async () => [
        (await FoodOffer.findById(offer._id).lean()).usedCount || 0,
        (await FoodOfferUsage.findOne({ offerId: offer._id }).lean())?.count || 0,
    ];
    const order = (method) => place(R.kashuu, [line(D.pizza, 383.9)], { couponCode: 'TWICE', method });

    const cash = await order('cash');
    assert.deepEqual(await usage(), [1, 1], 'cash order counts when placed');
    await orderService.cancelOrder(String(cash._id), String(USER), 'test');
    assert.deepEqual(await usage(), [0, 0], 'cancel gives the use back');

    const online = await order('razorpay');
    assert.deepEqual(await usage(), [0, 0], 'an unpaid online order does not use the coupon');
    for (let i = 0; i < 2; i += 1) {
        await finance.capturePayment(online._id, { method: 'razorpay', source: 'test', gatewayPaymentId: 'pay_twice' });
    }
    assert.deepEqual(await usage(), [1, 1], 'counted once even if the payment is reported twice');
});

test('the coupon still applies when the app sends the quote back as it received it', opts, async () => {
    const { validateCreateOrderDto } = await import('../src/modules/food/orders/validators/order.validator.js');
    const items = [line(D.pizza, 383.9)];
    const { pricing } = await orderService.calculateOrder(String(USER), {
        restaurantId: String(R.kashuu), items, couponCode: 'TWICE', deliveryAddress: NEAR,
    });
    assert.ok(pricing.discount > 0);
    // As the web and mobile carts post it: the quote object, with the coupon only inside it.
    const dto = validateCreateOrderDto({
        items: items.map((i) => ({ ...i, restaurantId: String(R.kashuu) })),
        restaurantId: String(R.kashuu), address: NEAR, paymentMethod: 'cash', pricing,
    });
    const { order } = await orderService.createOrder(String(USER), dto);
    const stored = await FoodOrder.findById(order._id).lean();
    assert.deepEqual([stored.pricing.couponCode, stored.pricing.total], ['TWICE', pricing.total]);
    await orderService.cancelOrder(String(order._id), String(USER), 'test');
});

test('a coupon ends at its stored time; a date-only one lasts its whole day', opts, async () => {
    const coupon = (couponCode, endDate) => FoodOffer.create({
        couponCode, endDate, discountType: 'flat-price', discountValue: 10, status: 'active',
        restaurantScope: 'all', customerScope: 'all',
    });
    const applies = async (couponCode) => (await orderService.calculateOrder(String(USER), {
        restaurantId: String(R.kashuu), items: [line(D.pizza, 383.9)], couponCode, deliveryAddress: NEAR,
    })).pricing.discount > 0;

    await coupon('JUSTENDED', new Date(Date.now() - 60_000));
    await coupon('TODAY', new Date(new Date().toISOString().slice(0, 10)));
    assert.equal(await applies('JUSTENDED'), false);
    assert.equal(await applies('TODAY'), true);
});

test('a closed restaurant takes no order for now', opts, async () => {
    const { FoodRestaurantOutletTimings } = await import('../src/modules/food/restaurant/models/outletTimings.model.js');
    const today = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(new Date());
    await FoodRestaurantOutletTimings.create({ restaurantId: R.kashuu, timings: [{ day: today, isOpen: false }] });
    try {
        await assert.rejects(place(R.kashuu, [line(D.pizza, 383.9)]), /closed right now/);
    } finally {
        await FoodRestaurantOutletTimings.deleteOne({ restaurantId: R.kashuu });
    }
});

test('a restaurant promo code is a coupon, not a discount on the whole menu', opts, async () => {
    const { createPromocode } = await import('../src/controllers/promocodeController.js');
    const { listPublicOffers } = await import('../src/modules/food/restaurant/services/restaurant.service.js');
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await createPromocode({
        user: { userId: String(R.blabla) },
        body: {
            code: 'bla20', description: '20% off', discountType: 'PERCENTAGE', discountValue: 20,
            minOrderAmount: 100, expiryDate: new Date(Date.now() + 86400000),
        },
    }, res, (err) => { throw err; });
    assert.equal(res.code, 201);

    const restaurants = mongoose.connection.db.collection('food_restaurants');
    assert.ok(!(await restaurants.findOne({ _id: R.blabla })).discount, 'the menu price is untouched');

    const listed = (await listPublicOffers()).allOffers.find((o) => o.couponCode === 'BLA20');
    assert.deepEqual(
        [listed?.restaurantId, listed?.title, listed?.minOrderValue, listed?.showInCart],
        [String(R.blabla), '20% OFF', 100, true],
        'the cart can show it',
    );

    const plain = await place(R.blabla, [line(D.swish, 204)]);
    assert.equal(plain.pricing.discount || 0, 0, 'nothing comes off without the code');

    const used = await place(R.blabla, [line(D.swish, 204)], { couponCode: 'BLA20' });
    assert.ok(used.pricing.discount > 0, 'the code takes money off');
    assert.equal(used.pricing.total, round2(plain.pricing.total - used.pricing.discount));
    const promo = await mongoose.connection.db.collection('promocodes').findOne({ code: 'BLA20' });
    assert.equal(promo.usageCount, 1);
    for (const order of [plain, used]) await orderService.cancelOrder(String(order._id), String(USER), 'test');
});

test('discounts left behind by old promo codes can be cleared; others stay', opts, async () => {
    const { clearPromoDiscounts } = await import('../scripts/clear-promo-discounts.js');
    const db = mongoose.connection.db;
    const discounts = async () => Promise.all([R.blabla, R.offers].map(async (_id) =>
        (await db.collection('food_restaurants').findOne({ _id })).discount || 0));
    await db.collection('food_restaurants').updateOne({ _id: R.blabla }, { $set: { discount: 20 } });

    assert.equal(await clearPromoDiscounts(db, { log: () => {} }), 1);
    assert.deepEqual(await discounts(), [20, 10], 'a dry run writes nothing');
    await clearPromoDiscounts(db, { apply: true, log: () => {} });
    assert.deepEqual(await discounts(), [0, 10]);
});

test('only a signed-in admin can change banners; the apps can still read them', opts, async () => {
    const { default: app } = await import('../src/app.js');
    const { signAccessToken } = await import('../src/core/auth/token.util.js');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const call = async (method, path, role) => (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/food${path}`, {
        method, headers: role ? { authorization: `Bearer ${signAccessToken({ userId: String(USER), role })}` } : {},
    })).status;
    try {
        const banner = `/hero-banners/${id()}`;
        assert.equal(await call('DELETE', banner), 401);
        assert.equal(await call('PATCH', `${banner}/status`), 401);
        assert.equal(await call('POST', '/hero-banners/gourmet'), 401);
        assert.equal(await call('DELETE', banner, 'USER'), 403);
        assert.equal(await call('DELETE', banner, 'RESTAURANT'), 403);
        assert.equal(await call('GET', '/hero-banners', 'ADMIN'), 200);
        assert.equal(await call('GET', '/hero-banners/public'), 200);
        assert.equal(await call('GET', '/landing/settings/public'), 200);
    } finally {
        server.closeAllConnections();
        server.close();
    }
});

test('a met rider bonus offer waits for the admin and is paid once', opts, async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const offer = await adminService.createEarningAddon({
        title: 'One today', requiredOrders: 1, earningAmount: 50, startDate: today, endDate: today,
    });
    const { FoodEarningAddonHistory } = await import('../src/modules/food/admin/models/earningAddonHistory.model.js');
    const records = () => FoodEarningAddonHistory.find({ offerId: offer._id }).lean();
    const balance = async () => {
        const b = await balances.getRiderBalances(RIDER);
        return round2(b.totalEarned + b.totalBonus);
    };
    const before = await balance();

    const order = await deliver((await place(R.kashuu, [line(D.pizza, 383.9)]))._id);
    for (let i = 0; i < 100 && !(await records()).length; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual((await records()).map((r) => [r.status, r.earningAmount]), [['pending', 50]]);
    const delivered = round2((await balance()) - before);
    assert.equal(delivered, order.riderEarning, 'only the delivery fare until the admin credits the bonus');

    const [record] = await records();
    await adminService.creditEarningAddonHistory(String(record._id), 'ok');
    await adminService.creditEarningAddonHistory(String(record._id), 'again');
    await adminService.checkEarningAddonCompletions(String(RIDER));
    assert.equal((await records()).length, 1);
    assert.equal(round2((await balance()) - before), round2(delivered + 50));

    const { FoodNotification } = await import('../src/core/notifications/models/notification.model.js');
    const inbox = await FoodNotification.find({ ownerType: 'DELIVERY_PARTNER', ownerId: RIDER }).lean();
    assert.ok(inbox.length, 'the rider has inbox entries');
    assert.ok(inbox.every((n) => !/refund/i.test(n.message)), 'no customer refund text for the rider');
});
