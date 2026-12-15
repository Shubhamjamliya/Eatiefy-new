import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodDeliveryPartner } from '../models/deliveryPartner.model.js';
import { FoodReferralSettings } from '../../admin/models/referralSettings.model.js';
import { DeliveryBonusTransaction } from '../../admin/models/deliveryBonusTransaction.model.js';
import { FoodReferralLog } from '../../admin/models/referralLog.model.js';

export const getDeliveryReferralStats = async (deliveryPartnerId) => {
    const id = String(deliveryPartnerId || '');
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('Delivery partner not found');
    }
    const oid = new mongoose.Types.ObjectId(id);
    const [partner, settingsDoc, bonusAgg] = await Promise.all([
        FoodDeliveryPartner.findById(oid).select('_id referralCount referralCode').lean(),
        FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean(),
        DeliveryBonusTransaction.aggregate([
            { $match: { deliveryPartnerId: oid, reference: { $regex: /referral/i } } },
            { $group: { _id: null, total: { $sum: '$amount' } } }
        ])
    ]);

    const totalReferralEarnings = bonusAgg?.[0] ? Number(bonusAgg[0].total) : 0;

    return {
        referralCount: Number(partner?.referralCount) || 0,
        totalReferralEarnings,
        rewardAmount: Math.max(0, Number(settingsDoc?.referralRewardDelivery) || 0)
    };
};


/** Stats plus the list of riders this partner invited ("Your Referrals"). */
export const getDeliveryReferralDetails = async (deliveryPartnerId) => {
    const stats = await getDeliveryReferralStats(deliveryPartnerId);
    const oid = new mongoose.Types.ObjectId(String(deliveryPartnerId));
    const logs = await FoodReferralLog.find({ referrerId: oid, role: 'DELIVERY_PARTNER' })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
    const refereeIds = logs.map((l) => l.refereeId).filter(Boolean);
    const referees = refereeIds.length
        ? await FoodDeliveryPartner.find({ _id: { $in: refereeIds } }).select('_id name phone').lean()
        : [];
    const byId = new Map(referees.map((r) => [String(r._id), r]));
    const invitedFriends = logs.map((log) => {
        const r = byId.get(String(log.refereeId));
        const phone = String(r?.phone || '');
        return {
            id: String(log._id),
            name: String(r?.name || '').trim() || 'Rider',
            phone: phone ? `${phone.slice(0, Math.min(3, phone.length))}${'*'.repeat(Math.max(phone.length - 5, 0))}${phone.slice(-2)}` : '',
            status: String(log.status || 'pending'),
            reason: String(log.reason || ''),
            rewardAmount: Math.max(0, Number(log.rewardAmount) || 0),
            earnedAmount: log.status === 'credited' ? Math.max(0, Number(log.rewardAmount) || 0) : 0,
            invitedAt: log.createdAt || null
        };
    });
    return {
        stats: {
            ...stats,
            totalInvited: invitedFriends.length,
            creditedCount: invitedFriends.filter((f) => f.status === 'credited').length,
            pendingCount: invitedFriends.filter((f) => f.status === 'pending').length,
            rejectedCount: invitedFriends.filter((f) => f.status === 'rejected').length
        },
        invitedFriends
    };
};
