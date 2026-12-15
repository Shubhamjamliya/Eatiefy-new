/**
 * Refer & earn: short codes and the commission payout (paid on the friend's first DELIVERED order).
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
const MEMORY_URI = replSet ? replSet.getUri('referral_test') : '';
if (replSet) process.env.MONGODB_URI = MEMORY_URI;

const oid = () => new mongoose.Types.ObjectId();
let svc, auth, FoodUser, FoodReferralSettings, FoodReferralLog, FoodUserWallet;

before(async () => {
    if (!replSet) return;
    await mongoose.connect(MEMORY_URI);
    svc = await import('../src/modules/food/user/services/userReferral.service.js');
    auth = await import('../src/core/auth/auth.service.js');
    ({ FoodUser } = await import('../src/core/users/user.model.js'));
    ({ FoodReferralSettings } = await import('../src/modules/food/admin/models/referralSettings.model.js'));
    ({ FoodReferralLog } = await import('../src/modules/food/admin/models/referralLog.model.js'));
    ({ FoodUserWallet } = await import('../src/modules/food/user/models/userWallet.model.js'));
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

async function mkUser(extra = {}) {
    const _id = oid();
    await FoodUser.collection.insertOne({ _id, name: 'U', phone: String(Math.floor(9e9 + Math.random() * 1e9)), role: 'USER', isActive: true, ...extra });
    return _id;
}
async function earnedRupees(userId) {
    const w = await FoodUserWallet.findOne({ userId }).lean();
    return (w?.referralEarningsPaise || 0) / 100;
}

test('short codes: 6 chars, no look-alikes, resolvable (case-insensitive) and by long id', opts, async () => {
    const code = await auth.generateUniqueShortReferralCode();
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    const id = await mkUser({ shortReferralCode: code });
    assert.equal(String(await auth.resolveUserReferrerId(code.toLowerCase())), String(id));
    assert.equal(String(await auth.resolveUserReferrerId(String(id))), String(id));
    assert.equal(await auth.resolveUserReferrerId('NOPE99'), null);
});

test('commission: pays % of first delivered order once, nothing before delivery', opts, async () => {
    await FoodReferralSettings.deleteMany({});
    await FoodReferralSettings.create({ referralCommissionPercent: 10, referralLimitUser: 5, isActive: true });
    const referrer = await mkUser();
    const friend = await mkUser({ referredBy: referrer });
    await FoodReferralLog.create({ referrerId: referrer, refereeId: friend, role: 'USER', rewardAmount: 0, status: 'pending' });

    assert.equal(await earnedRupees(referrer), 0);
    const order = { _id: oid(), userId: friend, pricing: { subtotal: 450 } };
    await svc.payUserReferralCommissionOnDelivery(order);
    assert.equal(await earnedRupees(referrer), 45);
    const log = await FoodReferralLog.findOne({ refereeId: friend }).lean();
    assert.equal(log.status, 'credited');
    assert.equal(log.rewardAmount, 45);
    assert.equal(String(log.creditedOrderId), String(order._id));
    assert.equal((await FoodUser.findById(referrer).lean()).referralCount, 1);

    // A second delivered order must not pay again.
    await svc.payUserReferralCommissionOnDelivery({ _id: oid(), userId: friend, pricing: { subtotal: 1000 } });
    assert.equal(await earnedRupees(referrer), 45);
});

test('commission: a customer nobody referred earns the referrer nothing', opts, async () => {
    const stranger = await mkUser();
    await svc.payUserReferralCommissionOnDelivery({ _id: oid(), userId: stranger, pricing: { subtotal: 500 } });
    assert.equal(await FoodReferralLog.countDocuments({ refereeId: stranger }), 0);
});

test('commission: per-referrer limit rejects the extra referral', opts, async () => {
    await FoodReferralSettings.deleteMany({});
    await FoodReferralSettings.create({ referralCommissionPercent: 10, referralLimitUser: 1, isActive: true });
    const referrer = await mkUser();
    const f1 = await mkUser();
    const f2 = await mkUser();
    for (const f of [f1, f2]) await FoodReferralLog.create({ referrerId: referrer, refereeId: f, role: 'USER', rewardAmount: 0, status: 'pending' });
    await svc.payUserReferralCommissionOnDelivery({ _id: oid(), userId: f1, pricing: { subtotal: 200 } });
    await svc.payUserReferralCommissionOnDelivery({ _id: oid(), userId: f2, pricing: { subtotal: 200 } });
    assert.equal(await earnedRupees(referrer), 20);
    const l2 = await FoodReferralLog.findOne({ refereeId: f2 }).lean();
    assert.equal(l2.status, 'rejected');
    assert.equal(l2.reason, 'limit_reached');
});

test('commission off (0%): stays pending and pays nothing', opts, async () => {
    await FoodReferralSettings.deleteMany({});
    await FoodReferralSettings.create({ referralCommissionPercent: 0, referralLimitUser: 5, isActive: true });
    const referrer = await mkUser();
    const friend = await mkUser();
    await FoodReferralLog.create({ referrerId: referrer, refereeId: friend, role: 'USER', rewardAmount: 0, status: 'pending' });
    await svc.payUserReferralCommissionOnDelivery({ _id: oid(), userId: friend, pricing: { subtotal: 300 } });
    assert.equal(await earnedRupees(referrer), 0);
    assert.equal((await FoodReferralLog.findOne({ refereeId: friend }).lean()).status, 'pending');
});

test('stats: old account gets a short code on first read, and commission % is returned', opts, async () => {
    await FoodReferralSettings.deleteMany({});
    await FoodReferralSettings.create({ referralCommissionPercent: 10, isActive: true });
    const id = await mkUser();
    const stats = await svc.getUserReferralStats(String(id));
    assert.match(stats.shortReferralCode, /^[A-Z0-9]{6}$/);
    assert.equal(stats.commissionPercent, 10);
    const again = await svc.getUserReferralStats(String(id));
    assert.equal(again.shortReferralCode, stats.shortReferralCode);
});
