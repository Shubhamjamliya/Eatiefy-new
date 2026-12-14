// pages/restaurant/OnboardingPayment.jsx: the one-time onboarding fee. The amount always comes from
// the server; the restaurant reaches the admin queue only after the server verifies the payment.
import { router } from "expo-router";
import { CheckCircle2, ShieldCheck } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import RazorpayCheckout from "react-native-razorpay";
import {
  cancelOnboardingPayment,
  createOnboardingPaymentOrder,
  getOnboardingPaymentQuote,
  verifyOnboardingPayment,
} from "../../api/onboardingPayment";
import { useBranding } from "../../components/auth/useBranding";
import { ScalePressable, Screen, Text, toast } from "../../components/ui";
import { KEYS, store } from "../../storage";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";

const money = (value, currency = "INR") => `${currency === "INR" ? "₹" : `${currency} `}${Number(value || 0).toFixed(2)}`;

export default function OnboardingPaymentScreen() {
  const { colors } = useTheme();
  const { companyName } = useBranding();
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [paid, setPaid] = useState(false);
  const [quote, setQuote] = useState(null);
  const [restaurant, setRestaurant] = useState(null);
  const [error, setError] = useState("");
  const tokenRef = useRef("");
  const inFlight = useRef(false);

  const finish = useCallback(async (message) => {
    await store.remove(KEYS.onboardingToken);
    toast.success(message);
  }, []);

  const markPaid = useCallback(async () => {
    setPaid(true);
    setError("");
    await finish("Payment successful. Your restaurant is now with our team for approval.");
  }, [finish]);

  // The server found no fee due and has already submitted the restaurant.
  const finishWithoutFee = useCallback(async () => {
    await finish("No onboarding fee is due. Your restaurant has been sent for approval.");
    router.replace("/pending-verification");
  }, [finish]);

  const loadQuote = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      tokenRef.current = (await store.get(KEYS.onboardingToken)) || "";
      if (!tokenRef.current) {
        setError("Your session has expired. Please log in again to finish payment.");
        return;
      }
      const data = (await getOnboardingPaymentQuote(tokenRef.current))?.data || {};
      if (data.alreadyPaid) await markPaid();
      else if (data.submitted) await finishWithoutFee();
      else {
        setQuote(data.quote || null);
        setRestaurant(data.restaurant || null);
        if (data.gatewayConfigured === false) setError("Online payment is not available right now. Please try later.");
      }
    } catch (err) {
      setError(err?.message || "Could not load your onboarding fee.");
    } finally {
      setLoading(false);
    }
  }, [markPaid, finishWithoutFee]);

  useEffect(() => {
    loadQuote();
  }, [loadQuote]);

  // Frees the reserved offer slot. The server re-checks with Razorpay, so a payment that
  // actually went through (UPI app hop) still comes back as paid.
  const releaseAttempt = async (razorpayOrderId, reason) => {
    try {
      const res = await cancelOnboardingPayment(tokenRef.current, { razorpayOrderId, status: "cancelled", reason });
      return Boolean(res?.data?.paid);
    } catch {
      return false; // the webhook and reservation timeout also settle it
    }
  };

  const handlePay = async () => {
    if (inFlight.current || paid) return;
    inFlight.current = true;
    setProcessing(true);
    setError("");
    try {
      const data = (await createOnboardingPaymentOrder(tokenRef.current))?.data || {};
      if (data.alreadyPaid) return await markPaid();
      if (data.submitted) return await finishWithoutFee();

      const rzp = data.razorpay || {};
      if (!rzp.key || !rzp.orderId) throw new Error("Payment could not be started. Please try again in a moment.");

      let result;
      try {
        result = await RazorpayCheckout.open({
          key: rzp.key,
          amount: rzp.amount,
          currency: rzp.currency || "INR",
          order_id: rzp.orderId,
          name: companyName || "Eatiefy",
          description: "One-time onboarding fee",
          prefill: {
            name: restaurant?.ownerName || "",
            email: restaurant?.ownerEmail || "",
            contact: restaurant?.ownerPhone || "",
          },
          notes: { purpose: "restaurant_onboarding" },
          theme: { color: colors.primary },
        });
      } catch {
        if (await releaseAttempt(rzp.orderId, "Checkout closed or failed")) return await markPaid();
        setError("Payment was not completed. You can try again.");
        return;
      }

      // Money may have moved from here on: never cancel, only verify.
      await verifyOnboardingPayment(tokenRef.current, {
        razorpayOrderId: result?.razorpay_order_id || rzp.orderId,
        razorpayPaymentId: result?.razorpay_payment_id,
        razorpaySignature: result?.razorpay_signature,
      });
      await markPaid();
    } catch (err) {
      setError(err?.message || "Payment failed. If money was deducted, log in again in a few minutes to check.");
    } finally {
      inFlight.current = false;
      setProcessing(false);
    }
  };

  const button = (label, onPress, disabled) => (
    <ScalePressable
      scaleTo={0.98}
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, { backgroundColor: colors.primary, opacity: disabled ? 0.6 : 1 }]}
    >
      {processing ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>{label}</Text>}
    </ScalePressable>
  );

  return (
    <Screen edges={["top", "bottom"]} background="#f8fafc">
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : paid ? (
            <>
              <CheckCircle2 size={56} color="#009966" style={styles.center} />
              <Text style={styles.title}>Payment received</Text>
              <Text style={styles.body}>Your restaurant is now with our team for approval.</Text>
              {button("Continue", () => router.replace("/pending-verification"))}
            </>
          ) : (
            <>
              <ShieldCheck size={48} color={colors.primary} style={styles.center} />
              <Text style={styles.title}>One-time onboarding fee</Text>
              {quote ? (
                <>
                  {restaurant?.restaurantName ? <Text style={styles.body}>{restaurant.restaurantName}</Text> : null}
                  <Text style={styles.body}>{[quote.restaurantTypeLabel, quote.zoneName].filter(Boolean).join(" • ")}</Text>
                  {quote.offer ? (
                    <Text style={styles.strike}>{money(quote.originalPrice, quote.currency)}</Text>
                  ) : null}
                  <Text style={[styles.amount, { color: colors.primary }]}>{money(quote.finalAmount, quote.currency)}</Text>
                  {quote.offer ? <Text style={styles.body}>{quote.offer.name}</Text> : null}
                </>
              ) : null}
              {error ? <Text style={styles.error}>{error}</Text> : null}
              {quote ? button("Pay now", handlePay, processing) : button("Try again", loadQuote)}
              <ScalePressable onPress={() => router.replace("/login")} style={styles.link}>
                <Text style={styles.body}>Pay later (log in again to resume)</Text>
              </ScalePressable>
            </>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: "center", padding: 24 },
  card: { borderRadius: 32, backgroundColor: "#ffffff", borderWidth: 1, borderColor: "#e2e8f0", padding: 28, gap: 14 },
  center: { alignSelf: "center" },
  title: { fontSize: 22, fontWeight: "900", color: "#020618", textAlign: "center" },
  body: { fontSize: 14, color: "#62748e", textAlign: "center" },
  strike: { fontSize: 16, color: "#90a1b9", textAlign: "center", textDecorationLine: "line-through" },
  amount: { fontSize: 36, lineHeight: 44, fontWeight: "900", textAlign: "center" },
  error: { fontSize: 13, color: tw.red600, textAlign: "center" },
  button: { height: 54, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "700", color: "#ffffff" },
  link: { paddingVertical: 6 },
});
