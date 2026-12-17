// Admin toggle "Mark as Delivered". Re-read on open, on return to the app and when `refreshKey` changes.
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { getMarkDeliveredEnabled } from "../../api/content";

let lastKnown = false; // avoids the button blinking in on every remount

export default function useMarkDeliveredEnabled(refreshKey) {
  const [enabled, setEnabled] = useState(lastKnown);

  useEffect(() => {
    let alive = true;
    const load = () =>
      getMarkDeliveredEnabled()
        .then((on) => {
          lastKnown = on;
          if (alive) setEnabled(on);
        })
        .catch(() => {});
    load();
    const sub = AppState.addEventListener("change", (state) => state === "active" && load());
    return () => {
      alive = false;
      sub.remove();
    };
  }, [refreshKey]);

  return enabled;
}
