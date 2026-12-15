/**
 * Admin Restaurant Wallet / Restaurant Earning / Admin Earning / Top Restaurants.
 * Runs against an IN-MEMORY MongoDB replica set and never touches a real database.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';

let replSet = null;
let skipReason = '';
try {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch {
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };
const MEMORY_URI = replSet ? replSet.getUri('money_test') : '';
if (replSet) process.env.MONGODB_URI = MEMORY_URI;

const oid = () => new mongoose.Types.ObjectId();
let svc, FoodOrder, FoodTransaction, FoodRestaurant, FoodRestaurantWithdrawal;
const ids = { zone: oid(), rA: oid(), rB: oid(), rC: oid(), user: oid() };

before(async () => {
    if (!replSet) return;
    await mongoose.connect(MEMORY_URI);
    svc = await import('../src/modules/food/admin/services/restaurantMoney.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
    ({ FoodRestaurantWithdrawal } = await import('../src/modules/food/restaurant/models/foodRestaurantWithdrawal.model.js'));

    const mk = (_id, name, extra = {}) => FoodRestaurant.collection.insertOne({
        _id, restaurantName: name, status: 'approved', zoneId: ids.zone, ownerName: 'Owner', ownerPhone: '9000000000', ...extra,
    });
    await mk(ids.rA, 'Alpha Kitchen', { takeawaySettings: { isEnabled: true, payAtPickupEnabled: false } });
    await mk(ids.rB, 'Beta Bakes');
    await mk(ids.rC, 'Gamma Grill', { takeawaySettings: { isEnabled: true, payAtPickupEnabled: false } });

    // Two delivered orders for Alpha: shares 90 + 180, one already settled.
    const mkOrder = async (restaurantId, orderId, subtotal, commission, settled) => {
        const _id = oid();
        await FoodOrder.collection.insertOne({
            _id, orderId, userId: ids.user, restaurantId, orderStatus: 'delivered', createdAt: new Date(), riderEarning: 20,
            pricing: { subtotal, packagingFee: 10, restaurantCommission: commission, platformFee: 5, deliveryFee: 30, tax: 8, discount: 0, total: subtotal + 53 },
        });
        await FoodTransaction.collection.insertOne({
            _id: oid(), orderId: _id, restaurantId, status: 'captured',
            amounts: { restaurantShare: subtotal + 10 - commission, restaurantCommission: commission },
            settlement: { isRestaurantSettled: settled },
        });
    };
    await mkOrder(ids.rA, 'FOD-1', 100, 20, false); // share 90
    await mkOrder(ids.rA, 'FOD-2', 200, 30, true);  // share 180 (already settled)
    await FoodRestaurantWithdrawal.collection.insertOne({ _id: oid(), restaurantId: ids.rA, amount: 40, status: 'pending', createdAt: new Date() });
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

test('wallet: available = unsettled share minus pending withdrawal; totals add up', opts, async () => {
    const res = await svc.getRestaurantWallets({});
    const alpha = res.wallets.find((w) => w.name === 'Alpha Kitchen');
    assert.equal(alpha.deliveredOrders, 2);
    assert.equal(alpha.totalEarning, 270);
    assert.equal(alpha.commission, 50);
    assert.equal(alpha.pendingWithdrawal, 40);
    assert.equal(alpha.availableBalance, 50); // 90 unsettled - 40 pending
    assert.equal(res.summary.availableBalance, 50);
    // Restaurants with no money history still list, at zero.
    assert.equal(res.wallets.find((w) => w.name === 'Beta Bakes').availableBalance, 0);
    assert.equal((await svc.getRestaurantWallets({ search: 'gamma' })).wallets.length, 1);
});

test('restaurant earning: per order = food + packaging - commission', opts, async () => {
    const res = await svc.getRestaurantEarnings({ period: 'all' });
    assert.equal(res.summary.totalOrders, 2);
    assert.equal(res.summary.totalEarnings, 270);
    assert.equal(res.summary.totalCommission, 50);
    const one = res.earnings.find((e) => e.orderId === 'FOD-1');
    assert.equal(one.amount, 90);
    assert.equal(one.restaurantName, 'Alpha Kitchen');
});

test('admin earning: income minus deductions', opts, async () => {
    const res = await svc.getAdminEarnings({});
    // per order: commission + platform 5 + delivery 30 + tax 8; two orders
    assert.equal(res.summary.income.commission, 50);
    assert.equal(res.summary.income.platformFee, 10);
    assert.equal(res.summary.income.deliveryFee, 60);
    assert.equal(res.summary.income.taxes, 16);
    assert.equal(res.summary.income.total, 136);
    assert.equal(res.summary.deductions.riderPayouts, 40);
    assert.equal(res.summary.netEarning, 96);
    assert.equal(res.orders.length, 2);
});

test('top restaurants: save keeps order, rejects duplicates, takeaway needs takeaway-enabled', opts, async () => {
    const saved = await svc.saveTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'delivery', restaurantIds: [String(ids.rB), String(ids.rA)] });
    assert.deepEqual(saved.restaurantIds, [String(ids.rB), String(ids.rA)]);
    const view = await svc.getTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'delivery' });
    assert.equal(view.restaurants.find((r) => r.restaurantName === 'Beta Bakes').rank, 1);
    assert.equal(view.restaurants.find((r) => r.restaurantName === 'Alpha Kitchen').rank, 2);
    assert.equal(view.restaurants.find((r) => r.restaurantName === 'Gamma Grill').rank, null);

    await assert.rejects(svc.saveTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'delivery', restaurantIds: [String(ids.rA), String(ids.rA)] }), /twice/);
    await assert.rejects(svc.saveTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'takeaway', restaurantIds: [String(ids.rB)] }), /not valid/);
    const tw = await svc.getTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'takeaway' });
    assert.deepEqual(tw.restaurants.map((r) => r.restaurantName).sort(), ['Alpha Kitchen', 'Gamma Grill']);
    assert.deepEqual(await svc.getTopRestaurantIds(String(ids.zone), 'delivery'), [String(ids.rB), String(ids.rA)]);
    const many = Array.from({ length: 11 }, () => String(oid()));
    await assert.rejects(svc.saveTopRestaurantsForAdmin({ zoneId: String(ids.zone), type: 'delivery', restaurantIds: many }), /maximum/);
});
