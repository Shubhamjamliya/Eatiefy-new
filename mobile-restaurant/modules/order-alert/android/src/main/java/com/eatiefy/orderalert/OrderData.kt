package com.eatiefy.orderalert

import org.json.JSONObject
import java.util.Locale

/**
 * One new order as the restaurant card shows it. Built from the FCM new_order data map (backend
 * order.helpers notifyRestaurantNewOrder) or from the JS order object (socket) via [fromMap].
 */
data class OrderData(
  val orderMongoId: String,
  val displayOrderId: String,
  val total: Double,
  val itemCount: Int,
  val itemsSummary: String,
  val customerName: String,
  val isCod: Boolean,
  val offeredAt: Long,
  val expiresAt: Long,
) {
  /** One card per order: the push and the socket copy of the same order are shown once. */
  val key: String get() = orderMongoId

  /**
   * Time left to accept: the app's accept window (expiresAt - offeredAt). If the phone clock is clearly
   * wrong (order "from the future" or many minutes old), the full window is used.
   */
  fun remainingMs(now: Long = System.currentTimeMillis()): Long {
    val window = if (expiresAt > offeredAt && offeredAt > 0) expiresAt - offeredAt else DEFAULT_WINDOW_MS
    if (offeredAt <= 0) return window
    val elapsed = now - offeredAt
    if (elapsed < -CLOCK_SKEW_TOLERANCE_MS || elapsed > window + MAX_STALE_MS) return window
    return (window - elapsed.coerceAtLeast(0)).coerceAtMost(window)
  }

  val totalText: String
    get() = if (total % 1.0 == 0.0) "₹${total.toLong()}" else "₹" + String.format(Locale.US, "%.2f", total)

  val orderLabel: String get() = if (displayOrderId.startsWith("#")) displayOrderId else "#$displayOrderId"

  val itemCountText: String? get() = if (itemCount > 0) "$itemCount item" + (if (itemCount == 1) "" else "s") else null

  /** "#FOD-10000013 · 1 item · Aman" */
  val metaText: String
    get() = listOfNotNull(orderLabel, itemCountText, customerName.trim().takeIf { it.isNotEmpty() }).joinToString(" · ")

  fun toJson(): JSONObject = JSONObject().apply {
    put("orderMongoId", orderMongoId)
    put("displayOrderId", displayOrderId)
    put("total", total)
    put("itemCount", itemCount)
    put("itemsSummary", itemsSummary)
    put("customerName", customerName)
    put("isCod", isCod)
    put("offeredAt", offeredAt)
    put("expiresAt", expiresAt)
  }

  /** Shape handed back to JS (consumePendingActions / onOrderAction). */
  fun toJsMap(): Map<String, Any?> = mapOf(
    "orderMongoId" to orderMongoId,
    "orderId" to displayOrderId,
    "total" to total,
    "itemCount" to itemCount,
    "itemsSummary" to itemsSummary,
    "customerName" to customerName,
    "isCod" to isCod,
    "offeredAt" to offeredAt.toDouble(),
    "expiresAt" to expiresAt.toDouble(),
  )

  companion object {
    const val DEFAULT_WINDOW_MS = 180_000L
    private const val CLOCK_SKEW_TOLERANCE_MS = 15_000L
    private const val MAX_STALE_MS = 10 * 60_000L

    fun isCodMethod(method: String?): Boolean =
      method?.trim()?.lowercase() in setOf("cash", "cod", "cash_on_delivery")

    private fun num(v: Any?): Double? = when (v) {
      null -> null
      is Number -> v.toDouble()
      else -> v.toString().trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    }?.takeIf { !it.isNaN() && !it.isInfinite() }

    private fun str(v: Any?): String = v?.toString()?.trim().orEmpty()

    /** Accepts both the push data keys and the JS card keys. Null when it has no order id. */
    fun fromMap(m: Map<String, Any?>): OrderData? {
      val mongoId = str(m["orderMongoId"]).ifEmpty { str(m["orderId"]) }
      if (mongoId.isEmpty()) return null
      val offeredAt = num(m["offeredAt"])?.toLong() ?: 0L
      val expiresAt = num(m["expiresAt"])?.toLong()
        ?: if (offeredAt > 0) offeredAt + DEFAULT_WINDOW_MS else 0L
      val isCod = when (val c = m["isCod"]) {
        is Boolean -> c
        is String -> c.equals("true", true)
        else -> isCodMethod(str(m["paymentMethod"]))
      }
      return OrderData(
        orderMongoId = mongoId,
        displayOrderId = str(m["displayOrderId"]).ifEmpty { mongoId },
        total = num(m["total"]) ?: num(m["orderTotal"]) ?: 0.0,
        itemCount = (num(m["itemCount"]) ?: 0.0).toInt(),
        itemsSummary = str(m["itemsSummary"]),
        customerName = str(m["customerName"]),
        isCod = isCod,
        offeredAt = offeredAt,
        expiresAt = expiresAt,
      )
    }

    fun fromJson(json: String?): OrderData? {
      if (json.isNullOrEmpty()) return null
      return try {
        val o = JSONObject(json)
        val map = HashMap<String, Any?>()
        o.keys().forEach { k -> map[k] = o.opt(k) }
        fromMap(map)
      } catch (e: Exception) {
        null
      }
    }
  }
}
