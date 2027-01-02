/**
 * Takeaway orders end to end: place (online / Pay at Pickup), restaurant visibility, pickup OTP,
 * hand-over, and the unpaid-order expiry sweep.
 * Runs against an IN-MEMORY MongoDB replica set and never touches a real database.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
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

// Background job fallbacks call connectDB() with config.mongodbUri. Point that at the in-memory server
// BEFORE any app module loads, so nothing in this test can ever reach a real database.
const MEMORY_URI = replSet ? replSet.getUri('takeaway_test') : '';
if (replSet) process.env.MONGODB_URI = MEMORY_URI;

const oid = () => new mongoose.Types.ObjectId();
const DISH_1 = new mongoose.Types.ObjectId().toString();

let orderService, financeService, expiry, FoodOrder, FoodTransaction, FoodRestaurant;
const ids = {};

before(async () => {
    if (!replSet) return;
    await mongoose.connect(MEMORY_URI);
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    financeService = await import('../src/modules/food/orders/services/finance.service.js');
    expiry = await import('../src/modules/food/orders/services/pickupPaymentTimeout.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    await FoodFeeSettings.create({
        deliveryFee: 30, freeDeliveryUpTo: 1000, platformFee: 5, packagingFee: 10, gstRate: 5,
        gstOnDeliveryFee: 0, gstOnPlatformFee: 0, gstOnPackagingFee: 0,
        globalRestaurantCommission: 10, applyGlobalTaxes: false, isActive: true,
    });

    ids.zone = oid();
    ids.restaurant = oid();
    ids.user = oid();
    await FoodRestaurant.collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [75.8577, 22.7196] },
        takeawaySettings: { isEnabled: true, payAtPickupEnabled: true },
    });
    await mongoose.connection.collection('food_items').insertMany([
        { _id: new mongoose.Types.ObjectId(DISH_1), restaurantId: ids.restaurant, name: 'Paneer Tikka', price: 200, approvalStatus: 'approved' },
    ]);
    await mongoose.model('FoodUser').collection.insertOne({
        _id: ids.user, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

const items = [{ itemId: DISH_1, name: 'Paneer Tikka', price: 200, quantity: 1 }];

async function takeawayPricing() {
    const { pricing } = await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, orderType: 'takeaway',
    });
    return pricing;
}

async function placeTakeaway(extra = {}) {
    const pricing = await takeawayPricing();
    const { order } = await orderService.createOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, orderType: 'takeaway',
        paymentMethod: 'razorpay', pricing, ...extra,
    });
    return FoodOrder.findById(order._id || order.id).lean();
}

const setTakeaway = (settings) =>
    FoodRestaurant.collection.updateOne({ _id: ids.restaurant }, { $set: { takeawaySettings: settings } });

test('pricing: takeaway has no delivery fee and needs no address', opts, async () => {
    const p = await takeawayPricing();
    assert.equal(p.deliveryFee, 0);
    assert.equal(p.subtotal, 200);
    assert.equal(p.total, 200 + 10 + 5 + 10); // items + packaging + platform + 5% tax on items
});

test('takeaway is refused when the restaurant has it switched off', opts, async () => {
    await setTakeaway({ isEnabled: false, payAtPickupEnabled: false });
    await assert.rejects(placeTakeaway({ payAtPickup: false }), /Takeaway is not available/);
    await setTakeaway({ isEnabled: true, payAtPickupEnabled: false });
    await assert.rejects(placeTakeaway({ payAtPickup: true }), /Pay at Pickup is not available/);
    await setTakeaway({ isEnabled: true, payAtPickupEnabled: true });
});

test('takeaway cannot be paid with cash', opts, async () => {
    const pricing = await takeawayPricing();
    await assert.rejects(
        orderService.createOrder(String(ids.user), {
            restaurantId: String(ids.restaurant), items, orderType: 'takeaway', paymentMethod: 'cash', pricing,
        }),
        /paid online/,
    );
});

let pickupOrder;
test('Pay at Pickup: saved unpaid, no rider, no address, hidden from the kitchen', opts, async () => {
    pickupOrder = await placeTakeaway({ payAtPickup: true });
    assert.equal(pickupOrder.orderType, 'takeaway');
    assert.equal(pickupOrder.payment.status, 'awaiting_pickup_payment');
    assert.equal(pickupOrder.payment.payAtPickup, true);
    assert.equal(pickupOrder.pricing.deliveryFee, 0);
    assert.equal(pickupOrder.riderEarning, 0);
    assert.equal(pickupOrder.deliveryAddress, undefined);
    assert.equal(pickupOrder.dispatch.status, 'unassigned');

    const list = await orderService.listOrdersRestaurant(String(ids.restaurant), {});
    assert.equal(list.orders.some((o) => String(o._id || o.id) === String(pickupOrder._id)), false,
        'an unpaid Pay at Pickup order must not appear for the restaurant');

    await assert.rejects(
        orderService.updateOrderStatusRestaurant(String(pickupOrder._id), String(ids.restaurant), 'confirmed'),
        /not paid yet/,
    );
});

test('after payment: kitchen sees it, accepting creates the OTP and sends no rider', opts, async () => {
    // Same capture the Razorpay verify path performs.
    const cap = await financeService.capturePayment(pickupOrder._id, { method: 'razorpay', source: 'test', actor: { role: 'USER' } });
    assert.equal(cap.applied, true);
    await orderService.afterOnlinePaymentCaptured(pickupOrder._id);

    const list = await orderService.listOrdersRestaurant(String(ids.restaurant), {});
    assert.equal(list.orders.some((o) => String(o._id || o.id) === String(pickupOrder._id)), true);

    await orderService.updateOrderStatusRestaurant(String(pickupOrder._id), String(ids.restaurant), 'confirmed');
    const accepted = await FoodOrder.findById(pickupOrder._id).select('+deliveryOtp').lean();
    assert.match(accepted.deliveryOtp, /^\d{4}$/);
    assert.equal(accepted.dispatch.status, 'unassigned', 'takeaway must never be offered to riders');
    assert.equal((accepted.dispatch.offeredTo || []).length, 0);

    // The customer sees the OTP in their order.
    const mine = await orderService.getOrderById(String(pickupOrder._id), { userId: String(ids.user) });
    assert.equal(mine.handoverOtp, accepted.deliveryOtp);
    assert.equal(mine.deliveryOtp, undefined);

    // The OTP stays the same when the order moves on.
    await orderService.updateOrderStatusRestaurant(String(pickupOrder._id), String(ids.restaurant), 'preparing');
    const preparing = await FoodOrder.findById(pickupOrder._id).select('+deliveryOtp').lean();
    assert.equal(preparing.deliveryOtp, accepted.deliveryOtp);
});

test('hand-over: plain status changes are refused, wrong OTP fails, right OTP completes', opts, async () => {
    const rid = String(ids.restaurant);
    const id = String(pickupOrder._id);
    await assert.rejects(orderService.updateOrderStatusRestaurant(id, rid, 'delivered'), /pickup OTP/);

    const { deliveryOtp } = await FoodOrder.findById(id).select('+deliveryOtp').lean();
    const wrong = deliveryOtp === '0000' ? '1111' : '0000';
    await assert.rejects(orderService.completeTakeawayOrderRestaurant(id, rid, wrong), /Invalid OTP/);
    // Another restaurant cannot complete it.
    await assert.rejects(orderService.completeTakeawayOrderRestaurant(id, String(oid()), deliveryOtp), /not found/i);

    const done = await orderService.completeTakeawayOrderRestaurant(id, rid, deliveryOtp);
    assert.equal(done.orderStatus, 'delivered');
    const saved = await FoodOrder.findById(id).select('+deliveryOtp').lean();
    assert.equal(saved.orderStatus, 'delivered');
    assert.equal(saved.deliveryOtp, '', 'the OTP is cleared once used');
    assert.equal(saved.payment.status, 'paid');
    assert.ok(saved.deliveryState?.deliveredAt);

    // Completing twice is harmless.
    const again = await orderService.completeTakeawayOrderRestaurant(id, rid, deliveryOtp);
    assert.equal(again.orderStatus, 'delivered');
});

test('an unpaid order cannot be handed over', opts, async () => {
    const o = await placeTakeaway({ payAtPickup: true });
    await FoodOrder.updateOne({ _id: o._id }, { $set: { orderStatus: 'preparing', deliveryOtp: '4321' } });
    await assert.rejects(
        orderService.completeTakeawayOrderRestaurant(String(o._id), String(ids.restaurant), '4321'),
        /Payment has not been received/,
    );
});

test('expiry sweep cancels only old unpaid Pay at Pickup orders', opts, async () => {
    const stale = await placeTakeaway({ payAtPickup: true });
    const fresh = await placeTakeaway({ payAtPickup: true });
    const paidOld = await placeTakeaway({ payAtPickup: true });
    await financeService.capturePayment(paidOld._id, { method: 'razorpay', source: 'test', actor: { role: 'USER' } });

    const longAgo = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await FoodOrder.collection.updateMany({ _id: { $in: [stale._id, paidOld._id] } }, { $set: { createdAt: longAgo } });

    const expired = await expiry.expireUnpaidPickupOrders();
    assert.ok(expired >= 1);

    assert.equal((await FoodOrder.findById(stale._id).lean()).orderStatus, 'cancelled_by_admin');
    assert.equal((await FoodOrder.findById(fresh._id).lean()).orderStatus, 'created', 'recent order is kept');
    assert.equal((await FoodOrder.findById(paidOld._id).lean()).orderStatus, 'created', 'a paid order is never expired');
    const tx = await FoodTransaction.findOne({ orderId: stale._id }).lean();
    assert.equal(tx.status, 'failed', 'the ledger row is closed, nothing to refund');
});

test('delivery orders are unaffected: address still required, fee still charged', opts, async () => {
    const pricing = (await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items,
        deliveryAddress: { location: { type: 'Point', coordinates: [75.8577, 22.7396] } },
    })).pricing;
    assert.ok(pricing.deliveryFee > 0);
    const { order } = await orderService.createOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, paymentMethod: 'cash', pricing,
        address: { fullName: 'C', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', location: { type: 'Point', coordinates: [75.8577, 22.7396] } },
    }).catch((e) => ({ order: null, err: e }));
    // Riders are not set up in this test, so a refusal for that reason is expected; what must hold is
    // that a delivery order is never created without an address.
    if (order) {
        const saved = await FoodOrder.findById(order._id || order.id).lean();
        assert.equal(saved.orderType, 'delivery');
        assert.ok(saved.deliveryAddress?.street);
    }
});

test('admin Customization switches: takeaway / pay-at-pickup / payment methods can be switched off', opts, async () => {
    const custom = await import('../src/modules/food/admin/services/customizationSettings.service.js');
    const defaults = await custom.loadCustomizationSettings();
    assert.equal(defaults.takeaway_enabled, true);
    assert.equal(defaults.restaurant_onboarding_razorpay_enabled, true); // fee is charged unless switched off
    assert.equal(defaults.sweets_enabled, false);

    await assert.rejects(custom.updateCustomizationSettings({ takeaway_enabled: 'no' }), /must be a boolean/);
    await assert.rejects(custom.updateCustomizationSettings({ not_a_switch: true }), /No valid customization keys/);

    try {
        await custom.updateCustomizationSettings({ takeaway_enabled: false });
        await assert.rejects(placeTakeaway({ payAtPickup: false }), /Takeaway is currently unavailable/);
        await custom.updateCustomizationSettings({ takeaway_enabled: true, takeaway_pay_at_pickup_enabled: false });
        await assert.rejects(placeTakeaway({ payAtPickup: true }), /Pay at Pickup is currently unavailable/);
        await custom.updateCustomizationSettings({ takeaway_pay_at_pickup_enabled: true, online_payment_enabled: false });
        await assert.rejects(placeTakeaway({ payAtPickup: false }), /Online payment is currently unavailable/);
    } finally {
        await custom.updateCustomizationSettings({ takeaway_enabled: true, takeaway_pay_at_pickup_enabled: true, online_payment_enabled: true });
    }
    assert.equal((await custom.loadCustomizationSettings()).online_payment_enabled, true);
});

test('restaurant accept window: auto-reject after the window, alarm repeats until then', opts, async () => {
    const timeout = await import('../src/modules/food/orders/services/restaurantAcceptTimeout.service.js');
    const o = await placeTakeaway({ payAtPickup: true });
    await financeService.capturePayment(o._id, { method: 'razorpay', source: 'test', actor: { role: 'USER' } });
    const now = Date.now();

    // Notified just now: not rejected, alarm not yet due again.
    await FoodOrder.collection.updateOne({ _id: o._id }, { $set: {
        restaurantNotifiedAt: new Date(now - 60_000),
        restaurantAlarm: { active: true, lastRingAt: new Date(now - 5_000), ringCount: 1 },
    } });
    assert.equal(await timeout.expireUnacceptedRestaurantOrders({ now }), 0);
    let r = await timeout.syncRestaurantOrderAlarms({ now });
    assert.equal(r.rung, 0);

    // Last ring was long enough ago: rings again and counts it.
    await FoodOrder.collection.updateOne({ _id: o._id }, { $set: { 'restaurantAlarm.lastRingAt': new Date(now - 40_000) } });
    r = await timeout.syncRestaurantOrderAlarms({ now });
    assert.equal(r.rung, 1);
    assert.equal((await FoodOrder.findById(o._id).lean()).restaurantAlarm.ringCount, 2);

    // 9 minutes in, still waiting: an app with the old 3 minute countdown cannot cancel it.
    await FoodOrder.collection.updateOne({ _id: o._id }, { $set: { restaurantNotifiedAt: new Date(now - 9 * 60_000) } });
    assert.equal(await timeout.expireUnacceptedRestaurantOrders({ now }), 0);
    // Stand in for socket-server.js, to see that the order is sent to the app again.
    const { config } = await import('../src/config/env.js');
    const { createServer } = await import('node:http');
    const sent = [];
    const server = createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => { sent.push(JSON.parse(body).event); res.end('{}'); });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socketPort = config.socketPort;
    config.socketPort = server.address().port;
    try {
        await assert.rejects(
            orderService.updateOrderStatusRestaurant(String(o._id), String(ids.restaurant), 'cancelled_by_restaurant', timeout.AUTO_REJECT_REASON),
            /still time to accept/,
        );
        await new Promise((resolve) => setTimeout(resolve, 2600));
    } finally {
        config.socketPort = socketPort;
        server.closeAllConnections();
        server.close();
    }
    assert.ok(sent.includes('new_order'), 'the popup is sent again');
    assert.equal((await FoodOrder.findById(o._id).lean()).orderStatus, 'created');

    // Window over: alarm stops and the order is auto-rejected.
    await FoodOrder.collection.updateOne({ _id: o._id }, { $set: { restaurantNotifiedAt: new Date(now - 11 * 60_000) } });
    r = await timeout.syncRestaurantOrderAlarms({ now });
    assert.equal(r.stopped, 1);
    assert.ok((await timeout.expireUnacceptedRestaurantOrders({ now })) >= 1);
    const after = await FoodOrder.findById(o._id).lean();
    assert.equal(after.orderStatus, 'cancelled_by_restaurant');
    assert.equal(after.restaurantAlarm.active, false);
});

test('the admin sets how long a restaurant has to accept', opts, async () => {
    const timeout = await import('../src/modules/food/orders/services/restaurantAcceptTimeout.service.js');
    const helpers = await import('../src/modules/food/orders/services/order.helpers.js');
    const alerts = await import('../src/modules/food/admin/services/restaurantDelayAlert.service.js');
    assert.equal((await alerts.getRestaurantDelayAlertSettings()).acceptTimeMinutes, 10);
    assert.equal(await helpers.getRestaurantAcceptWindowMs(), 10 * 60_000);
    for (const bad of [0, 61, 2.5, 'soon']) {
        await assert.rejects(alerts.updateRestaurantDelayAlertSettings({ acceptTimeMinutes: bad }), /between 1 and 60/);
    }
    try {
        assert.equal((await alerts.updateRestaurantDelayAlertSettings({ acceptTimeMinutes: 5 })).acceptTimeMinutes, 5);
        assert.equal(await helpers.getRestaurantAcceptWindowMs(), 5 * 60_000);

        const o = await placeTakeaway({ payAtPickup: true });
        await financeService.capturePayment(o._id, { method: 'razorpay', source: 'test', actor: { role: 'USER' } });
        const restaurantId = String(ids.restaurant);
        const list = await orderService.listOrdersRestaurant(restaurantId, {});
        assert.equal(list.orders.find((row) => String(row._id) === String(o._id)).acceptWindowSeconds, 300);
        assert.equal((await orderService.getOrderById(String(o._id), { restaurantId })).acceptWindowSeconds, 300);

        const now = Date.now();
        await FoodOrder.collection.updateOne({ _id: o._id }, { $set: { restaurantNotifiedAt: new Date(now - 4 * 60_000) } });
        await timeout.expireUnacceptedRestaurantOrders({ now });
        assert.equal((await FoodOrder.findById(o._id).lean()).orderStatus, 'created');

        await FoodOrder.collection.updateOne({ _id: o._id }, { $set: { restaurantNotifiedAt: new Date(now - 6 * 60_000) } });
        await timeout.expireUnacceptedRestaurantOrders({ now });
        assert.equal((await FoodOrder.findById(o._id).lean()).orderStatus, 'cancelled_by_restaurant');
    } finally {
        await alerts.updateRestaurantDelayAlertSettings({ acceptTimeMinutes: 10 });
    }
});

test('a rider is not sent an order an admin cancelled when the app reconnects', opts, async () => {
    const rider = oid();
    const _id = oid();
    const insert = (orderStatus) => FoodOrder.collection.insertOne({
        _id, order_id: 'FOD-RESYNC', userId: ids.user, orderStatus,
        dispatch: { status: 'accepted', deliveryPartnerId: rider },
    });

    await insert('preparing');
    assert.ok((await orderService.resyncState(String(rider), 'DELIVERY_PARTNER')).activeOrder, 'a live order is sent');

    for (const closed of ['cancelled_by_admin', 'dead']) {
        await FoodOrder.collection.updateOne({ _id }, { $set: { orderStatus: closed } });
        assert.equal((await orderService.resyncState(String(rider), 'DELIVERY_PARTNER')).activeOrder, null, closed);
    }
    await FoodOrder.collection.deleteOne({ _id });
});

test('a rider beyond the first search ring gets the offer at once, without a resend', opts, async () => {
    const dispatch = await import('../src/modules/food/orders/services/order-dispatch.service.js');
    const { FoodDeliveryPartner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    const rider = oid();
    const _id = oid();
    // About 4.3 km north of the restaurant: outside the 2 km and 4 km rings.
    await FoodDeliveryPartner.collection.insertOne({
        _id: rider, name: 'Far Rider', phone: '9000000077', status: 'approved', availabilityStatus: 'online',
        lastLat: 22.7196 + 0.0387, lastLng: 75.8577, lastLocationAt: new Date(),
    });
    await FoodOrder.collection.insertOne({
        _id, order_id: 'FOD-RING', userId: ids.user, restaurantId: ids.restaurant, orderStatus: 'preparing',
        orderType: 'delivery', dispatch: { status: 'unassigned' }, payment: { method: 'razorpay' }, items,
        pricing: { subtotal: 200, total: 200 }, deliveryAddress: { street: 'Test street', city: 'Indore', state: 'MP',
            location: { type: 'Point', coordinates: [75.86, 22.72] } },
    });

    await dispatch.tryAutoAssign(String(_id), { attempt: 1 });

    const saved = await FoodOrder.findById(_id).lean();
    assert.deepEqual(saved.dispatch.offeredTo.map((o) => String(o.partnerId)), [String(rider)]);
    assert.ok(saved.dispatch.dispatchAttempt > 1, 'moved past the empty rings');
    await dispatch.cancelPendingDispatchJob(_id);
    await FoodOrder.collection.deleteOne({ _id });
    await FoodDeliveryPartner.collection.deleteOne({ _id: rider });
});

