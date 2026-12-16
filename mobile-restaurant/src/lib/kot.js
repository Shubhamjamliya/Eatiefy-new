// Kitchen Order Ticket (KOT): what the kitchen cooks, without prices.
// Printer "system" uses Android's print screen (any installed print service); "bluetooth" and
// "wifi" send ESC/POS straight to a thermal printer (modules/kot-printer), with no taps, which is
// what automatic printing on accept needs. Settings are per phone.
import { requireOptionalNativeModule } from "expo";
import dayjs from "dayjs";
import * as Print from "expo-print";
import { PermissionsAndroid, Platform } from "react-native";
import { getOrderById } from "../api/orders";
import { getCurrentRestaurant } from "../api/profile";
import { toast } from "../components/ui/Toast";
import { store } from "../storage";

const Native = Platform.OS === "android" ? requireOptionalNativeModule("KotPrinter") : null;

/** False in Expo Go / builds made before the module was added. */
export const directPrintAvailable = Boolean(Native);

const SETTINGS_KEY = "restaurant_kot_settings";

export const DEFAULT_KOT_SETTINGS = {
  mode: "manual", // manual | auto
  printer: "system", // system | bluetooth | wifi
  paper: 80, // 58 | 80 (mm)
  btAddress: "",
  btName: "",
  host: "",
  port: "9100",
};

export async function getKotSettings() {
  return { ...DEFAULT_KOT_SETTINGS, ...(await store.get(SETTINGS_KEY, {})) };
}

export function saveKotSettings(settings) {
  return store.set(SETTINGS_KEY, settings);
}

export async function requestBluetoothPermission() {
  if (Platform.OS !== "android" || Platform.Version < 31) return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function getPairedPrinters() {
  if (!Native) throw new Error("Bluetooth printing needs the latest app version.");
  if (!(await requestBluetoothPermission())) throw new Error("Allow the Nearby devices permission to use a printer.");
  return Native.getPairedDevices();
}

// Thermal printers' built-in fonts cover ASCII only.
const ascii = (v) =>
  String(v ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E]/g, "?")
    .trim();

/** The ticket's content, shared by the ESC/POS and HTML versions. */
function kotData(order, restaurantName) {
  return {
    restaurant: restaurantName || order.restaurantName || "",
    number: order.order_id || order.orderId || order._id || "",
    type: order.orderType === "takeaway" ? "TAKEAWAY" : "DELIVERY",
    time: dayjs(order.createdAt || undefined).format("D MMM, hh:mm A"),
    items: (order.items || []).map((item) => ({
      quantity: item.quantity || 1,
      name: item.name || "Item",
      variant: item.variantName || "",
      notes: item.notes || "",
    })),
    notes: [order.note, order.restaurantNote].filter(Boolean),
    noCutlery: order.sendCutlery === false,
  };
}

function wrap(text, width) {
  const lines = [];
  let line = "";
  for (let word of ascii(text).split(" ")) {
    while (word.length > width) {
      if (line) lines.push(line);
      lines.push(word.slice(0, width));
      word = word.slice(width);
      line = "";
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildKotEscPos(order, restaurantName, paper) {
  const kot = kotData(order, restaurantName);
  const width = paper === 58 ? 32 : 48;
  const rule = `${"-".repeat(width)}\n`;
  const text = (value, columns = width, indent = "") =>
    wrap(value, columns - indent.length)
      .map((l) => `${indent}${l}\n`)
      .join("");

  const center = "\x1ba\x01";
  const left = "\x1ba\x00";
  const boldOn = "\x1bE\x01";
  const boldOff = "\x1bE\x00";
  const big = "\x1d!\x11"; // double width and height: half the columns
  const tall = "\x1d!\x01";
  const normal = "\x1d!\x00";

  let out = `\x1b@${center}${boldOn}${big}KOT\n${normal}${boldOff}`;
  if (kot.restaurant) out += text(kot.restaurant);
  out += `${boldOn}${big}${text(kot.type, width / 2)}${normal}${boldOff}`;
  out += `${left}${rule}${boldOn}${text(`Order #${kot.number}`)}${boldOff}${text(kot.time)}${rule}`;

  for (const item of kot.items) {
    out += `${boldOn}${tall}${text(`${item.quantity} x ${item.name}`)}${normal}${boldOff}`;
    if (item.variant) out += text(`(${item.variant})`, width, "    ");
    if (item.notes) out += text(`Note: ${item.notes}`, width, "    ");
  }
  out += rule;
  for (const note of kot.notes) out += `${boldOn}${text(`Note: ${note}`)}${boldOff}`;
  if (kot.noCutlery) out += text("Do not send cutlery");
  // Feed past the tear bar, then partial cut (ignored by printers without a cutter).
  return `${out}\n\n\n\x1dVB\x00`;
}

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export function buildKotHtml(order, restaurantName, paper) {
  const kot = kotData(order, restaurantName);
  const items = kot.items
    .map(
      (item) => `
        <div class="item">${esc(item.quantity)} x ${esc(item.name)}</div>
        ${item.variant ? `<div class="sub">(${esc(item.variant)})</div>` : ""}
        ${item.notes ? `<div class="sub">Note: ${esc(item.notes)}</div>` : ""}`,
    )
    .join("");

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <style>
        @page { margin: 0; }
        body { font-family: Arial, sans-serif; width: ${paper === 58 ? 58 : 80}mm; margin: 0; padding: 4mm; box-sizing: border-box; font-size: 12px; color: #000; }
        .center { text-align: center; }
        .title { font-size: 20px; font-weight: bold; }
        .rule { border-bottom: 1px dashed #000; margin: 6px 0; }
        .item { font-size: 15px; font-weight: bold; margin-top: 4px; }
        .sub { padding-left: 16px; }
      </style>
    </head>
    <body>
      <div class="center">
        <div class="title">KOT</div>
        <div>${esc(kot.restaurant)}</div>
        <div class="title">${kot.type}</div>
      </div>
      <div class="rule"></div>
      <div><b>Order #${esc(kot.number)}</b></div>
      <div>${esc(kot.time)}</div>
      <div class="rule"></div>
      ${items}
      <div class="rule"></div>
      ${kot.notes.map((n) => `<div><b>Note: ${esc(n)}</b></div>`).join("")}
      ${kot.noCutlery ? "<div>Do not send cutlery</div>" : ""}
    </body>
    </html>`;
}

async function send(order, restaurantName, settings) {
  if (settings.printer === "system") {
    await Print.printAsync({ html: buildKotHtml(order, restaurantName, settings.paper) });
    return;
  }
  if (!Native) throw new Error("Direct printing needs the latest app version.");
  const data = buildKotEscPos(order, restaurantName, settings.paper);
  if (settings.printer === "bluetooth") {
    if (!settings.btAddress) throw new Error("Choose a Bluetooth printer in KOT printer settings.");
    if (!(await requestBluetoothPermission())) throw new Error("Allow the Nearby devices permission to print.");
    await Native.printBluetooth(settings.btAddress, data);
  } else {
    const host = String(settings.host || "").trim();
    if (!host) throw new Error("Enter the printer's IP address in KOT printer settings.");
    await Native.printNetwork(host, Number(settings.port) || 9100, data);
  }
}

async function restaurantNameOrEmpty() {
  try {
    return (await getCurrentRestaurant())?.data?.restaurant?.restaurantName || "";
  } catch {
    return "";
  }
}

/** Manual "Print KOT". Fetches the order for its notes and variants. Throws on failure. */
export async function printKot(orderId) {
  const res = await getOrderById(orderId);
  const order = res?.data?.order;
  if (!order) throw new Error("Could not load the order.");
  await send(order, await restaurantNameOrEmpty(), await getKotSettings());
}

export function printTestKot(settings) {
  const sample = {
    orderId: "TEST",
    createdAt: new Date().toISOString(),
    items: [{ name: "Test item", quantity: 1, notes: "Printer is working" }],
  };
  return send(sample, "Test print", settings);
}

const autoPrinted = new Set();

/** Called after an order is accepted on this phone. Never throws: the accept has already happened. */
export async function autoPrintKot(orderId) {
  const key = String(orderId);
  try {
    if ((await getKotSettings()).mode !== "auto" || autoPrinted.has(key)) return;
    autoPrinted.add(key);
    await printKot(orderId);
  } catch (error) {
    autoPrinted.delete(key);
    toast.error("KOT not printed", { description: error?.message, duration: 8000 });
  }
}
