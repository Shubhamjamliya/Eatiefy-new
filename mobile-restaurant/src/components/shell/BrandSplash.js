// Branded launch splash for restaurant partners, same as the restaurant web: the Eatiefy logo and
// "More Orders, More Sales" over three scenes (new order, cooking, sales growing). The native splash
// (cream + emblem) shows first and this takes over on the same cream. Tap to skip. Mounted once at the
// root, over the screens. The customer and delivery apps have their own versions of this file.
import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from "react-native-svg";

const MIN_MS = 3700;
export const SPLASH_BG = "#FFF4D6";
const logo = require("../../../assets/splash-logo.png");
const LOGO_RATIO = 535 / 482;
const GREEN = "#7C2D0A";

// Value on the 0..MIN_MS timeline, held at both ends.
const at = (t, inputRange, outputRange) => t.interpolate({ inputRange, outputRange, extrapolate: "clamp" });

function useLoop(duration, delay = 0) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
    const timer = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
  }, [v, duration, delay]);
  return v;
}

// One piece of the 300x220 stage, drawn in its own box so it can move on its own.
function Part({ s, box, style, children }) {
  const [x, y, w, h] = box;
  return (
    <Animated.View style={[{ position: "absolute", left: x * s, top: y * s, width: w * s, height: h * s }, style]}>
      <Svg width={w * s} height={h * s} viewBox={box.join(" ")}>
        {children}
      </Svg>
    </Animated.View>
  );
}

const Layer = ({ style, children }) => <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;

function Ping({ s, delay }) {
  const v = useLoop(1000, delay);
  const style = {
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.4] }) }],
  };
  return (
    <Part s={s} box={[78, 40, 144, 144]} style={style}>
      <Circle cx={150} cy={112} r={70} fill="none" stroke="#F2540B" strokeWidth={3} />
    </Part>
  );
}

function NewOrder({ s, t }) {
  const ring = { transform: [{ rotate: at(t, [150, 275, 525, 650, 775, 1025, 1150], ["0deg", "-7deg", "7deg", "0deg", "-7deg", "7deg", "0deg"]) }] };
  return (
    <>
      <Part s={s} box={[88, 199, 124, 14]}>
        <Ellipse cx={150} cy={206} rx={62} ry={7} fill={GREEN} opacity={0.12} />
      </Part>
      <Ping s={s} delay={0} />
      <Ping s={s} delay={500} />
      <Part s={s} box={[105, 36, 90, 162]} style={ring}>
        <Rect x={107} y={38} width={86} height={158} rx={16} fill="#23342A" />
        <Rect x={113} y={50} width={74} height={132} rx={8} fill="#F6FBF7" />
        <Rect x={138} y={42} width={24} height={4} rx={2} fill="#7A5A4A" />
        <Path d="M150 62c-14 0-23 10-23 22 0 16 23 34 23 34s23-18 23-34c0-12-9-22-23-22z" fill="#E8590C" />
        <Circle cx={150} cy={84} r={8} fill="#FFF4D6" />
        <Rect x={121} y={128} width={58} height={8} rx={4} fill={GREEN} opacity={0.75} />
        <Rect x={128} y={142} width={44} height={6} rx={3} fill={GREEN} opacity={0.3} />
        <Rect x={121} y={156} width={58} height={18} rx={9} fill="#F2540B" />
        <Path d="M143 165l5 5 10-10" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      </Part>
    </>
  );
}

function Toss({ s, box, delay, children }) {
  const v = useLoop(700, delay);
  const style = {
    transform: [
      { translateY: v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -34 * s, -46 * s, -34 * s, 0] }) },
      { rotate: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["0deg", "190deg", "0deg"] }) },
    ],
  };
  return (
    <Part s={s} box={box} style={style}>
      {children}
    </Part>
  );
}

function Flame({ s, box, delay, children }) {
  const v = useLoop(520, delay);
  const scale = (a, b) => v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [a, b, a] });
  return (
    <Part s={s} box={box} style={{ transformOrigin: "bottom", transform: [{ scaleX: scale(0.85, 1.05) }, { scaleY: scale(0.7, 1.15) }] }}>
      {children}
    </Part>
  );
}

function Steam({ s, x, y, delay }) {
  const v = useLoop(1100, delay);
  const style = {
    opacity: v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.55, 0] }),
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8 * s, -26 * s] }) }],
  };
  return (
    <Part s={s} box={[x - 12, y - 33, 24, 36]} style={style}>
      <Path d={`M${x} ${y}c-9-11 9-17 0-30`} fill="none" stroke="#B7A77A" strokeWidth={5} strokeLinecap="round" />
    </Part>
  );
}

function Cooking({ s }) {
  const v = useLoop(700);
  const pan = {
    transformOrigin: "85% 50%",
    transform: [
      { translateY: v.interpolate({ inputRange: [0, 0.3, 0.6, 1], outputRange: [0, 2 * s, -4 * s, 0] }) },
      { rotate: v.interpolate({ inputRange: [0, 0.3, 0.6, 1], outputRange: ["0deg", "7deg", "-6deg", "0deg"] }) },
    ],
  };
  return (
    <>
      <Steam s={s} x={105} y={78} delay={0} />
      <Steam s={s} x={140} y={70} delay={350} />
      <Steam s={s} x={175} y={78} delay={700} />
      <Toss s={s} box={[95, 107, 22, 22]} delay={0}>
        <Circle cx={106} cy={118} r={11} fill="#E8432E" />
        <Circle cx={102} cy={114} r={3} fill="#FF8A73" />
      </Toss>
      <Toss s={s} box={[122, 99, 34, 30]} delay={80}>
        <Path d="M124 114c4-18 30-12 24 4-7 8-20 7-24-4z" fill="#2E9E4F" />
        <Path d="M128 116l16-10" stroke="#146C33" strokeWidth={2} />
      </Toss>
      <Toss s={s} box={[150, 104, 23, 23]} delay={160}>
        <Rect x={152} y={106} width={19} height={19} rx={4} fill="#FFE29A" stroke="#D99A1E" strokeWidth={3} />
      </Toss>
      <Toss s={s} box={[175, 101, 30, 26]} delay={40}>
        <Path d="M176 116c0-18 28-18 28 0z" fill="#A8693D" />
        <Rect x={185} y={116} width={10} height={9} rx={3} fill="#EBD3B0" />
      </Toss>
      <Toss s={s} box={[132, 115, 18, 18]} delay={120}>
        <Circle cx={141} cy={124} r={8} fill="#F79A1F" />
      </Toss>
      <Part s={s} box={[76, 118, 212, 52]} style={pan}>
        <Path d="M82 126h136c-4 30-30 40-68 40s-64-10-68-40z" fill="#23342A" />
        <Rect x={78} y={122} width={144} height={9} rx={4.5} fill="#3D5446" />
        <Rect x={216} y={123} width={68} height={11} rx={5.5} fill="#8A5A33" />
        <Path d="M100 140c6 12 20 17 34 18" fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={4} strokeLinecap="round" />
      </Part>
      <Flame s={s} box={[96, 172, 34, 33]} delay={0}>
        <Path d="M112 204c-15-9-6-22 2-31 1 10 17 17 9 31z" fill="#F97316" />
      </Flame>
      <Flame s={s} box={[132, 166, 40, 41]} delay={180}>
        <Path d="M150 206c-20-11-9-28 1-38 0 13 23 21 11 38z" fill="#EA580C" />
        <Path d="M151 206c-9-5-4-14 1-19 0 7 11 10 5 19z" fill="#FFD23F" />
      </Flame>
      <Flame s={s} box={[170, 172, 34, 33]} delay={340}>
        <Path d="M186 204c-15-9-6-22 2-31 1 10 17 17 9 31z" fill="#F97316" />
      </Flame>
      <Part s={s} box={[88, 206, 124, 6]}>
        <Rect x={88} y={206} width={124} height={6} rx={3} fill="#23342A" />
      </Part>
    </>
  );
}

function Bar({ s, t, x, y, color, from }) {
  const style = {
    transformOrigin: "bottom",
    transform: [{ scaleY: t.interpolate({ inputRange: [from, from + 450], outputRange: [0, 1], easing: Easing.out(Easing.back(1.5)), extrapolate: "clamp" }) }],
  };
  return (
    <Part s={s} box={[x, y, 28, 198 - y]} style={style}>
      <Rect x={x} y={y} width={28} height={198 - y} rx={5} fill={color} />
    </Part>
  );
}

function Growth({ s, t }) {
  const arrow = { opacity: at(t, [3200, 3300], [0, 1]), transform: [{ scale: at(t, [3200, 3400, 3550], [0, 1.15, 1]) }] };
  const badge = { opacity: at(t, [3350, 3450], [0, 1]), transform: [{ scale: at(t, [3350, 3520, 3680], [0, 1.2, 1]) }] };
  return (
    <>
      <Part s={s} box={[20, 190, 260, 20]}>
        <Ellipse cx={150} cy={200} rx={128} ry={8} fill={GREEN} opacity={0.12} />
      </Part>
      <Part s={s} box={[26, 84, 108, 116]}>
        <Rect x={34} y={112} width={92} height={86} rx={6} fill="#F6E3B4" />
        <Rect x={66} y={152} width={28} height={46} rx={4} fill="#F2540B" />
        <Rect x={42} y={152} width={18} height={20} rx={3} fill="#9BD3F5" />
        <Rect x={100} y={152} width={18} height={20} rx={3} fill="#9BD3F5" />
        <Path d="M28 116l10-30h84l10 30z" fill="#E8590C" />
        <Path d="M28 116a13 13 0 0 0 26 0a13 13 0 0 0 26 0a13 13 0 0 0 26 0a13 13 0 0 0 26 0z" fill="#C2470A" />
      </Part>
      <Bar s={s} t={t} x={150} y={152} color="#7FBF8F" from={2750} />
      <Bar s={s} t={t} x={188} y={126} color="#2E9E5B" from={2920} />
      <Bar s={s} t={t} x={226} y={96} color="#F2540B" from={3090} />
      <Part s={s} box={[145, 54, 114, 72]} style={arrow}>
        <Path d="M150 120l38-28 20 14 42-44" fill="none" stroke="#F5A201" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M232 60h20v20" fill="none" stroke="#F5A201" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
      </Part>
      <Part s={s} box={[94, 42, 96, 34]} style={badge}>
        <Rect x={96} y={44} width={92} height={30} rx={15} fill="#16A34A" stroke="#FFF4D6" strokeWidth={3} />
        <SvgText x={142} y={65} textAnchor="middle" fontSize={15} fontWeight="800" fill="#fff">
          ₹ Sales up
        </SvgText>
      </Part>
    </>
  );
}

const CAPTIONS = [
  { text: "New order received!", range: [0, 300, 1350, 1550], opacity: [0, 1, 1, 0] },
  { text: "Cook it fresh…", range: [1450, 1750, 2550, 2750], opacity: [0, 1, 1, 0] },
  { text: "Grow your business with us!", range: [2650, 2950], opacity: [0, 1] },
];
const BARS = [[0, 1250], [1350, 2600], [2650, 3550]];
const BAR_W = 68;

export default function BrandSplash() {
  const { width, height } = useWindowDimensions();
  const [visible, setVisible] = useState(true);
  const [fade] = useState(() => new Animated.Value(1));
  const [t] = useState(() => new Animated.Value(0));
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    Animated.timing(t, { toValue: MIN_MS, duration: MIN_MS, easing: Easing.linear, useNativeDriver: true }).start();
    const timer = setTimeout(() => setClosing(true), MIN_MS);
    return () => clearTimeout(timer);
  }, [t]);

  useEffect(() => {
    if (closing) Animated.timing(fade, { toValue: 0, duration: 400, useNativeDriver: true }).start(() => setVisible(false));
  }, [closing, fade]);

  if (!visible) return null;

  const stageWidth = Math.min(300, width * 0.82);
  const s = stageWidth / 300;
  const logoWidth = Math.min(230, width * 0.58, height * 0.28);

  return (
    <Animated.View style={[styles.fill, { opacity: fade }]}>
      <LinearGradient colors={["#FFFBEA", SPLASH_BG, "#FCE7B2"]} style={StyleSheet.absoluteFill} />
      <Pressable style={styles.center} onPress={() => setClosing(true)} accessibilityLabel="Eatiefy is loading. Tap to skip.">
        <Animated.Image
          source={logo}
          resizeMode="contain"
          style={{
            width: logoWidth,
            height: logoWidth / LOGO_RATIO,
            opacity: at(t, [0, 450], [0, 1]),
            transform: [{ scale: at(t, [0, 400, 550], [0.82, 1.04, 1]) }],
          }}
        />
        <Animated.View style={{ opacity: at(t, [150, 650], [0, 1]) }}>
          <Text style={styles.headline} allowFontScaling={false}>
            More Orders, More Sales
          </Text>
          <Text style={styles.tagline} allowFontScaling={false}>
            GROW WITH US
          </Text>
        </Animated.View>
        <View style={{ width: stageWidth, height: 220 * s }}>
          <Layer style={{ opacity: at(t, [1350, 1600], [1, 0]) }}>
            <NewOrder s={s} t={t} />
          </Layer>
          <Layer style={{ opacity: at(t, [1450, 1750, 2550, 2800], [0, 1, 1, 0]), transform: [{ scale: at(t, [1450, 1750], [0.82, 1]) }] }}>
            <Cooking s={s} />
          </Layer>
          <Layer style={{ opacity: at(t, [2650, 2950], [0, 1]) }}>
            <Growth s={s} t={t} />
          </Layer>
        </View>
        <View style={styles.status}>
          {CAPTIONS.map((c) => (
            <Animated.View key={c.text} style={[StyleSheet.absoluteFill, { opacity: at(t, c.range, c.opacity) }]}>
              <Text style={styles.caption} allowFontScaling={false}>
                {c.text}
              </Text>
            </Animated.View>
          ))}
        </View>
        <View style={styles.bars}>
          {BARS.map(([from, to]) => (
            <View key={from} style={styles.track}>
              <Animated.View style={[styles.progress, { transform: [{ translateX: at(t, [from, to], [-BAR_W, 0]) }] }]} />
            </View>
          ))}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, backgroundColor: SPLASH_BG, zIndex: 9999, elevation: 9999 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18 },
  headline: { textAlign: "center", fontSize: 28, fontWeight: "800", color: GREEN },
  tagline: { textAlign: "center", marginTop: 4, fontSize: 12, fontWeight: "600", letterSpacing: 3.6, color: "#E8590C" },
  status: { alignSelf: "stretch", height: 24 },
  caption: { textAlign: "center", fontSize: 15, fontWeight: "600", color: GREEN },
  bars: { flexDirection: "row", gap: 8 },
  track: { width: BAR_W, height: 5, borderRadius: 9, overflow: "hidden", backgroundColor: "rgba(124,45,10,0.14)" },
  progress: { width: BAR_W, height: 5, borderRadius: 9, backgroundColor: "#F2540B" },
});
