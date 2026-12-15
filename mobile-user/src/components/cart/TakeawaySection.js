// Delivery / Takeaway switch. Takeaway = the customer collects the order at the restaurant:
// no address, no delivery fee, no rider. Optional "Pay at pickup" when the restaurant allows it.
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Text } from "../ui";
import { radius } from "../../theme/tokens";
import { useCartPalette } from "./palette";

const OPTIONS = [
  { id: "delivery", label: "Delivery" },
  { id: "takeaway", label: "Takeaway" },
];

export default function TakeawaySection({
  orderType,
  onChangeOrderType,
  restaurantName,
  pickupAddress,
  payAtPickupAvailable,
  payAtPickup,
  onChangePayAtPickup,
}) {
  const p = useCartPalette();
  const isTakeaway = orderType === "takeaway";
  return (
    <View style={[p.cardStyle, { paddingVertical: 16 }]}>
      <View style={[styles.segment, { backgroundColor: p.isDark ? "#1f2937" : "#f3f4f6" }]} accessibilityRole="tablist">
        {OPTIONS.map((opt) => {
          const selected = orderType === opt.id;
          return (
            <Pressable
              key={opt.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => onChangeOrderType(opt.id)}
              style={[styles.segmentBtn, selected && { backgroundColor: p.primary }]}
            >
              <Text style={[styles.segmentText, { color: selected ? "#ffffff" : p.t600 }]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {isTakeaway ? (
        <View style={{ marginTop: 12, gap: 6 }}>
          <Text style={{ fontSize: 14, color: p.t700 }}>
            Pick up from <Text style={{ fontSize: 14, fontWeight: "600", color: p.t800 }}>{restaurantName || "the restaurant"}</Text>
          </Text>
          {pickupAddress ? <Text style={{ fontSize: 12, color: p.t500 }}>{pickupAddress}</Text> : null}
          <Text style={{ fontSize: 12, color: p.t500 }}>
            No delivery fee. You will get a pickup OTP once the restaurant accepts your order.
          </Text>
          {payAtPickupAvailable ? (
            <View style={[styles.payRow, { borderColor: p.primary + "4D", backgroundColor: p.plumTint }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: p.t800 }}>Pay at pickup</Text>
                <Text style={{ fontSize: 12, color: p.t500, marginTop: 2 }}>
                  Place the order now and pay online when you reach the restaurant. The kitchen starts once you have paid.
                </Text>
              </View>
              <Switch value={payAtPickup} onValueChange={onChangePayAtPickup} trackColor={{ true: p.primary }} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: "row", padding: 4, borderRadius: radius.xl, gap: 4 },
  segmentBtn: { flex: 1, height: 40, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  segmentText: { fontSize: 14, fontWeight: "700" },
  payRow: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: radius.xl, padding: 12, marginTop: 8 },
});
