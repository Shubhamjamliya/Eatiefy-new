// Rider "Your Referrals": riders this partner invited and what each earned.
import { ArrowLeft } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { getReferralDetails } from "../../api";
import { Screen, Text, toast } from "../../components/ui";
import { useAppBack } from "../../navigation/back";
import { tw } from "../../theme/tokens";

const STATUS = {
  credited: { label: "Earned", bg: tw.green50, fg: tw.green600 },
  pending: { label: "Pending", bg: "#fffbeb", fg: "#b45309" },
  rejected: { label: "Not rewarded", bg: tw.red50, fg: tw.red600 },
};

export default function YourReferralsScreen() {
  const goBack = useAppBack();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({});
  const [friends, setFriends] = useState([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await getReferralDetails();
        if (!alive) return;
        setStats(res?.data?.stats || {});
        setFriends(Array.isArray(res?.data?.invitedFriends) ? res.data.invitedFriends : []);
      } catch {
        if (alive) toast.error("Failed to load referrals");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const header = (
    <View style={styles.statRow}>
      {[
        ["Invited", stats.totalInvited || 0],
        ["Earned", stats.creditedCount || 0],
        ["Pending", stats.pendingCount || 0],
      ].map(([label, value]) => (
        <View key={label} style={styles.stat}>
          <Text style={styles.statValue}>{value}</Text>
          <Text style={styles.statLabel}>{label}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <Screen background={tw.gray50}>
      <View style={styles.header}>
        <Pressable onPress={goBack} style={styles.back} hitSlop={6} accessibilityLabel="Back">
          <ArrowLeft size={20} color={tw.gray900} />
        </Pressable>
        <Text heading style={styles.title}>Your Referrals</Text>
      </View>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={friends}
          keyExtractor={(f) => f.id}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>You haven&apos;t referred anyone yet.</Text>}
          renderItem={({ item }) => {
            const st = STATUS[item.status] || STATUS.pending;
            return (
              <View style={styles.item}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.sub}>
                    {item.phone}
                    {item.invitedAt ? ` · ${new Date(item.invitedAt).toLocaleDateString()}` : ""}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <View style={[styles.badge, { backgroundColor: st.bg }]}>
                    <Text style={[styles.badgeText, { color: st.fg }]}>{st.label}</Text>
                  </View>
                  {item.earnedAmount > 0 ? <Text style={styles.earned}>₹{item.earnedAmount}</Text> : null}
                </View>
              </View>
            );
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: tw.gray200,
  },
  back: { padding: 8, borderRadius: 9999 },
  title: { fontSize: 20, fontWeight: "800", color: tw.gray900 },
  list: { padding: 16, gap: 8 },
  statRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
  stat: { flex: 1, backgroundColor: "#ffffff", borderRadius: 12, padding: 12, alignItems: "center" },
  statValue: { fontSize: 18, fontWeight: "700", color: tw.gray900 },
  statLabel: { fontSize: 11, color: tw.gray500 },
  empty: { textAlign: "center", color: tw.gray500, paddingVertical: 40, fontSize: 14 },
  item: { backgroundColor: "#ffffff", borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  name: { fontSize: 15, fontWeight: "700", color: tw.gray900 },
  sub: { fontSize: 12, color: tw.gray500, marginTop: 2 },
  badge: { borderRadius: 9999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: "700" },
  earned: { fontSize: 14, fontWeight: "700", color: tw.green600, marginTop: 4 },
});
