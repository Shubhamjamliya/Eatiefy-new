// Kitchen Order Ticket (KOT): what the kitchen cooks, without prices. The browser can only print
// through its print dialog; silent printing is in the restaurant app.
import { restaurantAPI } from "@food/api"

const AUTO_KEY = "restaurant_kot_auto"

export const isKotAuto = () => localStorage.getItem(AUTO_KEY) === "1"
export const setKotAuto = (on) => localStorage.setItem(AUTO_KEY, on ? "1" : "0")

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")

function buildKotHtml(order, restaurantName) {
  const items = (order.items || [])
    .map(
      (item) => `
        <div class="item">${esc(item.quantity || 1)} x ${esc(item.name)}</div>
        ${item.variantName ? `<div class="sub">(${esc(item.variantName)})</div>` : ""}
        ${item.notes ? `<div class="sub">Note: ${esc(item.notes)}</div>` : ""}`,
    )
    .join("")
  const notes = [order.note, order.restaurantNote].filter(Boolean)
  const time = new Date(order.createdAt || Date.now()).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })

  return `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <style>
        @page { margin: 0; }
        body { font-family: Arial, sans-serif; width: 80mm; margin: 0; padding: 4mm; box-sizing: border-box; font-size: 12px; color: #000; }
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
        <div>${esc(restaurantName || order.restaurantName || "")}</div>
        <div class="title">${order.orderType === "takeaway" ? "TAKEAWAY" : "DELIVERY"}</div>
      </div>
      <div class="rule"></div>
      <div><b>Order #${esc(order.order_id || order.orderId || order._id)}</b></div>
      <div>${esc(time)}</div>
      <div class="rule"></div>
      ${items}
      <div class="rule"></div>
      ${notes.map((n) => `<div><b>Note: ${esc(n)}</b></div>`).join("")}
      ${order.sendCutlery === false ? "<div>Do not send cutlery</div>" : ""}
    </body>
    </html>`
}

function printHtml(html) {
  const iframe = document.createElement("iframe")
  iframe.style.display = "none"
  iframe.srcdoc = html
  iframe.onload = () => {
    iframe.contentWindow.onafterprint = () => iframe.remove()
    iframe.contentWindow.focus()
    iframe.contentWindow.print()
  }
  document.body.appendChild(iframe)
}

/** Fetches the order (for notes and variants) and opens the print dialog. Throws on failure. */
export async function printKot(orderId) {
  const res = await restaurantAPI.getOrderById(orderId)
  const order = res?.data?.data?.order || res?.data?.order
  if (!order) throw new Error("Could not load the order")
  let restaurantName = ""
  try {
    const current = await restaurantAPI.getCurrentRestaurant()
    restaurantName = (current?.data?.data?.restaurant || current?.data?.restaurant)?.restaurantName || ""
  } catch {
    // the order's own restaurant name is used
  }
  printHtml(buildKotHtml(order, restaurantName))
}
