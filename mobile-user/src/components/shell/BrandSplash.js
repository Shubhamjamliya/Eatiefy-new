// Branded launch splash. The native splash (cream background + the Eatiefy emblem) shows first;
// this screen then fades in on the same cream with the full logo (emblem, wordmark, tagline),
// stays at least MIN_MS, and fades out. Mounted once at the root, over the screens.
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet } from "react-native";

const MIN_MS = 2200;
export const SPLASH_BG = "#FFF4D6";
const logo = require("../../../assets/splash-logo.png");

export default function BrandSplash() {
  const [visible, setVisible] = useState(true);
  const [fade] = useState(() => new Animated.Value(1));
  const [appear] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 550, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setVisible(false));
    }, MIN_MS);
    return () => clearTimeout(timer);
  }, [appear, fade]);

  if (!visible) return null;
  return (
    <Animated.View style={[styles.fill, { opacity: fade }]} pointerEvents="auto">
      <Animated.Image
        source={logo}
        resizeMode="contain"
        style={[
          styles.logo,
          {
            opacity: appear,
            transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          },
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, backgroundColor: SPLASH_BG, alignItems: "center", justifyContent: "center", zIndex: 9999, elevation: 9999 },
  logo: { width: 320, height: 266 },
});
