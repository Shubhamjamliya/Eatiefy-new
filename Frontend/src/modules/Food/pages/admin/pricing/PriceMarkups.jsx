import { useCallback, useEffect, useMemo, useState } from "react"
import { Loader2, Pencil, Trash2, AlertTriangle } from "lucide-react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"

const SCOPES = [
  { value: "GLOBAL", label: "All restaurants in a zone" },
  { value: "RESTAURANT", label: "One restaurant" },
  { value: "MENU_ITEM", label: "One dish" },
]
const EMPTY = { scope: "GLOBAL", zoneId: "", restaurantId: "", menuItemId: "", type: "PERCENTAGE", value: "" }

const rupees = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const markupText = (rule) => (rule.type === "PERCENTAGE" ? `${rule.value}%` : `${rupees(rule.value)} per dish`)
const priceWith = (price, type, value) =>
  Math.round((type === "PERCENTAGE" ? price + (price * value) / 100 : price + value) * 100) / 100
const errorText = (error, fallback) => error?.response?.data?.message || error?.message || fallback

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  )
}

export default function PriceMarkups() {
  const [data, setData] = useState({ rules: [], zones: [], restaurants: [] })
  const [dishes, setDishes] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await adminAPI.getPriceMarkups()
      setData(response?.data?.data || { rules: [], zones: [], restaurants: [] })
    } catch (error) {
      toast.error(errorText(error, "Could not load price markups"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (form.scope !== "MENU_ITEM" || !form.restaurantId) {
      setDishes([])
      return
    }
    let stale = false
    adminAPI
      .getPriceMarkupDishes(form.restaurantId)
      .then((response) => !stale && setDishes(response?.data?.data?.items || []))
      .catch((error) => !stale && toast.error(errorText(error, "Could not load dishes")))
    return () => {
      stale = true
    }
  }, [form.scope, form.restaurantId])

  const restaurantsInZone = useMemo(
    () => data.restaurants.filter((r) => !form.zoneId || String(r.zoneId) === form.zoneId),
    [data.restaurants, form.zoneId]
  )

  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  const exampleDish = dishes.find((d) => String(d._id) === form.menuItemId)
  const examplePrice = exampleDish ? Number(exampleDish.price) : 100
  const value = Number(form.value)

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      await adminAPI.savePriceMarkup({ ...form, value: form.value })
      toast.success("Price markup saved")
      setForm(EMPTY)
      await load()
    } catch (error) {
      toast.error(errorText(error, "Could not save"))
    } finally {
      setBusy(false)
    }
  }

  const change = async (action, done) => {
    setBusy(true)
    try {
      await action()
      toast.success(done)
      await load()
    } catch (error) {
      toast.error(errorText(error, "Could not update"))
    } finally {
      setBusy(false)
    }
  }

  const edit = (rule) =>
    setForm({
      scope: rule.scope,
      zoneId: String(rule.zoneId || ""),
      restaurantId: String(rule.restaurantId || ""),
      menuItemId: String(rule.menuItemId || ""),
      type: rule.type,
      value: String(rule.value),
    })

  const appliesTo = (rule) => {
    if (rule.scope === "GLOBAL") return "All restaurants in the zone"
    if (rule.scope === "RESTAURANT") return rule.restaurantName || "Deleted restaurant"
    return `${rule.itemName || "Deleted dish"} — ${rule.restaurantName || "Deleted restaurant"}`
  }

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen">
      <div className="max-w-6xl mx-auto space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Price Markup</h1>
          <p className="text-sm text-slate-500 mt-1">
            Added on top of a restaurant's menu price. Customers pay the total; the restaurant sees and is paid its own
            price. A dish rule wins over a restaurant rule, which wins over a zone rule. Changes apply at once.
          </p>
        </div>

        <form onSubmit={save} className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Applies to">
              <select
                className={fieldClass}
                value={form.scope}
                onChange={(e) => set({ scope: e.target.value, restaurantId: "", menuItemId: "" })}
              >
                {SCOPES.map((scope) => (
                  <option key={scope.value} value={scope.value}>
                    {scope.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Zone">
              <select
                className={fieldClass}
                value={form.zoneId}
                required={form.scope === "GLOBAL"}
                onChange={(e) => set({ zoneId: e.target.value, restaurantId: "", menuItemId: "" })}
              >
                <option value="">{form.scope === "GLOBAL" ? "Choose a zone" : "All zones"}</option>
                {data.zones.map((zone) => (
                  <option key={zone._id} value={zone._id}>
                    {zone.name}
                  </option>
                ))}
              </select>
            </Field>
            {form.scope !== "GLOBAL" && (
              <Field label="Restaurant">
                <select
                  className={fieldClass}
                  value={form.restaurantId}
                  required
                  onChange={(e) => set({ restaurantId: e.target.value, menuItemId: "" })}
                >
                  <option value="">Choose a restaurant</option>
                  {restaurantsInZone.map((restaurant) => (
                    <option key={restaurant._id} value={restaurant._id}>
                      {restaurant.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {form.scope === "MENU_ITEM" && (
              <Field label="Dish">
                <select
                  className={fieldClass}
                  value={form.menuItemId}
                  required
                  disabled={!form.restaurantId}
                  onChange={(e) => set({ menuItemId: e.target.value })}
                >
                  <option value="">Choose a dish</option>
                  {dishes.map((dish) => (
                    <option key={dish._id} value={dish._id}>
                      {dish.name} ({rupees(dish.price)})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Type">
              <select className={fieldClass} value={form.type} onChange={(e) => set({ type: e.target.value })}>
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED">Fixed amount (₹)</option>
              </select>
            </Field>
            <Field label={form.type === "PERCENTAGE" ? "Markup (%)" : "Markup (₹)"}>
              <input
                className={fieldClass}
                type="number"
                min="0"
                max={form.type === "PERCENTAGE" ? 500 : undefined}
                step="0.01"
                required
                value={form.value}
                onChange={(e) => set({ value: e.target.value })}
              />
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              {form.value !== "" && value >= 0
                ? `A ${rupees(examplePrice)} dish will cost the customer ${rupees(priceWith(examplePrice, form.type, value))}.`
                : ""}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setForm(EMPTY)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Clear
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                Save markup
              </button>
            </div>
          </div>
        </form>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  {["Applies to", "Zone", "Markup", "Status", ""].map((label) => (
                    <th key={label} className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-slate-700">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center">
                      <Loader2 className="w-6 h-6 animate-spin text-emerald-500 inline-block" />
                    </td>
                  </tr>
                ) : data.rules.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                      No markup rules. Customers pay the restaurant's menu prices.
                    </td>
                  </tr>
                ) : (
                  data.rules.map((rule) => (
                    <tr key={rule._id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-800">
                        {appliesTo(rule)}
                        {rule.targetMissing && (
                          <span className="mt-1 flex items-center gap-1 text-xs text-amber-600">
                            <AlertTriangle className="w-3.5 h-3.5" /> No longer exists, so this rule does nothing
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{rule.zoneName || "—"}</td>
                      <td className="px-4 py-3 font-semibold text-slate-800">{markupText(rule)}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            change(
                              () => adminAPI.setPriceMarkupStatus(rule._id, rule.status === "active" ? "inactive" : "active"),
                              rule.status === "active" ? "Markup switched off" : "Markup switched on"
                            )
                          }
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            rule.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {rule.status === "active" ? "On" : "Off"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => edit(rule)}
                          disabled={rule.targetMissing}
                          className="p-2 text-slate-500 hover:text-emerald-600 disabled:opacity-30"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          disabled={busy}
                          onClick={() =>
                            window.confirm(`Delete the markup for "${appliesTo(rule)}"?`) &&
                            change(() => adminAPI.deletePriceMarkup(rule._id), "Markup deleted")
                          }
                          className="p-2 text-slate-500 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
