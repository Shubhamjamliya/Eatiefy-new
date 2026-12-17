/**
 * End-to-end check of the normal food flow (user -> restaurant -> delivery -> admin) after the
 * franchise system was removed. Runs against an IN-MEMORY MongoDB replica set
 * (mongodb-memory-server) and never touches a real database or Google Maps.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
// Force the haversine distance fallback: no network calls to Google from tests.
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

const oid = () => new mongoose.Types.ObjectId();
const DISH_1 = new mongoose.Types.ObjectId().toString();
const DISH_2 = new mongoose.Types.ObjectId().toString();
const round2 = (n) => Math.round(n * 100) / 100;

let orderService, adminService, earnings, FoodOrder, FoodTransaction, FoodOffer;
const ids = {};

// Restaurant at (22.7196, 75.8577); customer ~2.2 km north.
const REST = { lat: 22.7196, lng: 75.8577 };
const CUST = { lat: 22.7396, lng: 75.8577 };

before(async () => {
    if (!replSet) return;
    await mongoose.connect(replSet.getUri(), { dbName: 'order_flow_test' });
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    earnings = await import('../src/modules/food/orders/services/orderEarnings.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodOffer } = await import('../src/modules/food/admin/models/offer.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    await import('../src/modules/food/restaurant/models/restaurant.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    await FoodFeeSettings.create({
        deliveryFee: 30,
        deliveryFeeRanges: [{ min: 0, max: 5, fee: 25 }, { min: 5, max: 10, fee: 40 }],
        freeDeliveryUpTo: 1000,
        platformFee: 5,
        packagingFee: 10,
        gstRate: 5,
        gstOnDeliveryFee: 0,
        gstOnPlatformFee: 0,
        gstOnPackagingFee: 0,
        globalRestaurantCommission: 10,
        applyGlobalTaxes: false,
        isActive: true,
    });
    await FoodDeliveryCommissionRule.collection.insertOne({
        name: 'base', minDistance: 0, maxDistance: null, basePayout: 20, commissionPerKm: 5, status: true,
    });

    ids.zone = oid();
    ids.restaurant = oid();
    ids.user = oid();
    ids.rider = oid();
    await mongoose.model('FoodRestaurant').collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [REST.lng, REST.lat] },
    });
    await mongoose.connection.collection('food_items').insertMany([
        { _id: new mongoose.Types.ObjectId(DISH_1), restaurantId: ids.restaurant, name: 'Paneer Tikka', price: 200, approvalStatus: 'approved' },
        { _id: new mongoose.Types.ObjectId(DISH_2), restaurantId: ids.restaurant, name: 'Naan', price: 50, approvalStatus: 'approved' },
    ]);
    await mongoose.model('FoodDeliveryPartner').collection.insertOne({
        _id: ids.rider, name: 'Rider', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
        zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
    });
    await mongoose.model('FoodUser').collection.insertOne({
        _id: ids.user, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

const items = [
    { itemId: DISH_1, name: 'Paneer Tikka', price: 200, quantity: 1 },
    { itemId: DISH_2, name: 'Naan', price: 50, quantity: 2 },
];
const address = {
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [CUST.lng, CUST.lat] },
};

async function price(couponCode) {
    const { pricing } = await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, couponCode,
        deliveryAddress: address,
    });
    return pricing;
}

async function place(pricing, paymentMethod = 'cash') {
    const { order } = await orderService.createOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, address, paymentMethod,
        pricing: { ...pricing, couponCode: pricing.appliedCoupon?.code },
    });
    return FoodOrder.findById(order._id || order.id).lean();
}

test('pricing: global fees, distance slab and GST, no franchise overrides', opts, async () => {
    const p = await price();
    assert.equal(p.subtotal, 300);
    assert.equal(p.packagingFee, 10);
    assert.equal(p.platformFee, 5);
    // ~2.2 km falls in the 0-5 km slab
    assert.equal(p.deliveryFee, 25);
    assert.equal(p.tax, 15); // 5% of 300
    assert.equal(p.discount, 0);
    assert.equal(p.total, 300 + 10 + 5 + 25 + 15);
    assert.equal(p.appliedCoupon, null);
    assert.equal('fundedBy' in (p.appliedCoupon || {}), false);
});

test('pricing: coupon applies; a legacy coupon carrying franchiseId is a normal coupon now', opts, async () => {
    await FoodOffer.create({ couponCode: 'SAVE50', discountType: 'flat-price', discountValue: 50, status: 'active', restaurantScope: 'all', customerScope: 'all' });
    // old franchise coupon left in the DB from before the removal
    await FoodOffer.collection.insertOne({
        couponCode: 'OLDFR20', discountType: 'percentage', discountValue: 20, maxDiscount: 40, status: 'active',
        restaurantScope: 'all', customerScope: 'all', franchiseId: oid(), usedCount: 0, createdAt: new Date(), updatedAt: new Date(),
    });
    const a = await price('SAVE50');
    assert.equal(a.discount, 50);
    assert.equal(a.total, 355 - 50);
    assert.deepEqual(a.appliedCoupon, { code: 'SAVE50', discount: 50 });

    const b = await price('OLDFR20');
    assert.equal(b.discount, 40); // 20% of 300 = 60, capped at 40
    assert.equal(b.couponError, null);
});

test('order: placed with restaurant commission, rider pay and platform profit; no franchise fields', opts, async () => {
    const p = await price();
    const o = await place(p);
    assert.ok(o, 'order saved');
    assert.equal(o.pricing.total, 355);
    assert.equal(o.pricing.restaurantCommission, 30); // 10% of 300
    assert.ok(o.riderEarning > 20, 'rider gets base + per-km pay');
    for (const k of ['franchiseId', 'franchiseSnapshot', 'franchiseSettlementId']) {
        assert.equal(k in o, false, `${k} must not be stored`);
    }
    const expectedProfit = Math.max(0, o.pricing.deliveryFee + o.pricing.platformFee + o.pricing.restaurantCommission
        + o.pricing.gstOnItem + o.pricing.paymentGatewayFee + o.pricing.tcs - o.riderEarning);
    assert.equal(round2(o.platformProfit), round2(expectedProfit));

    const tx = await FoodTransaction.findOne({ orderId: o._id }).lean();
    assert.ok(tx, 'finance record created with the order');
    assert.equal(tx.amounts.totalCustomerPaid, 355);
});

test('earnings split always adds up to what the customer paid', opts, async () => {
    const cases = [
        { pricing: { subtotal: 300, packagingFee: 10, deliveryFee: 25, platformFee: 5, tax: 15, discount: 0, total: 355, restaurantCommission: 30 }, riderEarning: 31 },
        { pricing: { subtotal: 300, packagingFee: 10, deliveryFee: 25, platformFee: 5, tax: 15, discount: 50, total: 305, restaurantCommission: 30, gstOnItem: 3, gstOnCommission: 5.4, paymentGatewayFee: 6.1, tcs: 3 }, riderEarning: 40 },
        { pricing: { subtotal: 120, packagingFee: 0, deliveryFee: 0, platformFee: 5, tax: 6, discount: 0, total: 131, restaurantCommission: 12 }, riderEarning: 35 },
    ];
    for (const c of cases) {
        const e = earnings.splitOrderEarnings(c);
        const sum = round2(e.restaurantShare + e.riderShare + e.adminEarning + e.taxes.total + e.paymentGatewayFee);
        assert.equal(sum, c.pricing.total);
        assert.equal(e.adminEarning, round2(e.platformEarning - e.couponCost));
        assert.equal('franchiseEarning' in e, false);
    }
});

test('delivered order: transaction report, admin earning and dashboard use the normal numbers', opts, async () => {
    await FoodOrder.updateMany({}, { $set: { orderStatus: 'delivered' } });
    const delivered = await FoodOrder.find({ orderStatus: 'delivered' }).lean();
    assert.ok(delivered.length >= 1);

    const { transactions, summary } = await adminService.getTransactionReport({});
    assert.equal(transactions.length, delivered.length);
    for (const row of transactions) {
        assert.equal('franchise' in row, false);
        const e = row.earnings;
        const sum = round2(e.restaurantShare + e.riderShare + e.adminEarning + e.taxes.total + e.paymentGatewayFee);
        assert.equal(sum, round2(row.orderAmount), `split of ${row.orderId} adds up`);
    }
    const totalPaid = delivered.reduce((s, o) => s + o.pricing.total, 0);
    assert.equal(round2(summary.completedTransaction), round2(totalPaid));
    assert.equal(
        round2(summary.adminEarning + summary.restaurantEarning + summary.deliverymanEarning
            + summary.adminEarningBreakdown.taxes + summary.adminEarningBreakdown.paymentGatewayFee),
        round2(totalPaid)
    );
    assert.equal('franchiseEarning' in summary, false);

    const dash = await adminService.getDashboardStats({});
    assert.equal(round2(dash.revenue.total), round2(totalPaid));
    assert.equal(round2(dash.commission.total), round2(delivered.reduce((s, o) => s + o.pricing.restaurantCommission, 0)));
    assert.equal('franchiseOrders' in dash, false);
});

test('legacy order still carrying franchiseId is listed and counted like any other order', opts, async () => {
    const legacyId = oid();
    await FoodOrder.collection.insertOne({
        _id: legacyId, userId: ids.user, restaurantId: ids.restaurant, zoneId: ids.zone, orderStatus: 'delivered',
        items, payment: { method: 'cash', status: 'paid' }, riderEarning: 30, platformProfit: 30,
        pricing: { subtotal: 300, packagingFee: 10, deliveryFee: 25, platformFee: 5, tax: 15, discount: 0, total: 355, restaurantCommission: 30 },
        franchiseId: oid(), franchiseSnapshot: { revenueModel: 'COMMISSION', commissionPercent: 20 },
        createdAt: new Date(), updatedAt: new Date(),
    });
    const list = await orderService.listOrdersAdmin({ page: 1, limit: 50 });
    const row = (list.orders || list.data).find((x) => String(x._id || x.id) === String(legacyId));
    assert.ok(row, 'legacy order is listed');
    assert.equal(row.hqEarning, undefined);
    assert.equal(row.franchiseEarning, undefined);

    const e = earnings.splitOrderEarnings(await FoodOrder.findById(legacyId).lean());
    assert.equal(e.adminEarning, 25 + 5 + 30 - 30); // full platform earning, no franchise cut
});
