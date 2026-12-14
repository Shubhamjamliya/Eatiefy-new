// Online + Android: ask for "Display over other apps" so the new-order card (lib/offerCard) can pop up on
// top of any app while this app is closed. Re-checked every time the app comes back.
import { BellRing } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { getOfferCardPermissions, openOverlaySettings } from "../../lib/offerCard";
import { tw } from "../../theme/tokens";
import Text from "../ui/Text";

export default function OfferCardPermissionBanner({ style }) {
  const [perm, setPerm] = useState(() => getOfferCardPermissions());
  const [hidden, setHidden] = useState(false);

  const refresh = useCallback(() => setPerm(getOfferCardPermissions()), []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!perm || hidden) return null;

  // Only "Display over other apps" is asked for here; battery and full-screen prompts were removed.
  if (perm.overlay) return null;
  const step = {
    title: "Show new orders on top of any app",
    body: 'Allow "Display over other apps" so a new order card with Accept / Reject pops up even when the app is closed.',
    action: "Allow",
    onPress: openOverlaySettings,
  };

  return (
    <View style={[styles.card, style]}>
      <View style={styles.icon}>
        <BellRing size={20} color="#0a8f61" />
      </View>
      <View style={styles.texts}>
        <Text style={styles.title}>{step.title}</Text>
        <Text style={styles.body}>{step.body}</Text>
        <View style={styles.row}>
          <Pressable onPress={() => setHidden(true)} style={({ pressed }) => [styles.later, pressed && styles.pressed]}>
            <Text style={styles.laterText}>Later</Text>
          </Pressable>
          <Pressable onPress={step.onPress} style={({ pressed }) => [styles.allow, pressed && styles.pressed]}>
            <Text style={styles.allowText}>{step.action}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#bbf7d0",
    backgroundColor: "rgba(255,255,255,0.97)",
    paddingHorizontal: 14,
    paddingVertical: 12,
    boxShadow: "0px 20px 25px -5px rgba(0,0,0,0.1)",
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#d1fae5",
    alignItems: "center",
    justifyContent: "center",
  },
  texts: { flex: 1 },
  title: { fontSize: 14, fontWeight: "800", color: tw.gray900 },
  body: { marginTop: 2, fontSize: 12, lineHeight: 17, color: tw.gray600 },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 10 },
  later: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  laterText: { fontSize: 13, fontWeight: "700", color: tw.gray600 },
  allow: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, backgroundColor: "#0a8f61" },
  allowText: { fontSize: 13, fontWeight: "800", color: "#ffffff" },
  pressed: { opacity: 0.8 },
});
