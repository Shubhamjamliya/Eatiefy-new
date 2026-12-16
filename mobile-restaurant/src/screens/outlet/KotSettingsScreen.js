// KOT printer (/kot-settings): manual or automatic printing, which printer, paper width and a
// test ticket. Settings are stored on this phone and saved as they are changed.
import { Printer } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { PageHeader } from "../../components/outlet/common";
import { useShellBottomInset } from "../../components/shell/BottomNavOrders";
import { Text, inputFont, toast } from "../../components/ui";
import {
  DEFAULT_KOT_SETTINGS,
  directPrintAvailable,
  getKotSettings,
  getPairedPrinters,
  printTestKot,
  saveKotSettings,
} from "../../lib/kot";
import { useAppBack } from "../../navigation/back";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";

const MODES = [
  { value: "manual", label: "Manual", hint: "Print from the order with the Print KOT button." },
  { value: "auto", label: "Automatic", hint: "Also prints by itself when you accept an order on this phone." },
];

const PRINTERS = [
  { value: "system", label: "Phone print", hint: "Android print screen." },
  { value: "bluetooth", label: "Bluetooth", hint: "Thermal printer paired with this phone." },
  { value: "wifi", label: "Wi-Fi", hint: "Thermal printer on the same network." },
];

const PAPERS = [
  { value: 58, label: "58 mm" },
  { value: 80, label: "80 mm" },
];

function Options({ options, value, onChange }) {
  const { colors } = useTheme();
  return (
    <View style={styles.options}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            style={[styles.option, active && { borderColor: colors.primary }]}
          >
            <View style={[styles.radio, active && { borderColor: colors.primary }]}>
              {active ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
            </View>
            <View style={styles.flex}>
              <Text style={styles.optionLabel}>{option.label}</Text>
              {option.hint ? <Text style={styles.hint}>{option.hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function KotSettingsScreen() {
  const goBack = useAppBack();
  const shellInset = useShellBottomInset();
  const { colors } = useTheme();
  const [settings, setSettings] = useState(null);
  const [devices, setDevices] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let alive = true;
    getKotSettings().then((s) => alive && setSettings(s));
    return () => {
      alive = false;
    };
  }, []);

  const current = settings || DEFAULT_KOT_SETTINGS;

  const update = (patch) => {
    const next = { ...current, ...patch };
    setSettings(next);
    saveKotSettings(next);
  };

  const findDevices = async () => {
    setLoadingDevices(true);
    try {
      const list = await getPairedPrinters();
      setDevices(list);
      if (!list.length) toast.info("No paired devices. Pair the printer in the phone's Bluetooth settings first.");
    } catch (error) {
      toast.error(error?.message || "Could not list Bluetooth devices");
    } finally {
      setLoadingDevices(false);
    }
  };

  const testPrint = async () => {
    setTesting(true);
    try {
      await printTestKot(current);
      if (current.printer !== "system") toast.success("Test ticket sent");
    } catch (error) {
      toast.error(error?.message || "Test print failed");
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={styles.page}>
      <PageHeader title="KOT printer" subtitle="Kitchen order tickets" onBack={goBack} />
      {settings ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: 24 + shellInset }]}
        >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Printing</Text>
            <Options options={MODES} value={current.mode} onChange={(mode) => update({ mode })} />
            {current.mode === "auto" && current.printer === "system" ? (
              <Text style={styles.warning}>
                With Phone print, the print screen opens on each order and you still tap Print. Choose Bluetooth or
                Wi-Fi to print without tapping.
              </Text>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Printer</Text>
            <Options
              options={directPrintAvailable ? PRINTERS : PRINTERS.slice(0, 1)}
              value={current.printer}
              onChange={(printer) => update({ printer })}
            />

            {current.printer === "bluetooth" ? (
              <View style={styles.block}>
                <Text style={styles.hint}>
                  {current.btAddress ? `Selected: ${current.btName || current.btAddress}` : "No printer selected"}
                </Text>
                <Pressable onPress={findDevices} disabled={loadingDevices} style={styles.outlineBtn}>
                  <Text style={styles.outlineText}>{loadingDevices ? "Looking..." : "Show paired devices"}</Text>
                </Pressable>
                <Options
                  options={devices.map((d) => ({ value: d.address, label: d.name, hint: d.address }))}
                  value={current.btAddress}
                  onChange={(btAddress) =>
                    update({ btAddress, btName: devices.find((d) => d.address === btAddress)?.name || "" })
                  }
                />
              </View>
            ) : null}

            {current.printer === "wifi" ? (
              <View style={styles.block}>
                <Text style={styles.hint}>Printer IP address</Text>
                <TextInput
                  value={current.host}
                  onChangeText={(host) => update({ host })}
                  placeholder="192.168.1.100"
                  placeholderTextColor={tw.gray400}
                  keyboardType="numbers-and-punctuation"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, inputFont]}
                />
                <Text style={styles.hint}>Port (usually 9100)</Text>
                <TextInput
                  value={String(current.port)}
                  onChangeText={(port) => update({ port: port.replace(/\D/g, "") })}
                  keyboardType="number-pad"
                  style={[styles.input, inputFont]}
                />
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Paper width</Text>
            <Options options={PAPERS} value={current.paper} onChange={(paper) => update({ paper })} />
          </View>

          <Pressable
            onPress={testPrint}
            disabled={testing}
            style={[styles.testBtn, { backgroundColor: colors.primary }, testing && { opacity: 0.6 }]}
          >
            <Printer size={18} color="#fff" />
            <Text style={styles.testText}>{testing ? "Printing..." : "Test print"}</Text>
          </Pressable>
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tw.gray100 },
  content: { padding: 16, gap: 16 },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 16, gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: "700", color: tw.gray900 },
  options: { gap: 8 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: tw.gray200,
    borderRadius: 12,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: tw.gray300,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  flex: { flex: 1 },
  optionLabel: { fontSize: 14, fontWeight: "600", color: tw.gray900 },
  hint: { fontSize: 12, color: tw.gray500 },
  warning: { fontSize: 12, color: "#b45309" },
  block: { gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: tw.gray200,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: tw.gray900,
  },
  outlineBtn: { borderWidth: 1, borderColor: tw.gray300, borderRadius: 12, paddingVertical: 10, alignItems: "center" },
  outlineText: { fontSize: 14, fontWeight: "600", color: tw.gray900 },
  testBtn: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 14, paddingVertical: 14 },
  testText: { fontSize: 15, fontWeight: "700", color: "#fff" },
});
