import { useState } from "react"
import { isKotAuto, setKotAuto } from "@food/utils/kot"

export default function KotAutoToggle({ className = "" }) {
  const [on, setOn] = useState(isKotAuto)

  return (
    <label className={`flex items-center gap-2 text-xs text-gray-700 cursor-pointer ${className}`}>
      <input
        type="checkbox"
        className="h-4 w-4 accent-primary"
        checked={on}
        onChange={(e) => {
          setKotAuto(e.target.checked)
          setOn(e.target.checked)
        }}
      />
      Print KOT automatically when I accept an order
    </label>
  )
}
