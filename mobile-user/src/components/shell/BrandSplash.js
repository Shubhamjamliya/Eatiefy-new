// Branded launch splash, the same "your order is being made" animation as the web: the Eatiefy logo
// over three scenes (cooking, packing, on the way). The native splash (cream + emblem) shows first and
// this takes over on the same cream. Tap to skip. Mounted once at the root, over the screens.
// Keep this file identical in mobile-user, mobile-restaurant and mobile-delivery.
import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

const MIN_MS = 3700;
export const SPLASH_BG = "#FFF4D6";
const logo = require("../../../assets/splash-logo.png");
const LOGO_RATIO = 535 / 482;
const GREEN = "#7C2D0A";
const BOUNCE = Easing.bezier(0.3, 1.4, 0.5, 1);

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

function Packing({ s, t }) {
  const lid = {
    transform: [
      { translateY: t.interpolate({ inputRange: [1650, 2100], outputRange: [-44 * s, 0], easing: BOUNCE, extrapolate: "clamp" }) },
      { rotate: at(t, [1650, 2100], ["-14deg", "0deg"]) },
    ],
  };
  const check = { opacity: at(t, [2100, 2200], [0, 1]), transform: [{ scale: at(t, [2100, 2320, 2450], [0, 1.2, 1]) }] };
  return (
    <>
      <Part s={s} box={[74, 108, 152, 100]}>
        <Ellipse cx={150} cy={200} rx={76} ry={8} fill={GREEN} opacity={0.12} />
        <Path d="M92 112h116l-10 84a6 6 0 0 1-6 5h-84a6 6 0 0 1-6-5z" fill="#E7B36A" />
        <Path d="M150 112h58l-10 84a6 6 0 0 1-6 5h-42z" fill="#D89D50" />
        <Circle cx={150} cy={156} r={25} fill="#FFF4D6" />
        <Path
          d="M140 143v11a5 5 0 0 0 10 0v-11M145 143v27M160 170v-27c-8 3-8 17 0 17"
          fill="none"
          stroke="#F2540B"
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Part>
      <Part s={s} box={[85, 71, 130, 43]} style={lid}>
        <Rect x={85} y={96} width={130} height={18} rx={5} fill="#C9853A" />
        <Path d="M128 96c0-28 44-28 44 0" fill="none" stroke="#8A5A33" strokeWidth={6} strokeLinecap="round" />
      </Part>
      <Part s={s} box={[186, 90, 44, 44]} style={check}>
        <Circle cx={208} cy={112} r={19} fill="#16A34A" stroke="#FFF4D6" strokeWidth={4} />
        <Path d="M199 112l7 7 12-13" fill="none" stroke="#fff" strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
      </Part>
    </>
  );
}

function Wheel({ s, cx }) {
  const v = useLoop(450);
  return (
    <Part s={s} box={[cx - 16, 164, 32, 32]} style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}>
      <Circle cx={cx} cy={180} r={16} fill="#23342A" />
      <Circle cx={cx} cy={180} r={6} fill="#D9CFAE" />
      <Path d={`M${cx} 166v8M${cx} 186v8`} stroke="#D9CFAE" strokeWidth={3} />
    </Part>
  );
}

function Wind({ s, x, y, length, delay }) {
  const v = useLoop(500, delay);
  const style = {
    opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.7, 0] }),
    transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [14 * s, -22 * s] }) }],
  };
  return (
    <Part s={s} box={[x - 4, y - 4, length + 8, 8]} style={style}>
      <Path d={`M${x} ${y}h${length}`} stroke="#B7A77A" strokeWidth={5} strokeLinecap="round" />
    </Part>
  );
}

function Riding({ s, t }) {
  const road = useLoop(400);
  const bob = useLoop(640);
  const ride = {
    transform: [{ translateX: t.interpolate({ inputRange: [2650, 3450], outputRange: [-90 * s, 0], easing: Easing.out(Easing.cubic), extrapolate: "clamp" }) }],
  };
  return (
    <>
      <Wind s={s} x={26} y={112} length={30} delay={0} />
      <Wind s={s} x={14} y={136} length={38} delay={170} />
      <Wind s={s} x={30} y={160} length={24} delay={330} />
      <View style={{ position: "absolute", left: 20 * s, top: 190 * s, width: 260 * s, height: 12 * s, overflow: "hidden" }}>
        <Animated.View style={{ width: 300 * s, transform: [{ translateX: road.interpolate({ inputRange: [0, 1], outputRange: [0, -38 * s] }) }] }}>
          <Svg width={300 * s} height={12 * s} viewBox="0 0 300 12">
            <G stroke="#8C8262" strokeWidth={5} strokeLinecap="round">
              <Path d="M3 6h22M41 6h22M79 6h22M117 6h22M155 6h22M193 6h22M231 6h22M269 6h22" />
            </G>
          </Svg>
        </Animated.View>
      </View>
      <Layer style={ride}>
        <Layer style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -3 * s, 0] }) }] }}>
          <Part s={s} box={[58, 58, 190, 116]}>
            <Rect x={70} y={92} width={58} height={52} rx={8} fill="#F2540B" />
            <Path d="M88 108v9a4 4 0 0 0 8 0v-9M92 108v22M108 130v-22c-7 2-7 14 0 14" fill="none" stroke="#FFF4D6" strokeWidth={3} strokeLinecap="round" />
            <Path d="M74 150h66l14 20h38l14-40h18l12 44h-14c-6-18-34-18-40 6h-70c-4-26-40-26-44-2H62c-2-16 4-24 12-28z" fill="#E8590C" />
            <Path d="M206 130l-7-22h16" fill="none" stroke="#23342A" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
            <Circle cx={166} cy={78} r={17} fill="#23342A" />
            <Path d="M168 74h15v10h-15z" fill="#9BD3F5" />
            <Path d="M152 96c18-8 34 2 32 20l-4 22 18 24h-18l-22-26v-10l-26 14-8-10z" fill="#1F7A43" />
            <Path d="M170 108l34 4" stroke="#1F7A43" strokeWidth={10} strokeLinecap="round" />
          </Part>
        </Layer>
        <Wheel s={s} cx={88} />
        <Wheel s={s} cx={218} />
      </Layer>
    </>
  );
}

const CAPTIONS = [
  { text: "Cooking your favourites…", range: [0, 300, 1350, 1550], opacity: [0, 1, 1, 0] },
  { text: "Packing it hot…", range: [1450, 1750, 2550, 2750], opacity: [0, 1, 1, 0] },
  { text: "On the way to you!", range: [2650, 2950], opacity: [0, 1] },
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
  const logoWidth = Math.min(270, width * 0.68, height * 0.36);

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
        <View style={{ width: stageWidth, height: 220 * s }}>
          <Layer style={{ opacity: at(t, [1350, 1600], [1, 0]) }}>
            <Cooking s={s} />
          </Layer>
          <Layer style={{ opacity: at(t, [1450, 1750, 2550, 2800], [0, 1, 1, 0]), transform: [{ scale: at(t, [1450, 1750], [0.82, 1]) }] }}>
            <Packing s={s} t={t} />
          </Layer>
          <Layer style={{ opacity: at(t, [2650, 2950], [0, 1]) }}>
            <Riding s={s} t={t} />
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
  status: { alignSelf: "stretch", height: 24 },
  caption: { textAlign: "center", fontSize: 15, fontWeight: "600", color: GREEN },
  bars: { flexDirection: "row", gap: 8 },
  track: { width: BAR_W, height: 5, borderRadius: 9, overflow: "hidden", backgroundColor: "rgba(124,45,10,0.14)" },
  progress: { width: BAR_W, height: 5, borderRadius: 9, backgroundColor: "#F2540B" },
});
