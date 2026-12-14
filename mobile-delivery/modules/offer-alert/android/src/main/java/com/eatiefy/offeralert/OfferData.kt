package com.eatiefy.offeralert

import org.json.JSONObject
import java.util.Locale

/**
 * One delivery offer as the card shows it. Built from the FCM new_order data map (backend
 * order-dispatch.service) or from the JS offer object (socket / RTDB) via [fromMap].
 */
data class OfferData(
  val orderMongoId: String,
  val displayOrderId: String,
  val earning: Double,
  val dropKm: Double?,
  val pickupName: String,
  val pickupAddress: String,
  val dropAddress: String,
  val isCod: Boolean,
  val orderTotal: Double,
  val offeredAt: Long,
  val expiresAt: Long,
) {
  /** Same offer from FCM and from the socket/RTDB share this key, so it is shown once. */
  val key: String get() = "$orderMongoId:$offeredAt"

  /**
   * Time left to accept. Uses the server's offer window (expiresAt - offeredAt). If the phone clock is
   * clearly wrong (offer "from the future" or minutes old), the full window is used instead of
   * expiring a fresh offer at once.
   */
  fun remainingMs(now: Long = System.currentTimeMillis()): Long {
    val window = if (expiresAt > offeredAt && offeredAt > 0) expiresAt - offeredAt else DEFAULT_WINDOW_MS
    if (offeredAt <= 0) return window
    val elapsed = now - offeredAt
    if (elapsed < -CLOCK_SKEW_TOLERANCE_MS || elapsed > window + MAX_STALE_MS) return window
    return (window - elapsed.coerceAtLeast(0)).coerceAtMost(window)
  }

  val earningText: String
    get() = if (earning % 1.0 == 0.0) "₹${earning.toLong()}" else "₹" + String.format(Locale.US, "%.2f", earning)

  val distanceText: String?
    get() = dropKm?.let { String.format(Locale.US, "%.1f km drop", it) }

  val paymentText: String get() = if (isCod) "Collect cash" else "Prepaid"

  val pickupText: String
    get() = listOf(pickupName, pickupAddress).map { it.trim() }.filter { it.isNotEmpty() }.distinct().joinToString(", ")

  fun toJson(): JSONObject = JSONObject().apply {
    put("orderMongoId", orderMongoId)
    put("displayOrderId", displayOrderId)
    put("earning", earning)
    if (dropKm != null) put("dropKm", dropKm)
    put("pickupName", pickupName)
    put("pickupAddress", pickupAddress)
    put("dropAddress", dropAddress)
    put("isCod", isCod)
    put("orderTotal", orderTotal)
    put("offeredAt", offeredAt)
    put("expiresAt", expiresAt)
  }

  /** Shape handed back to JS (consumePendingActions / onOfferAction). */
  fun toJsMap(): Map<String, Any?> = mapOf(
    "orderMongoId" to orderMongoId,
    "orderId" to displayOrderId,
    "earning" to earning,
    "dropKm" to dropKm,
    "pickupName" to pickupName,
    "pickupAddress" to pickupAddress,
    "dropAddress" to dropAddress,
    "isCod" to isCod,
    "orderTotal" to orderTotal,
    "offeredAt" to offeredAt.toDouble(),
    "expiresAt" to expiresAt.toDouble(),
  )

  companion object {
    const val DEFAULT_WINDOW_MS = 60_000L
    private const val CLOCK_SKEW_TOLERANCE_MS = 15_000L
    private const val MAX_STALE_MS = 5 * 60_000L

    fun isCodMethod(method: String?): Boolean =
      method?.trim()?.lowercase() in setOf("cash", "cod", "cash_on_delivery")

    private fun num(v: Any?): Double? = when (v) {
      null -> null
      is Number -> v.toDouble()
      else -> v.toString().trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    }?.takeIf { !it.isNaN() && !it.isInfinite() }

    private fun str(v: Any?): String = v?.toString()?.trim().orEmpty()

    /** FCM data map of a new_order push. Returns null when it has no order id. */
    fun fromPush(data: Map<String, String>): OfferData? = fromMap(data)

    /** Accepts both the push data keys and the JS offer card keys. */
    fun fromMap(m: Map<String, Any?>): OfferData? {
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
      return OfferData(
        orderMongoId = mongoId,
        displayOrderId = str(m["displayOrderId"]).ifEmpty { mongoId },
        earning = num(m["earning"]) ?: num(m["riderEarning"]) ?: 0.0,
        dropKm = num(m["dropKm"]) ?: num(m["dropDistanceKm"]),
        pickupName = str(m["pickupName"]),
        pickupAddress = str(m["pickupAddress"]),
        dropAddress = str(m["dropAddress"]),
        isCod = isCod,
        orderTotal = num(m["orderTotal"]) ?: 0.0,
        offeredAt = offeredAt,
        expiresAt = expiresAt,
      )
    }

    fun fromJson(json: String?): OfferData? {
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
