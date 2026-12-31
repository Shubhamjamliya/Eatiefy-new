import { useState } from "react"
import { activeRules, km, rangeLabel, riderPay, ruleProblems, rupees } from "@food/utils/riderPay"

/** Explains, from the rules on the page, what a delivery partner earns. */
export default function RiderPayGuide({ rules }) {
  const [distance, setDistance] = useState("4.3")
  const sorted = activeRules(rules)
  const problems = ruleProblems(rules)
  const trip = riderPay(rules, distance)

  const pays = (rule) => {
    const perKm = Number(rule.commissionPerKm || 0)
    if (Number(rule.minDistance || 0) > 0) return perKm > 0 ? `+ ${rupees(perKm)} per km` : "Nothing extra"
    const fixed = `${rupees(rule.basePayout)} fixed`
    return perKm > 0 ? `${fixed} + ${rupees(perKm)} per km` : fixed
  }

  const totalAtEnd = (rule) => {
    if (rule.maxDistance !== null && rule.maxDistance !== undefined) {
      return rupees(riderPay(rules, rule.maxDistance).total)
    }
    const example = Math.floor(Number(rule.minDistance || 0)) + 1
    return `${rupees(riderPay(rules, example).total)} at ${km(example)} km`
  }

  return (
    <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-slate-700">
      <h2 className="font-semibold text-blue-900">How rider pay works</h2>
      <p className="mt-1 text-slate-600">
        The rider gets a fixed amount for the first range. Each range after it adds its own amount for every km that falls
        inside it, so the rules <strong>add up</strong>. Only rules that are switched on count.
      </p>

      {problems.length > 0 && (
        <ul role="alert" className="mt-3 space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-800">
          {problems.map((problem, index) => (
            <li key={index}>⚠ {problem}</li>
          ))}
        </ul>
      )}

      {sorted.length > 0 && (
        <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full">
              <thead className="bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wider text-slate-700">
                <tr>
                  <th className="px-3 py-2">Distance</th>
                  <th className="px-3 py-2">Pays</th>
                  <th className="px-3 py-2">Rider has earned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sorted.map((rule) => (
                  <tr key={rule._id}>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{rangeLabel(rule)}</td>
                    <td className="px-3 py-1.5">{pays(rule)}</td>
                    <td className="px-3 py-1.5 font-semibold text-slate-900">{totalAtEnd(rule)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <label className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
              Try a distance
              <input
                type="number"
                min="0"
                step="0.1"
                value={distance}
                onChange={(e) => setDistance(e.target.value)}
                className="w-24 rounded-lg border border-slate-300 px-3 py-1.5 font-normal focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              km
            </label>
            {trip.parts.length > 0 ? (
              <>
                <ul className="mt-3 space-y-1">
                  {trip.parts.map((part, index) => (
                    <li key={index} className="flex justify-between gap-3">
                      <span>
                        {part.fixed
                          ? "Fixed amount"
                          : `${km(part.from)}–${km(part.to)} km: ${km(part.km)} km × ${rupees(part.perKm)}`}
                      </span>
                      <span>{rupees(part.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between gap-3 border-t border-slate-200 pt-2 font-bold text-slate-900">
                  <span>Rider gets</span>
                  <span>
                    {rupees(trip.total)}
                    {Math.abs(trip.exact - trip.total) >= 0.005 && (
                      <span className="ml-1 font-normal text-slate-500">({rupees(trip.exact)} rounded)</span>
                    )}
                  </span>
                </p>
              </>
            ) : (
              <p className="mt-3 text-slate-500">The rider would get ₹0 for this distance.</p>
            )}
          </div>
        </div>
      )}

      <ul className="mt-3 list-disc pl-5 text-slate-600">
        <li>Distance is from the restaurant to the customer. If either has no map location, the rider gets ₹0.</li>
        <li>Pay is fixed when the order is placed, so changes here apply to new orders only.</li>
        <li>The Delivery Bonus Amount set under Delivery &amp; Platform Fee is added on top.</li>
        <li>The delivery fee the customer pays is set separately.</li>
      </ul>
    </div>
  )
}
