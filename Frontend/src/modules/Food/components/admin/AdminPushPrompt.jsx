import { useEffect, useState } from "react"
import { toast } from "sonner"
import { enablePushNotificationSound, registerWebPushForCurrentModule } from "@food/utils/firebaseMessaging"

const register = () =>
  registerWebPushForCurrentModule(window.location.pathname, { allowAdmin: true, throwOnError: true })

const currentPermission = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission)

/** Asks the admin to turn on new-order push for this browser. Hidden once it is on. */
export default function AdminPushPrompt() {
  const [permission, setPermission] = useState(currentPermission)
  const [busy, setBusy] = useState(false)

  // Already allowed: refresh this browser's token quietly
  useEffect(() => {
    if (currentPermission() === "granted") register().catch(() => {})
  }, [])

  if (permission === "granted") return null

  const enable = async () => {
    setBusy(true)
    try {
      // Must be the first thing after the tap, or mobile browsers refuse the prompt
      const result = await Notification.requestPermission()
      setPermission(result)
      if (result !== "granted") return
      await register()
      await enablePushNotificationSound()
      toast.success("New order notifications are on")
    } catch (error) {
      toast.error(error?.message || "Could not turn on notifications")
    } finally {
      setBusy(false)
    }
  }

  const message =
    permission === "unsupported"
      ? "To get order notifications on iPhone, tap Share, then Add to Home Screen, and open the panel from there."
      : permission === "denied"
        ? "Notifications are blocked. Allow them for this site in your browser settings, then reload."
        : "Get a notification when a new order arrives, even when this page is in the background."

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-orange-200 bg-orange-50 px-4 py-2 text-sm text-orange-900">
      <span>{message}</span>
      {permission === "default" && (
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          className="rounded-md bg-orange-600 px-3 py-1.5 font-medium text-white disabled:opacity-60"
        >
          {busy ? "Turning on..." : "Enable notifications"}
        </button>
      )}
    </div>
  )
}
