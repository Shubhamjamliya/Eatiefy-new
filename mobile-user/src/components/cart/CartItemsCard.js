// Cart line items with steppers, variant pill and discount price (Cart.jsx "Cart Items").
import { Minus, Plus } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { AppImage, Text } from "../ui";
import { tw } from "../../theme/tokens";
import { getLineDisplayPrices, RUPEE } from "../../screens/cart/cartUtils";
import { DashedDivider, useCartPalette } from "./palette";

function VegBox({ isVeg }) {
  const color = isVeg ? tw.green600 : tw.red600;
  return (
    <View style={[styles.vegBox, { borderColor: color }]}>
      <View style={[styles.vegDot, { backgroundColor: color }]} />
    </View>
  );
}

// "Add extras" box under a dish: its available extras, each priced per unit.
function LineExtras({ item, extras, onSetExtras, p }) {
  const ticked = item.extras || [];
  // Keeps already-ticked ones visible even before the menu loads.
  const rows = [
    ...extras.map((e) => ({ extraId: String(e.id), name: e.name, price: e.price })),
    ...ticked.filter((t) => !extras.some((e) => String(e.id) === t.extraId)),
  ];
  if (!rows.length) return null;
  return (
    <View style={[styles.extras, { borderColor: p.isDark ? tw.gray800 : tw.gray200 }]}>
      <Text style={[styles.extrasTitle, { color: p.t500 }]}>Add extras</Text>
      {rows.map((row) => {
        const on = ticked.some((t) => t.extraId === row.extraId);
        return (
          <Pressable
            key={row.extraId}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onSetExtras(item.id, on ? ticked.filter((t) => t.extraId !== row.extraId) : [...ticked, row])}
            style={styles.extraRow}
          >
            <View style={[styles.extraBox, { borderColor: on ? p.primary : tw.gray300, backgroundColor: on ? p.primary : "transparent" }]}>
              {on ? <Text style={styles.tick}>{"\u2713"}</Text> : null}
            </View>
            <Text numberOfLines={1} style={[styles.extraName, { color: p.t900 }]}>
              {row.name}
            </Text>
            <Text style={[styles.extraPrice, { color: p.t900 }]}>
              +{RUPEE}
              {Math.round(row.price)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function CartLine({ item, restaurantData, onQuantity, p }) {
  const { originalDisplayPrice, displayPrice } = getLineDisplayPrices(item, restaurantData);
  const qty = item.quantity || 1;
  const isVeg = item.isVeg === true || item.foodType === "Veg";
  const hasDiscount = originalDisplayPrice > displayPrice;
  return (
    <View style={styles.row}>
      <View style={[styles.imageWrap, { backgroundColor: p.isDark ? tw.gray800 : tw.gray100 }]}>
        {item.image ? <AppImage src={item.image} width={72} style={styles.image} placeholderType="none" /> : null}
      </View>
      <View style={styles.middle}>
        <View style={styles.titleRow}>
          <VegBox isVeg={isVeg} />
          <Text numberOfLines={2} style={[styles.name, { color: p.t900 }]}>
            {item.name}
          </Text>
        </View>
        {item.variantName ? <Text style={[styles.variantText, { color: p.t500 }]}>{item.variantName}</Text> : null}
        <View style={styles.bottomRow}>
          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: p.t900 }]}>
              {RUPEE}
              {(displayPrice * qty).toFixed(0)}
            </Text>
            {hasDiscount ? (
              <>
                <Text style={styles.strike}>
                  {RUPEE}
                  {(originalDisplayPrice * qty).toFixed(0)}
                </Text>
                <Text style={styles.offText}>
                  {Math.round(((originalDisplayPrice - displayPrice) / originalDisplayPrice) * 100)}% off
                </Text>
              </>
            ) : null}
          </View>
          <View
            style={[
              styles.stepper,
              { borderColor: p.primary + (p.isDark ? "66" : "4D"), backgroundColor: p.isDark ? tw.gray900 : "#ffffff" },
            ]}
          >
            <Pressable accessibilityLabel="Remove one" onPress={() => onQuantity(item.id, item.quantity - 1)} style={styles.stepBtn}>
              <Minus size={16} color={p.primary} />
            </Pressable>
            <Text style={[styles.qty, { color: p.primary }]}>{item.quantity}</Text>
            <Pressable accessibilityLabel="Add one" onPress={() => onQuantity(item.id, item.quantity + 1)} style={styles.stepBtn}>
              <Plus size={16} color={p.primary} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function CartItemsCard({ cart, restaurantData, onQuantity, onAddMore, extrasByDish = {}, onSetExtras }) {
  const p = useCartPalette();
  return (
    <View style={[p.cardStyle, { paddingVertical: 16 }]}>
      {cart.map((item, index) => (
        <View key={item.id}>
          <CartLine item={item} restaurantData={restaurantData} onQuantity={onQuantity} p={p} />
          <LineExtras item={item} extras={extrasByDish[String(item.itemId)] || []} onSetExtras={onSetExtras} p={p} />
          {index < cart.length - 1 ? (
            <DashedDivider color={p.isDark ? "rgba(31,41,55,0.4)" : tw.gray100} style={styles.dashed} />
          ) : null}
        </View>
      ))}
      <Pressable onPress={onAddMore} style={styles.addMore}>
        <Plus size={16} color={p.primary} />
        <Text style={[styles.addMoreText, { color: p.primary }]}>Add more items</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 12 },
  imageWrap: { width: 72, height: 72, borderRadius: 12, overflow: "hidden" },
  image: { width: "100%", height: "100%" },
  middle: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  vegBox: { marginTop: 2, width: 14, height: 14, borderWidth: 1, borderRadius: 3, alignItems: "center", justifyContent: "center" },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  name: { flex: 1, fontSize: 14, fontWeight: "600", lineHeight: 19 },
  variantText: { marginTop: 2, fontSize: 12 },
  bottomRow: { marginTop: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  priceRow: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  price: { fontSize: 14, fontWeight: "700" },
  strike: { fontSize: 12, color: tw.gray400, textDecorationLine: "line-through" },
  offText: { fontSize: 12, fontWeight: "600", color: tw.green600 },
  stepper: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 8, overflow: "hidden" },
  stepBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  qty: { minWidth: 28, textAlign: "center", fontSize: 14, fontWeight: "700" },
  extras: { marginTop: 12, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  extrasTitle: { paddingTop: 6, fontSize: 12, fontWeight: "600" },
  extraRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  extraBox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  tick: { color: "#ffffff", fontSize: 12, fontWeight: "700", lineHeight: 14 },
  extraName: { flex: 1, fontSize: 14 },
  extraPrice: { fontSize: 14, fontWeight: "600" },
  dashed: { marginTop: 16, marginBottom: 16 },
  addMore: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, alignSelf: "flex-start" },
  addMoreText: { fontSize: 14, fontWeight: "500" },
});
