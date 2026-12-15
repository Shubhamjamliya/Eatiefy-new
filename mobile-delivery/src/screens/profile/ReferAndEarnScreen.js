// Rider "Refer & Earn": share a link or code; the reward is paid when the invited rider is approved.
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { ArrowLeft, Copy, Share2, Users } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";
import { getProfile, getReferralStats } from "../../api";
import { ASSET_ORIGIN } from "../../config";
import { Screen, Text, toast } from "../../components/ui";
import { useAppBack } from "../../navigation/back";
import { brand, tw } from "../../theme/tokens";

export default function ReferAndEarnScreen() {
  const goBack = useAppBack();
  const [stats, setStats] = useState({ referralCount: 0, totalReferralEarnings: 0, rewardAmount: 0 });
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [statsRes, profileRes] = await Promise.all([getReferralStats(), getProfile()]);
        if (!alive) return;
        const s = statsRes?.data?.stats || {};
        setStats({
          referralCount: Number(s.referralCount) || 0,
          totalReferralEarnings: Number(s.totalReferralEarnings) || 0,
          rewardAmount: Number(s.rewardAmount) || 0,
        });
        const p = profileRes?.data?.profile || profileRes?.data?.user || {};
        setCode(String(p?.referralCode || p?._id || p?.id || ""));
      } catch {
        if (alive) toast.error("Failed to load referral details");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const link = code ? `${ASSET_ORIGIN}/food/delivery/signup?ref=${encodeURIComponent(code)}` : "";
  const rewardText = stats.rewardAmount > 0 ? `₹${stats.rewardAmount}` : "rewards";

  const share = async () => {
    if (!link) return;
    try {
      await Share.share({
        title: "Delivery referral",
        message: `Join as a delivery partner and earn ${rewardText}. ${link}`,
      });
    } catch {
      /* cancelled */
    }
  };

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(code);
      toast.success("Code copied");
    } catch {
      toast.error("Unable to copy");
    }
  };

  return (
    <Screen background={tw.gray50}>
      <View style={styles.header}>
        <Pressable onPress={goBack} style={styles.back} hitSlop={6} accessibilityLabel="Back">
          <ArrowLeft size={20} color={tw.gray900} />
        </Pressable>
        <Text heading style={styles.title}>Refer & Earn</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.card}>
          <Text style={styles.intro}>
            Invite other riders to join. You earn {rewardText} when your invited rider is approved.
          </Text>
          <View style={styles.twoCol}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Reward per rider</Text>
              <Text style={styles.tileValue}>₹{stats.rewardAmount}</Text>
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Total earned</Text>
              <Text style={styles.tileValue}>₹{stats.totalReferralEarnings}</Text>
            </View>
          </View>
          <Pressable onPress={share} disabled={loading || !link} style={[styles.shareBtn, (loading || !link) && { opacity: 0.5 }]}>
            <Share2 size={16} color="#ffffff" />
            <Text style={styles.shareText}>Share invite</Text>
          </Pressable>
          {code ? (
            <View style={styles.codeBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tileLabel}>Your referral code</Text>
                <Text style={styles.codeValue} selectable>{code}</Text>
              </View>
              <Pressable onPress={copy} style={styles.copyBtn} accessibilityLabel="Copy code">
                <Copy size={16} color={tw.gray900} />
              </Pressable>
            </View>
          ) : null}
        </View>

        <Pressable onPress={() => router.push("/profile/your-referrals")} style={styles.rowCard}>
          <View style={styles.rowLeft}>
            <Users size={20} color={tw.gray900} />
            <Text style={styles.rowTitle}>Your Referrals</Text>
          </View>
          <Text style={styles.rowSub}>{stats.referralCount} joined</Text>
        </Pressable>
      </View>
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
  body: { padding: 16, gap: 12 },
  card: { backgroundColor: "#ffffff", borderRadius: 16, padding: 16 },
  intro: { fontSize: 14, color: tw.gray600 },
  twoCol: { flexDirection: "row", gap: 12, marginTop: 16 },
  tile: { flex: 1, backgroundColor: tw.gray50, borderRadius: 12, padding: 12 },
  tileLabel: { fontSize: 11, color: tw.gray500 },
  tileValue: { fontSize: 18, fontWeight: "700", color: tw.green600 },
  shareBtn: {
    marginTop: 16,
    height: 48,
    borderRadius: 12,
    backgroundColor: brand.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  shareText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  codeBox: { marginTop: 12, backgroundColor: tw.gray50, borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  codeValue: { fontSize: 14, fontWeight: "700", color: tw.gray900 },
  copyBtn: { padding: 10, borderRadius: 10, backgroundColor: "#ffffff", borderWidth: 1, borderColor: tw.gray200 },
  rowCard: { backgroundColor: "#ffffff", borderRadius: 16, padding: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowTitle: { fontSize: 15, fontWeight: "700", color: tw.gray900 },
  rowSub: { fontSize: 13, color: tw.gray500 },
});
