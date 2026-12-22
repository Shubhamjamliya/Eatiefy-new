// Branded launch splash for delivery partners, same as the delivery web: the Eatiefy logo and
// "Deliver & Earn" over three scenes (new order, riding, earnings). The native splash (cream + emblem) shows first and
// this takes over on the same cream. Tap to skip. Mounted once at the root, over the screens.
// The customer and restaurant apps have their own cooking/packing version of this file.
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

function Coin({ s, t, x, y, from }) {
  const style = {
    opacity: at(t, [from, from + 180], [0, 1]),
    transform: [{ translateY: t.interpolate({ inputRange: [from, from + 550], outputRange: [-70 * s, 30 * s], easing: Easing.in(Easing.quad), extrapolate: "clamp" }) }],
  };
  return (
    <Part s={s} box={[x - 19, y - 19, 38, 38]} style={style}>
      <Circle cx={x} cy={y} r={17} fill="#F5B82E" stroke="#C98A0B" strokeWidth={3} />
      <SvgText x={x} y={y + 7} textAnchor="middle" fontSize={20} fontWeight="800" fill="#7A5200">
        ₹
      </SvgText>
    </Part>
  );
}

function Earnings({ s, t }) {
  const badge = { opacity: at(t, [3300, 3400], [0, 1]), transform: [{ scale: at(t, [3300, 3500, 3650], [0, 1.2, 1]) }] };
  return (
    <>
      <Part s={s} box={[70, 198, 160, 16]}>
        <Ellipse cx={150} cy={206} rx={80} ry={8} fill={GREEN} opacity={0.12} />
      </Part>
      <Coin s={s} t={t} x={122} y={92} from={2750} />
      <Coin s={s} t={t} x={152} y={68} from={2950} />
      <Coin s={s} t={t} x={182} y={94} from={3150} />
      <Part s={s} box={[78, 110, 152, 92]}>
        <Rect x={80} y={112} width={140} height={88} rx={14} fill="#F2540B" />
        <Path d="M80 130h140" stroke="#2E9E5B" strokeWidth={4} />
        <Rect x={170} y={140} width={56} height={34} rx={10} fill="#1F7A43" />
        <Circle cx={185} cy={157} r={7} fill="#F5B82E" />
      </Part>
      <Part s={s} box={[188, 50, 82, 34]} style={badge}>
        <Rect x={190} y={52} width={78} height={30} rx={15} fill="#16A34A" stroke="#FFF4D6" strokeWidth={3} />
        <SvgText x={229} y={73} textAnchor="middle" fontSize={15} fontWeight="800" fill="#fff">
          ₹ Earned
        </SvgText>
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
    transform: [{ translateX: t.interpolate({ inputRange: [1450, 2250], outputRange: [-90 * s, 0], easing: Easing.out(Easing.cubic), extrapolate: "clamp" }) }],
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
  { text: "New order near you…", range: [0, 300, 1350, 1550], opacity: [0, 1, 1, 0] },
  { text: "Pick up. Ride. Deliver.", range: [1450, 1750, 2550, 2750], opacity: [0, 1, 1, 0] },
  { text: "Earn & grow with us!", range: [2650, 2950], opacity: [0, 1] },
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
            Deliver &amp; Earn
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
            <Riding s={s} t={t} />
          </Layer>
          <Layer style={{ opacity: at(t, [2650, 2950], [0, 1]) }}>
            <Earnings s={s} t={t} />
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
