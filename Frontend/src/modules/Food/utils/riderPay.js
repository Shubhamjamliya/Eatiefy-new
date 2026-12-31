/**
 * What a delivery partner earns for a trip, worked out from the admin's commission rules.
 * The sum is the same as getRiderEarning in
 * Backend/src/modules/food/orders/services/order.service.js, so keep the two in step.
 */
const num = (value) => Number(value || 0)
const maxOf = (rule) => (rule.maxDistance === null || rule.maxDistance === undefined ? null : Number(rule.maxDistance))
const tidy = (value) => Math.round(value * 100) / 100

export const rupees = (value) => {
  const amount = tidy(num(value))
  return `₹${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
}

export const km = (value) => `${tidy(num(value))}`

export const rangeLabel = (rule) =>
  maxOf(rule) === null ? `Over ${km(rule.minDistance)} km` : `${km(rule.minDistance)}–${km(maxOf(rule))} km`

/** Switched-on rules, nearest distance first. */
export const activeRules = (rules = []) =>
  rules.filter((rule) => rule && rule.status !== false).sort((a, b) => num(a.minDistance) - num(b.minDistance))

/** `total` is what the rider gets, `exact` the sum before rounding, `parts` how it adds up. */
export function riderPay(rules, distance) {
  const nothing = { total: 0, exact: 0, parts: [] }
  const sorted = activeRules(rules)
  const trip = Number(distance)
  const start = sorted.find((rule) => num(rule.minDistance) === 0)
  if (!start || !Number.isFinite(trip) || trip <= 0) return nothing

  const parts = []
  let exact = num(start.basePayout)
  if (exact > 0) parts.push({ fixed: true, amount: exact })

  for (const rule of sorted) {
    const perKm = num(rule.commissionPerKm)
    const from = num(rule.minDistance)
    if (!(perKm > 0) || trip <= from) continue
    const to = maxOf(rule) === null ? trip : Math.min(trip, maxOf(rule))
    const distanceInRange = Math.max(0, to - from)
    if (!(distanceInRange > 0)) continue
    exact += distanceInRange * perKm
    parts.push({ from, to, km: distanceInRange, perKm, amount: distanceInRange * perKm })
  }

  if (!Number.isFinite(exact) || exact <= 0) return nothing
  return { total: Math.round(exact), exact, parts }
}

/** Plain-language warnings about a rule set that would pay riders wrongly. */
export function ruleProblems(rules) {
  const sorted = activeRules(rules)
  if (!sorted.length) return ["No rule is switched on, so riders are paid ₹0."]

  const problems = []
  const gaps = []
  let overlap = null
  let coveredTo = 0
  let previous = null

  if (num(sorted[0].minDistance) > 0) problems.push("No rule starts at 0 km, so riders are paid ₹0.")

  for (const rule of sorted) {
    const from = num(rule.minDistance)
    if (previous && from < coveredTo) overlap = overlap || [previous, rule]
    else if (previous && from > coveredTo) gaps.push(`${km(coveredTo)}–${km(from)} km`)
    if (from > 0 && num(rule.basePayout) > 0) {
      problems.push(
        `The fixed ${rupees(rule.basePayout)} on the ${rangeLabel(rule)} rule is not used. Only the rule starting at 0 km pays a fixed amount.`
      )
    }
    const end = maxOf(rule) === null ? Infinity : maxOf(rule)
    if (end >= coveredTo) {
      coveredTo = end
      previous = rule
    }
  }

  if (overlap) {
    problems.push(
      `Ranges overlap (${rangeLabel(overlap[0])} and ${rangeLabel(overlap[1])}), so riders can be paid twice for the same km. Switch one of them off.`
    )
  }
  if (gaps.length) problems.push(`No rule covers ${gaps.join(", ")}, so those km are not paid.`)
  if (coveredTo !== Infinity) problems.push(`Nothing is added for km beyond ${km(coveredTo)}.`)
  return problems
}
