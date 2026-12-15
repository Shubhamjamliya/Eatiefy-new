import React, { useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { deliveryAPI } from '@food/api';
import useDeliveryBackNavigation from '../../hooks/useDeliveryBackNavigation';

const STATUS = {
  credited: { label: 'Earned', cls: 'bg-green-50 text-green-700' },
  pending: { label: 'Pending', cls: 'bg-amber-50 text-amber-700' },
  rejected: { label: 'Not rewarded', cls: 'bg-red-50 text-red-700' },
};

/** YourReferralsV2 - riders this partner invited and what each earned. */
export const YourReferralsV2 = () => {
  const goBack = useDeliveryBackNavigation();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({});
  const [friends, setFriends] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await deliveryAPI.getReferralDetails();
        if (cancelled) return;
        setStats(res?.data?.data?.stats || {});
        setFriends(res?.data?.data?.invitedFriends || []);
      } catch {
        if (!cancelled) toast.error('Failed to load referrals');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 font-poppins">
      <div className="bg-white px-4 py-5 flex items-center gap-4 fixed top-0 w-full z-50 shadow-sm">
        <button onClick={goBack}><ArrowLeft className="w-6 h-6" /></button>
        <h1 className="text-xl font-black">Your Referrals</h1>
      </div>

      <div className="pt-24 px-4 pb-10 space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Invited', stats.totalInvited || 0],
            ['Earned', stats.creditedCount || 0],
            ['Pending', stats.pendingCount || 0],
          ].map(([label, value]) => (
            <div key={label} className="bg-white rounded-xl p-3 text-center shadow-sm">
              <p className="text-lg font-bold text-gray-900">{value}</p>
              <p className="text-[11px] text-gray-500">{label}</p>
            </div>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : friends.length === 0 ? (
          <p className="text-center text-sm text-gray-500 py-10">You haven&apos;t referred anyone yet.</p>
        ) : (
          <div className="space-y-2">
            {friends.map((f) => {
              const st = STATUS[f.status] || STATUS.pending;
              return (
                <div key={f.id} className="bg-white rounded-xl p-4 shadow-sm flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 truncate">{f.name}</p>
                    <p className="text-xs text-gray-500">
                      {f.phone}{f.invitedAt ? ` · ${new Date(f.invitedAt).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                    {f.earnedAmount > 0 ? <p className="text-sm font-bold text-green-700 mt-1">₹{f.earnedAmount}</p> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default YourReferralsV2;
