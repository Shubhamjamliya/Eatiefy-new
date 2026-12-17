import { useEffect, useState } from 'react';
import { publicAPI } from '@food/api';

// Admin toggle "Mark as Delivered". Re-read on open, on return to the tab and when `refreshKey` changes.
export function useMarkDeliveredEnabled(refreshKey) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      publicAPI
        .getBusinessSettings()
        .then((res) => alive && setEnabled(res?.data?.data?.deliveryMarkDelivered !== false))
        .catch(() => {});
    };
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', load);
    };
  }, [refreshKey]);

  return enabled;
}
