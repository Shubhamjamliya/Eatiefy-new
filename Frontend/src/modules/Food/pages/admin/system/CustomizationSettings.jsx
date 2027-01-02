import { useEffect, useRef, useState } from "react"
import { Loader2, SlidersHorizontal } from "lucide-react"
import { toast } from "sonner"
import { adminAPI } from "@food/api"
import { Card, CardHeader, CardTitle, CardContent } from "@food/components/ui/card"
import { Label } from "@food/components/ui/label"
import { Switch } from "@food/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@food/components/ui/dialog"
import ZoneScopedPage from "@food/components/admin/zones/ZoneScopedPage"

// Keys and defaults mirror CUSTOMIZATION_TOGGLES in the backend (moduleAccess.service.js).
const GROUPS = [
  {
    title: "Modules",
    toggles: [
      {
        key: "takeaway_enabled",
        label: "Takeaway",
        description: "When OFF, takeaway is hidden in every app and new takeaway orders are refused.",
        defaultValue: true,
      },
      {
        key: "takeaway_pay_at_pickup_enabled",
        label: "Takeaway Pay at Pickup",
        description:
          "Master switch for Pay at Pickup (customer places the order and pays online at the counter). Each restaurant must also opt in.",
        defaultValue: true,
      },
      {
        key: "sweets_enabled",
        label: "Sweets & Bakery",
        description: "When OFF, the Sweets & Bakery tab and pages are hidden everywhere.",
        defaultValue: false,
      },
    ],
  },
  {
    title: "Checkout payments",
    toggles: [
      {
        key: "cod_enabled",
        label: "Cash on Delivery (global)",
        description: "Master switch for cash on delivery. Turning it OFF removes cash at checkout for everyone.",
        defaultValue: true,
      },
      {
        key: "delivery_cod_enabled",
        label: "Delivery COD",
        description: "Cash on delivery for delivery orders.",
        defaultValue: true,
      },
      {
        key: "wallet_payment_enabled",
        label: "Wallet payment",
        description: "Paying from the Eatiefy wallet at checkout.",
        defaultValue: true,
      },
      {
        key: "online_payment_enabled",
        label: "Online payment",
        description: "Razorpay online payment at checkout.",
        defaultValue: true,
      },
    ],
  },
  {
    title: "Restaurant onboarding",
    toggles: [
      {
        key: "restaurant_onboarding_razorpay_enabled",
        label: "Onboarding fee (Razorpay)",
        description:
          "Require restaurants to pay the one-time onboarding fee when they register. When OFF, registration skips payment entirely - admin approval is still required. Customer, order, delivery and refund payments are not affected.",
        defaultValue: true,
        confirm: {
          on: {
            title: "Turn the onboarding fee ON?",
            body: "New restaurants will have to complete the Razorpay payment during onboarding.",
            action: "Turn ON",
          },
          off: {
            title: "Turn the onboarding fee OFF?",
            body: "New restaurants will no longer be asked for a Razorpay payment. Admin approval will still be required.",
            action: "Turn OFF",
          },
        },
      },
    ],
  },
]

const ALL_TOGGLES = GROUPS.flatMap((g) => g.toggles)
const defaultsMap = () => Object.fromEntries(ALL_TOGGLES.map((t) => [t.key, t.defaultValue]))

// The switches a zone may set differently (ZONE_CUSTOMIZATION_KEYS in the backend).
const ZONE_LABELS = {
  cod_enabled: "Cash on Delivery",
  delivery_cod_enabled: "Delivery COD",
  takeaway_pay_at_pickup_enabled: "Takeaway Pay at Pickup",
  wallet_payment_enabled: "Wallet payment",
  online_payment_enabled: "Online payment",
}

function ZoneSwitches({ zoneId, zoneName }) {
  const [data, setData] = useState(null)
  const [savingKey, setSavingKey] = useState(null)

  useEffect(() => {
    adminAPI
      .getZoneCustomizationSettings(zoneId)
      .then((res) => setData(res?.data?.data || null))
      .catch(() => toast.error("Failed to load the zone's settings"))
  }, [zoneId])

  const save = async (key, value) => {
    setSavingKey(key)
    try {
      const res = await adminAPI.updateZoneCustomizationSettings({ zoneId, [key]: value })
      setData(res?.data?.data || null)
      toast.success(
        value === null
          ? `${ZONE_LABELS[key]} now follows the platform`
          : `${ZONE_LABELS[key]} turned ${value ? "ON" : "OFF"} for ${zoneName}`,
      )
    } catch (e) {
      toast.error(e?.response?.data?.message || "Could not save the setting")
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <p className="text-sm text-slate-500">
        Checkout payments for {zoneName}. A switch you have not changed here follows the platform setting. Cash at
        checkout needs both Cash on Delivery and Delivery COD to be ON.
      </p>
      {!data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-slate-500" />
        </div>
      ) : (
        <Card>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 pt-6">
            {data.zoneKeys.map((key) => (
              <div key={key} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/50 p-4">
                <div className="min-w-0">
                  <Label htmlFor={key} className="text-sm font-semibold text-slate-900">
                    {ZONE_LABELS[key] || key}
                  </Label>
                  {data.overridden[key] ? (
                    <p className="text-xs text-slate-500 mt-1">
                      Set for this zone.{" "}
                      <button type="button" className="text-blue-600 underline" disabled={savingKey === key} onClick={() => save(key, null)}>
                        Follow the platform ({data.defaults[key] ? "ON" : "OFF"})
                      </button>
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 mt-1">Follows the platform setting.</p>
                  )}
                </div>
                <Switch
                  id={key}
                  checked={data.settings[key] === true}
                  disabled={savingKey === key}
                  onCheckedChange={(next) => save(key, next)}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export default function CustomizationSettings() {
  return (
    <ZoneScopedPage defaultLabel="All zones (platform settings)">
      {({ zoneId, zoneName }) => (zoneId ? <ZoneSwitches zoneId={zoneId} zoneName={zoneName} /> : <PlatformSwitches />)}
    </ZoneScopedPage>
  )
}

function PlatformSwitches() {
  const [settings, setSettings] = useState(defaultsMap)
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState(null)
  const [pending, setPending] = useState(null) // { toggle, next }
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    ;(async () => {
      try {
        const res = await adminAPI.getCustomizationSettings()
        const data = res?.data?.data || {}
        if (mounted.current) setSettings({ ...defaultsMap(), ...data })
      } catch {
        toast.error("Failed to load customization settings")
      } finally {
        if (mounted.current) setLoading(false)
      }
    })()
    return () => {
      mounted.current = false
    }
  }, [])

  const save = async (toggle, next) => {
    const previous = settings[toggle.key]
    setSettings((s) => ({ ...s, [toggle.key]: next }))
    setSavingKey(toggle.key)
    try {
      const res = await adminAPI.updateCustomizationSettings({ [toggle.key]: next })
      setSettings((s) => ({ ...s, ...(res?.data?.data || {}) }))
      toast.success(`${toggle.label} turned ${next ? "ON" : "OFF"}`)
    } catch (e) {
      setSettings((s) => ({ ...s, [toggle.key]: previous }))
      toast.error(e?.response?.data?.message || "Could not save the setting")
    } finally {
      setSavingKey(null)
    }
  }

  const onToggle = (toggle, next) => {
    if (toggle.confirm) setPending({ toggle, next })
    else save(toggle, next)
  }

  const confirmCopy = pending ? (pending.next ? pending.toggle.confirm.on : pending.toggle.confirm.off) : null

  return (
    <div className="p-4 lg:p-6 w-full min-h-screen bg-slate-50 space-y-4">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-lg bg-slate-100">
          <SlidersHorizontal className="w-5 h-5 text-slate-700" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customization Settings</h1>
          <p className="text-sm text-slate-500">On/off switches for the whole platform. Changes apply right away.</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-slate-500" />
        </div>
      ) : (
        GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader>
              <CardTitle className="text-base">{group.title}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
              {group.toggles.map((toggle) => (
                <div
                  key={toggle.key}
                  className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/50 p-4"
                >
                  <div className="min-w-0">
                    <Label htmlFor={toggle.key} className="text-sm font-semibold text-slate-900">
                      {toggle.label}
                    </Label>
                    <p className="text-xs text-slate-500 mt-1">{toggle.description}</p>
                  </div>
                  <Switch
                    id={toggle.key}
                    checked={settings[toggle.key] === true}
                    disabled={savingKey === toggle.key}
                    onCheckedChange={(next) => onToggle(toggle, next)}
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}

      <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmCopy?.title}</DialogTitle>
            <DialogDescription>{confirmCopy?.body}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm"
              onClick={() => {
                const p = pending
                setPending(null)
                if (p) save(p.toggle, p.next)
              }}
            >
              {confirmCopy?.action}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
