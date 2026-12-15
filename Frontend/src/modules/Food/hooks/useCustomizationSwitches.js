import { useEffect, useState } from "react"
import { publicAPI } from "@food/api"

// Admin on/off switches (Customization Settings). Fetched once per page load and shared.
let cached = null
let inflight = null

function load() {
  if (cached) return Promise.resolve(cached)
  if (!inflight) {
    inflight = publicAPI
      .getCustomizationSettings()
      .then((res) => {
        const d = res?.data?.data ?? res?.data ?? {}
        cached = d.settings || d || {}
        return cached
      })
      .catch(() => ({}))
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

export default function useCustomizationSwitches() {
  const [switches, setSwitches] = useState(cached || {})
  useEffect(() => {
    let alive = true
    load().then((s) => alive && setSwitches(s))
    return () => {
      alive = false
    }
  }, [])
  // sweets is opt-in (default off); everything else defaults on.
  return { switches, sweetsEnabled: switches.sweets_enabled === true }
}
