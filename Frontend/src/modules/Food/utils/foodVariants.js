const toArray = (value) => (Array.isArray(value) ? value : [])

export const normalizeFoodVariants = (value) =>
  toArray(value)
    .map((entry = {}, index) => {
      const id = String(entry?.id || entry?._id || `variant-${index}`)
      const name = String(entry?.name || "").trim()
      const price = Number(entry?.price)
      if (!name || !Number.isFinite(price) || price <= 0) return null

      return {
        id,
        _id: id,
        name,
        price,
      }
    })
    .filter(Boolean)

export const getFoodVariants = (item = {}) =>
  normalizeFoodVariants(item?.variants || item?.variations || [])

export const hasFoodVariants = (item = {}) => getFoodVariants(item).length > 0

export const getDefaultFoodVariant = (item = {}) => getFoodVariants(item)[0] || null

export const getFoodDisplayPrice = (item = {}) => {
  const variants = getFoodVariants(item)
  if (variants.length > 0) {
    return Math.min(...variants.map((variant) => Number(variant.price) || 0))
  }

  const price = Number(item?.price)
  return Number.isFinite(price) ? price : 0
}

export const getFoodPriceLabel = (item = {}) => {
  const price = getFoodDisplayPrice(item)
  return hasFoodVariants(item) ? `Starting from ₹${Math.round(price)}` : `₹${Math.round(price)}`
}

export const buildCartLineId = (itemId, variantId = "", extras = []) => {
  const ticked = extras.map((e) => String(e.extraId)).sort().join(",")
  return `${String(itemId || "")}::${String(variantId || "base")}${ticked ? `::${ticked}` : ""}`
}

export const getAvailableExtras = (item = {}) => (item?.extras || []).filter((e) => e.isAvailable !== false)

const extrasTotal = (extras) => (extras || []).reduce((sum, e) => sum + (Number(e.price) || 0), 0)

// A cart line's price includes its ticked extras; this swaps them for a new set.
export const withExtras = (line, extras) => {
  const change = extrasTotal(extras) - extrasTotal(line.extras)
  const lineItemId = buildCartLineId(line.itemId || line.id, line.variantId, extras)
  return {
    ...line,
    id: lineItemId,
    lineItemId,
    extras,
    price: (Number(line.price) || 0) + change,
    originalPrice: (Number(line.originalPrice) || Number(line.price) || 0) + change,
  }
}
