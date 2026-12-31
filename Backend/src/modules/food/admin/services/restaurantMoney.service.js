/**
 * Admin money views for restaurants: Restaurant Wallet, Restaurant Earning, Admin Earning,
 * plus the curated "Top Restaurants" lists. Money comes from the ledger (FoodTransaction) and
 * delivered orders, exactly as the restaurant app's finance screen does, so the numbers agree.
 */
import mongoose from 'mongoose';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodRestaurantWithdrawal } from '../../restaurant/models/foodRestaurantWithdrawal.model.js';
import { FoodOnboardingPayment } from '../../restaurant/models/onboardingPayment.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import { FoodTransaction } from '../../orders/models/foodTransaction.model.js';
import { DeliveryBonusTransaction } from '../models/deliveryBonusTransaction.model.js';
import { FoodEarningAddonHistory } from '../models/earningAddonHistory.model.js';
import { FoodReferralLog } from '../models/referralLog.model.js';
import { FoodTopRestaurant } from '../models/topRestaurant.model.js';
import '../models/zone.model.js'; // registers FoodZone, which the restaurant populate below needs
import { ValidationError } from '../../../../core/auth/errors.js';

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** ObjectId for a real zone id; null for "", "all" or junk. */
const parseZoneFilter = (value) => {
    const raw = String(value || '').trim();
    if (!raw || raw === 'all' || !mongoose.Types.ObjectId.isValid(raw)) return null;
    return new mongoose.Types.ObjectId(raw);
};
const getRestaurantIdsInZone = (zoneOid) => FoodRestaurant.distinct('_id', { zoneId: zoneOid });
const getDeliveryPartnerIdsInZone = (zoneOid) => FoodDeliveryPartner.distinct('_id', { zoneId: zoneOid });

/** {start, end} for ?fromDate&toDate, else ?period=today|week|month, else null (all time). */
const resolveDateRange = (query = {}) => {
    const from = query.fromDate ? new Date(query.fromDate) : null;
    const to = query.toDate ? new Date(query.toDate) : null;
    const validFrom = from && !Number.isNaN(from.getTime()) ? from : null;
    const validTo = to && !Number.isNaN(to.getTime()) ? to : null;
    if (validFrom || validTo) {
        const start = validFrom ? new Date(validFrom) : new Date(0);
        start.setHours(0, 0, 0, 0);
        const end = validTo ? new Date(validTo) : new Date();
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }
    const now = new Date();
    const period = String(query.period || 'all').trim().toLowerCase();
    if (period === 'today') {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }
    if (period === 'week') {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        start.setDate(start.getDate() - start.getDay());
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }
    if (period === 'month') {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        return { start, end };
    }
    return null;
};

// ----- Restaurant Wallet -----

/**
 * Per restaurant: unsettled shares of delivered orders, minus withdrawals that are pending
 * or approved - the same rule as the restaurant app's finance screen.
 */
async function computeRestaurantWalletTotals(restaurantIds) {
    if (!restaurantIds.length) return { earnings: new Map(), withdrawals: new Map() };

    const [earningRows, withdrawalRows] = await Promise.all([
        FoodTransaction.aggregate([
            { $match: { restaurantId: { $in: restaurantIds }, status: { $in: ['captured', 'authorized'] } } },
            {
                $lookup: {
                    from: FoodOrder.collection.name,
                    localField: 'orderId',
                    foreignField: '_id',
                    as: 'order'
                }
            },
            { $match: { 'order.orderStatus': { $in: ['delivered', 'completed'] } } },
            {
                $group: {
                    _id: '$restaurantId',
                    deliveredOrders: { $sum: 1 },
                    totalEarning: { $sum: { $ifNull: ['$amounts.restaurantShare', 0] } },
                    commission: { $sum: { $ifNull: ['$amounts.restaurantCommission', 0] } },
                    unsettledEarning: {
                        $sum: {
                            $cond: [
                                { $eq: ['$settlement.isRestaurantSettled', true] },
                                0,
                                { $ifNull: ['$amounts.restaurantShare', 0] }
                            ]
                        }
                    }
                }
            }
        ]),
        FoodRestaurantWithdrawal.aggregate([
            { $match: { restaurantId: { $in: restaurantIds } } },
            {
                $group: {
                    _id: { restaurantId: '$restaurantId', status: { $toLower: { $trim: { input: '$status' } } } },
                    total: { $sum: '$amount' }
                }
            }
        ])
    ]);

    const earnings = new Map(earningRows.map((row) => [String(row._id), row]));
    const withdrawals = new Map();
    for (const row of withdrawalRows) {
        const key = String(row._id.restaurantId);
        const entry = withdrawals.get(key) || {};
        entry[row._id.status] = row.total;
        withdrawals.set(key, entry);
    }
    return { earnings, withdrawals };
}

/**
 * Restaurant wallets with totals over every matching restaurant (not only the returned page).
 * Lists approved restaurants plus any other restaurant that has money history, so a balance
 * does not disappear while a profile change is waiting for approval.
 */
export async function getRestaurantWallets(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 500);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);

    const [idsWithOrders, idsWithWithdrawals] = await Promise.all([
        FoodTransaction.distinct('restaurantId', { status: { $in: ['captured', 'authorized'] } }),
        FoodRestaurantWithdrawal.distinct('restaurantId')
    ]);

    const conditions = [{ $or: [{ status: 'approved' }, { _id: { $in: [...idsWithOrders, ...idsWithWithdrawals] } }] }];

    const zoneOid = parseZoneFilter(query.zoneId);
    if (zoneOid) conditions.push({ zoneId: zoneOid });

    const search = String(query.search || '').trim().slice(0, 80);
    if (search) {
        const regex = new RegExp(escapeRegex(search), 'i');
        conditions.push({
            $or: [{ restaurantName: regex }, { ownerName: regex }, { ownerPhone: regex }, { primaryContactNumber: regex }]
        });
    }

    const restaurants = await FoodRestaurant.find({ $and: conditions })
        .select('restaurantName ownerName ownerPhone primaryContactNumber status')
        .lean();

    const { earnings, withdrawals } = await computeRestaurantWalletTotals(restaurants.map((r) => r._id));

    const rows = restaurants.map((r) => {
        const key = String(r._id);
        const earned = earnings.get(key);
        const withdrawn = withdrawals.get(key);
        const totalWithdrawn = roundMoney(withdrawn?.approved);
        const pendingWithdrawal = roundMoney(withdrawn?.pending);
        return {
            restaurantId: key,
            name: r.restaurantName || '',
            ownerName: r.ownerName || '',
            phone: r.ownerPhone || r.primaryContactNumber || '',
            status: r.status,
            deliveredOrders: earned?.deliveredOrders || 0,
            totalEarning: roundMoney(earned?.totalEarning),
            commission: roundMoney(earned?.commission),
            totalWithdrawn,
            pendingWithdrawal,
            availableBalance: roundMoney(
                Math.max(0, (Number(earned?.unsettledEarning) || 0) - totalWithdrawn - pendingWithdrawal)
            )
        };
    });

    // Money owed first, then the busiest, then by name.
    rows.sort((a, b) =>
        b.availableBalance - a.availableBalance ||
        b.totalEarning - a.totalEarning ||
        a.name.localeCompare(b.name)
    );

    const sum = (field) => roundMoney(rows.reduce((total, row) => total + row[field], 0));

    return {
        wallets: rows.slice((page - 1) * limit, page * limit),
        summary: {
            availableBalance: sum('availableBalance'),
            totalEarning: sum('totalEarning'),
            commission: sum('commission'),
            totalWithdrawn: sum('totalWithdrawn'),
            pendingWithdrawal: sum('pendingWithdrawal'),
            deliveredOrders: rows.reduce((total, row) => total + row.deliveredOrders, 0)
        },
        pagination: { total: rows.length, page, limit, pages: Math.ceil(rows.length / limit) || 1 }
    };
}

// ----- Restaurant Earning (per delivered order) -----

export async function getRestaurantEarnings(query = {}) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(1000, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const filter = { orderStatus: 'delivered' };
    const range = resolveDateRange(query);
    if (range) filter.createdAt = { $gte: range.start, $lte: range.end };

    if (query.restaurantId && mongoose.Types.ObjectId.isValid(query.restaurantId)) {
        filter.restaurantId = new mongoose.Types.ObjectId(query.restaurantId);
    } else {
        // Exclude orders whose restaurant no longer exists.
        filter.restaurantId = { $in: await FoodRestaurant.distinct('_id') };
    }

    const zoneOid = parseZoneFilter(query.zoneId);
    if (zoneOid) {
        const restaurantIds = await getRestaurantIdsInZone(zoneOid);
        filter.$and = [...(filter.$and || []), { restaurantId: { $in: restaurantIds } }];
    }

    const search = String(query.search || '').trim().slice(0, 80);
    if (search) {
        const regex = new RegExp(escapeRegex(search), 'i');
        const restaurants = await FoodRestaurant.find({
            $or: [{ restaurantName: regex }, { name: regex }, { phone: regex }, { ownerPhone: regex }, { primaryContactNumber: regex }]
        }).select('_id').limit(200).lean();
        const searchOr = [{ orderId: regex }];
        if (restaurants.length) searchOr.push({ restaurantId: { $in: restaurants.map((r) => r._id) } });
        filter.$and = [...(filter.$and || []), { $or: searchOr }];
    }

    const [orders, total, earningsAgg, distinctRestaurants] = await Promise.all([
        FoodOrder.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('orderId orderStatus createdAt pricing restaurantId zoneId')
            .populate({
                path: 'restaurantId',
                select: 'restaurantName name phone ownerPhone primaryContactNumber zoneId',
                populate: { path: 'zoneId', select: 'name zoneName' }
            })
            .lean(),
        FoodOrder.countDocuments(filter),
        FoodOrder.aggregate([
            { $match: filter },
            {
                $project: {
                    baseSubtotal: { $ifNull: ['$pricing.baseSubtotal', { $ifNull: ['$pricing.subtotal', 0] }] },
                    packagingFee: { $ifNull: ['$pricing.packagingFee', 0] },
                    commission: { $ifNull: ['$pricing.restaurantCommission', 0] },
                    orderTotal: { $ifNull: ['$pricing.total', 0] }
                }
            },
            {
                $project: {
                    orderTotal: 1,
                    baseSubtotal: 1,
                    packagingFee: 1,
                    commission: 1,
                    restaurantEarning: {
                        $max: [0, { $subtract: [{ $add: ['$baseSubtotal', '$packagingFee'] }, '$commission'] }]
                    }
                }
            },
            {
                $group: {
                    _id: null,
                    totalEarnings: { $sum: '$restaurantEarning' },
                    totalOrders: { $sum: 1 },
                    totalOrderAmount: { $sum: '$orderTotal' },
                    totalFoodAmount: { $sum: '$baseSubtotal' },
                    totalPackagingFee: { $sum: '$packagingFee' },
                    totalCommission: { $sum: '$commission' }
                }
            }
        ]),
        FoodOrder.distinct('restaurantId', filter)
    ]);

    const earnings = orders.map((order) => {
        const restaurant = order?.restaurantId;
        const pricing = order?.pricing || {};
        const baseSubtotal = Number(pricing.baseSubtotal ?? pricing.subtotal ?? 0) || 0;
        const packagingFee = Number(pricing.packagingFee ?? 0) || 0;
        const commission = Number(pricing.restaurantCommission ?? 0) || 0;
        const zone = restaurant?.zoneId;
        return {
            transactionId: String(order._id),
            orderId: order.orderId || 'N/A',
            restaurantId: restaurant?._id ? String(restaurant._id) : null,
            restaurantName: restaurant?.restaurantName || restaurant?.name || 'N/A',
            restaurantPhone: restaurant?.phone || restaurant?.ownerPhone || restaurant?.primaryContactNumber || 'N/A',
            zoneName: zone?.name || zone?.zoneName || 'N/A',
            zoneId: zone?._id ? String(zone._id) : null,
            amount: Math.max(0, roundMoney(baseSubtotal + packagingFee - commission)),
            baseSubtotal,
            packagingFee,
            commission,
            orderTotal: Number(pricing.total || 0) || 0,
            orderStatus: order?.orderStatus || 'N/A',
            createdAt: order?.createdAt || null
        };
    });

    const agg = earningsAgg?.[0] || {};
    return {
        earnings,
        summary: {
            totalRestaurants: (distinctRestaurants || []).filter(Boolean).length,
            totalEarnings: roundMoney(agg.totalEarnings),
            totalOrders: Number(agg.totalOrders || 0),
            totalOrderAmount: roundMoney(agg.totalOrderAmount),
            totalFoodAmount: roundMoney(agg.totalFoodAmount),
            totalPackagingFee: roundMoney(agg.totalPackagingFee),
            totalCommission: roundMoney(agg.totalCommission)
        },
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 }
    };
}

// ----- Admin (platform) earnings -----

/**
 * What the platform itself earns, and what it pays out of that.
 *
 * Income (delivered orders): restaurant commission + platform fee + delivery fee collected +
 * taxes collected, plus restaurant onboarding ("subscription") fees.
 * Deductions: rider payouts (base earning + Eatiefy incentive), coupon discounts, delivery
 * partner bonuses, credited earning-addon rewards and referral rewards. Net = income - deductions.
 * Restaurant payouts (food value) are not the admin's money and appear in neither side.
 */
export async function getAdminEarnings(query = {}) {
    const r2 = roundMoney;
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const range = resolveDateRange(query);
    const zoneOid = parseZoneFilter(query.zoneId);
    const [zoneRestaurantIds, zonePartnerIds] = zoneOid
        ? await Promise.all([getRestaurantIdsInZone(zoneOid), getDeliveryPartnerIdsInZone(zoneOid)])
        : [null, null];

    const orderFilter = { orderStatus: 'delivered' };
    if (range) orderFilter.createdAt = { $gte: range.start, $lte: range.end };
    if (zoneRestaurantIds) orderFilter.restaurantId = { $in: zoneRestaurantIds };

    const dateMatch = (field) => (range ? { [field]: { $gte: range.start, $lte: range.end } } : {});
    const partnerMatch = zonePartnerIds ? { deliveryPartnerId: { $in: zonePartnerIds } } : {};
    const sum = (path) => ({ $sum: { $ifNull: [path, 0] } });

    const [orderAgg, orders, totalOrders, bonusAgg, addonAgg, referralAgg, onboardingAgg] = await Promise.all([
        FoodOrder.aggregate([
            { $match: orderFilter },
            {
                $group: {
                    _id: null,
                    orders: { $sum: 1 },
                    orderValue: sum('$pricing.total'),
                    foodSales: { $sum: { $ifNull: ['$pricing.baseSubtotal', { $ifNull: ['$pricing.subtotal', 0] }] } },
                    commission: sum('$pricing.restaurantCommission'),
                    platformFee: sum('$pricing.platformFee'),
                    priceMarkup: sum('$pricing.markupTotal'),
                    deliveryFee: sum('$pricing.deliveryFee'),
                    tax: sum('$pricing.tax'),
                    discount: sum('$pricing.discount'),
                    riderPayout: sum('$riderEarning'),
                    riderIncentive: sum('$eatiefyIncentive.amount')
                }
            }
        ]),
        FoodOrder.find(orderFilter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('orderId createdAt pricing riderEarning restaurantId')
            .populate('restaurantId', 'restaurantName name')
            .lean(),
        FoodOrder.countDocuments(orderFilter),
        DeliveryBonusTransaction.aggregate([
            { $match: { ...dateMatch('createdAt'), ...partnerMatch } },
            { $group: { _id: null, total: sum('$amount'), count: { $sum: 1 } } }
        ]),
        FoodEarningAddonHistory.aggregate([
            { $match: { status: 'credited', ...dateMatch('creditedAt'), ...partnerMatch } },
            { $group: { _id: null, total: sum('$earningAmount'), count: { $sum: 1 } } }
        ]),
        // Referral rewards belong to users, who have no zone, so they can't be zone-filtered.
        zoneOid
            ? Promise.resolve([])
            : FoodReferralLog.aggregate([
                { $match: { status: 'credited', ...dateMatch('updatedAt') } },
                { $group: { _id: null, total: sum('$rewardAmount'), count: { $sum: 1 } } }
            ]),
        // Restaurant onboarding ("subscription") fees actually collected.
        FoodOnboardingPayment.aggregate([
            {
                $match: {
                    status: 'paid',
                    ...dateMatch('paidAt'),
                    ...(zoneOid ? { $or: [{ zoneId: zoneOid }, { restaurantId: { $in: zoneRestaurantIds || [] } }] } : {})
                }
            },
            { $group: { _id: null, totalPaise: sum('$amountPaise'), count: { $sum: 1 } } }
        ])
    ]);

    const o = orderAgg?.[0] || {};
    const income = {
        commission: r2(o.commission),
        priceMarkup: r2(o.priceMarkup),
        platformFee: r2(o.platformFee),
        deliveryFee: r2(o.deliveryFee),
        taxes: r2(o.tax),
        subscription: r2(Number(onboardingAgg?.[0]?.totalPaise || 0) / 100)
    };
    income.total = r2(Object.values(income).reduce((a, b) => a + b, 0));

    const deductions = {
        riderPayouts: r2(o.riderPayout),
        couponDiscounts: r2(o.discount),
        deliveryBonuses: r2(bonusAgg?.[0]?.total),
        earningAddonRewards: r2(addonAgg?.[0]?.total),
        referralRewards: r2(referralAgg?.[0]?.total)
    };
    deductions.total = r2(Object.values(deductions).reduce((a, b) => a + b, 0));

    const n = (v) => Number(v) || 0;
    const rows = orders.map((order) => {
        const p = order.pricing || {};
        const commission = n(p.restaurantCommission);
        const platformFee = n(p.platformFee);
        const deliveryFee = n(p.deliveryFee);
        const tax = n(p.tax);
        const rider = n(order.riderEarning);
        const discount = n(p.discount);
        const priceMarkup = n(p.markupTotal);
        return {
            id: String(order._id),
            orderId: order.orderId || 'N/A',
            restaurant: order.restaurantId?.restaurantName || order.restaurantId?.name || 'N/A',
            createdAt: order.createdAt || null,
            orderValue: r2(p.total),
            commission: r2(commission),
            priceMarkup: r2(priceMarkup),
            platformFee: r2(platformFee),
            deliveryFee: r2(deliveryFee),
            taxes: r2(tax),
            riderPayout: r2(rider),
            couponDiscount: r2(discount),
            net: r2(commission + priceMarkup + platformFee + deliveryFee + tax - rider - discount)
        };
    });

    return {
        summary: {
            income,
            deductions,
            netEarning: r2(income.total - deductions.total),
            orders: { delivered: Number(o.orders || 0), orderValue: r2(o.orderValue), foodSales: r2(o.foodSales) },
            riderIncentive: r2(o.riderIncentive),
            subscriptionPayments: Number(onboardingAgg?.[0]?.count || 0),
            counts: {
                deliveryBonuses: Number(bonusAgg?.[0]?.count || 0),
                earningAddonRewards: Number(addonAgg?.[0]?.count || 0),
                referralRewards: Number(referralAgg?.[0]?.count || 0)
            }
        },
        orders: rows,
        pagination: { page, limit, total: totalOrders, pages: Math.ceil(totalOrders / limit) || 1 },
        filters: {
            zoneId: zoneOid ? String(zoneOid) : null,
            from: range?.start || null,
            to: range?.end || null,
            notZoneFiltered: zoneOid ? ['referralRewards'] : []
        }
    };
}

// ----- Top Restaurants (admin curated, per zone + type) -----
const TOP_RESTAURANT_TYPES = ['delivery', 'takeaway'];
export const MAX_TOP_RESTAURANTS = 10;

const normalizeTopType = (value) => {
    const t = String(value || 'delivery').trim().toLowerCase();
    return TOP_RESTAURANT_TYPES.includes(t) ? t : 'delivery';
};

/** Candidate restaurants for a zone (+ type) with each one's current top rank (1-based), if curated. */
export async function getTopRestaurantsForAdmin(query = {}) {
    const zoneIdRaw = String(query.zoneId || '').trim();
    if (!zoneIdRaw || !mongoose.Types.ObjectId.isValid(zoneIdRaw)) {
        throw new ValidationError('A valid zoneId is required');
    }
    const type = normalizeTopType(query.type);
    const zoneObjectId = new mongoose.Types.ObjectId(zoneIdRaw);

    const filter = { status: 'approved', zoneId: zoneObjectId };
    if (type === 'takeaway') filter['takeawaySettings.isEnabled'] = true;

    const [restaurants, topDoc] = await Promise.all([
        FoodRestaurant.find(filter)
            .select('restaurantName location area city profileImage status ownerName ownerPhone zoneId rating totalRatings takeawaySettings')
            .populate('zoneId', 'name zoneName')
            .lean(),
        FoodTopRestaurant.findOne({ zoneId: zoneObjectId, type }).lean()
    ]);

    const rankMap = new Map();
    (Array.isArray(topDoc?.restaurants) ? topDoc.restaurants : []).forEach((id, index) => rankMap.set(String(id), index + 1));

    return {
        type,
        zoneId: zoneIdRaw,
        maxTop: MAX_TOP_RESTAURANTS,
        restaurants: restaurants.map((r) => ({ ...r, rank: rankMap.get(String(r._id)) || null }))
    };
}

/**
 * Saves the ordered top list for a zone + type (index 0 = #Top1). Ids must be unique, within
 * the limit, and approved restaurants in that zone (takeaway-enabled for the takeaway list).
 */
export async function saveTopRestaurantsForAdmin(body = {}, adminId = null) {
    const zoneIdRaw = String(body.zoneId || '').trim();
    if (!zoneIdRaw || !mongoose.Types.ObjectId.isValid(zoneIdRaw)) {
        throw new ValidationError('A valid zoneId is required');
    }
    const type = normalizeTopType(body.type);
    const zoneObjectId = new mongoose.Types.ObjectId(zoneIdRaw);

    const rawIds = Array.isArray(body.restaurantIds) ? body.restaurantIds : [];
    if (rawIds.length > MAX_TOP_RESTAURANTS) {
        throw new ValidationError(`You can select a maximum of ${MAX_TOP_RESTAURANTS} top restaurants`);
    }

    const ids = [];
    const seen = new Set();
    for (const raw of rawIds) {
        const idStr = String(raw || '').trim();
        if (!mongoose.Types.ObjectId.isValid(idStr)) throw new ValidationError('Invalid restaurant id in top list');
        if (seen.has(idStr)) throw new ValidationError('A restaurant cannot appear twice in the top list');
        seen.add(idStr);
        ids.push(idStr);
    }

    if (ids.length > 0) {
        const validFilter = {
            _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
            status: 'approved',
            zoneId: zoneObjectId
        };
        if (type === 'takeaway') validFilter['takeawaySettings.isEnabled'] = true;
        if ((await FoodRestaurant.countDocuments(validFilter)) !== ids.length) {
            throw new ValidationError('One or more selected restaurants are not valid for this zone/type');
        }
    }

    const updated = await FoodTopRestaurant.findOneAndUpdate(
        { zoneId: zoneObjectId, type },
        { $set: { restaurants: ids.map((id) => new mongoose.Types.ObjectId(id)), updatedBy: adminId || null } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    return { zoneId: zoneIdRaw, type, restaurantIds: (updated?.restaurants || []).map((id) => String(id)) };
}

/** Curated, ordered restaurant ids for a zone + type; [] when nothing is curated. */
export async function getTopRestaurantIds(zoneId, type) {
    const zoneIdRaw = String(zoneId || '').trim();
    if (!zoneIdRaw || !mongoose.Types.ObjectId.isValid(zoneIdRaw)) return [];
    const doc = await FoodTopRestaurant.findOne({
        zoneId: new mongoose.Types.ObjectId(zoneIdRaw),
        type: normalizeTopType(type)
    }).select('restaurants').lean();
    return Array.isArray(doc?.restaurants) ? doc.restaurants.map((id) => String(id)) : [];
}
