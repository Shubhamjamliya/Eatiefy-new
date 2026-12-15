import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Share2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { deliveryAPI } from '@food/api';
import useDeliveryBackNavigation from '../../hooks/useDeliveryBackNavigation';

/**
 * ReferAndEarnV2 - rider shares a link / code; the reward is paid when the invited rider is approved.
 */
export const ReferAndEarnV2 = () => {
  const goBack = useDeliveryBackNavigation();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ referralCount: 0, totalReferralEarnings: 0, rewardAmount: 0 });
  const [code, setCode] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [statsRes, profileRes] = await Promise.all([
          deliveryAPI.getReferralStats(),
          deliveryAPI.getProfile(),
        ]);
        if (cancelled) return;
        const s = statsRes?.data?.data?.stats || {};
        setStats({
          referralCount: Number(s.referralCount) || 0,
          totalReferralEarnings: Number(s.totalReferralEarnings) || 0,
          rewardAmount: Number(s.rewardAmount) || 0,
        });
        const profile = profileRes?.data?.data?.profile || profileRes?.data?.data?.user || {};
        setCode(String(profile?.referralCode || profile?._id || profile?.id || ''));
      } catch {
        if (!cancelled) toast.error('Failed to load referral details');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const link = useMemo(
    () => (code ? `${window.location.origin}/food/delivery/signup?ref=${encodeURIComponent(code)}` : ''),
    [code],
  );
  const rewardText = stats.rewardAmount > 0 ? `₹${stats.rewardAmount}` : 'rewards';

  const copy = async (text, label) => {
    try {
      await navigator.clipboard?.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Unable to copy');
    }
  };

  const share = async () => {
    if (!link) return;
    const text = `Join as a delivery partner and earn ${rewardText}.`;
    try {
      if (navigator.share) await navigator.share({ title: 'Delivery referral', text, url: link });
      else window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}`, '_blank', 'noopener,noreferrer');
    } catch { /* user cancelled */ }
  };

  return (
    <div className="min-h-screen bg-gray-50 font-poppins">
      <div className="bg-white px-4 py-5 flex items-center gap-4 fixed top-0 w-full z-50 shadow-sm">
        <button onClick={goBack}><ArrowLeft className="w-6 h-6" /></button>
        <h1 className="text-xl font-black">Refer & Earn</h1>
      </div>

      <div className="pt-24 px-4 pb-10 space-y-4">
        <div className="bg-white rounded-2xl p-5 shadow-sm">
          <p className="text-sm text-gray-600">
            Invite other riders to join. You earn {rewardText} when your invited rider is approved.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="text-[11px] text-gray-500">Reward per rider</p>
              <p className="text-lg font-bold text-green-700">₹{stats.rewardAmount}</p>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="text-[11px] text-gray-500">Total earned</p>
              <p className="text-lg font-bold text-green-700">₹{stats.totalReferralEarnings}</p>
            </div>
          </div>

          <button
            onClick={share}
            disabled={loading || !link}
            className="w-full mt-4 h-12 rounded-xl bg-black text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" /> Share invite
          </button>

          {code ? (
            <div className="mt-3 rounded-xl bg-gray-50 p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-gray-500">Your referral code</p>
                <p className="text-sm font-bold text-gray-900 break-all">{code}</p>
              </div>
              <button onClick={() => copy(code, 'Code')} className="shrink-0 p-2 rounded-lg bg-white border border-gray-200">
                <Copy className="w-4 h-4" />
              </button>
            </div>
          ) : null}
        </div>

        <button
          onClick={() => navigate('/food/delivery/profile/your-referrals')}
          className="w-full bg-white rounded-2xl p-4 shadow-sm flex items-center justify-between"
        >
          <span className="flex items-center gap-3 font-bold text-gray-900">
            <Users className="w-5 h-5" /> Your Referrals
          </span>
          <span className="text-sm text-gray-500">{stats.referralCount} joined</span>
        </button>
      </div>
    </div>
  );
};

export default ReferAndEarnV2;
