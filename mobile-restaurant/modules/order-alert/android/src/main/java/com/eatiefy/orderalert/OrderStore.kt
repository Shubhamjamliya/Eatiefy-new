package com.eatiefy.orderalert

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Small app-private store shared by the push service, the alert service and the JS module:
 *  - session: API base URL + restaurant access token (mirrored by JS on login/refresh, cleared on
 *    logout), used to read the order status and to auto-reject when the accept window runs out;
 *  - enabled: false after logout, so a late push shows nothing;
 *  - handled orders (dedupe FCM vs socket copies of the same order);
 *  - pending actions the JS side picks up when it starts or comes to the foreground.
 */
object OrderStore {
  private const val PREFS = "hm_order_alert"
  private const val K_API = "apiBaseUrl"
  private const val K_TOKEN = "accessToken"
  private const val K_ENABLED = "enabled"
  private const val K_HANDLED = "handled"
  private const val K_ACTIONS = "actions"
  private const val HANDLED_TTL_MS = 10 * 60_000L
  private const val ACTION_TTL_MS = 5 * 60_000L

  /** Set by OrderAlertModule while the JS runtime is alive. */
  @Volatile
  var actionListener: ((Map<String, Any?>) -> Unit)? = null

  private fun prefs(ctx: Context): SharedPreferences =
    ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun setSession(ctx: Context, apiBaseUrl: String?, accessToken: String?, enabled: Boolean) {
    prefs(ctx).edit()
      .putString(K_API, apiBaseUrl?.trimEnd('/'))
      .putString(K_TOKEN, accessToken)
      .putBoolean(K_ENABLED, enabled)
      .apply()
  }

  fun clearSession(ctx: Context) {
    prefs(ctx).edit().remove(K_API).remove(K_TOKEN).putBoolean(K_ENABLED, false).remove(K_ACTIONS).apply()
  }

  fun apiBaseUrl(ctx: Context): String? = prefs(ctx).getString(K_API, null)
  fun accessToken(ctx: Context): String? = prefs(ctx).getString(K_TOKEN, null)

  /** Unknown (JS never ran on this build yet) counts as enabled: the backend pushes only logged-in devices. */
  fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(K_ENABLED, true)

  @Synchronized
  fun wasHandled(ctx: Context, key: String): Boolean {
    val map = readHandled(ctx)
    return map.has(key)
  }

  @Synchronized
  fun markHandled(ctx: Context, key: String) {
    val map = readHandled(ctx)
    map.put(key, System.currentTimeMillis())
    prefs(ctx).edit().putString(K_HANDLED, map.toString()).apply()
  }

  private fun readHandled(ctx: Context): JSONObject {
    val now = System.currentTimeMillis()
    val src = try {
      JSONObject(prefs(ctx).getString(K_HANDLED, null) ?: "{}")
    } catch (e: Exception) {
      JSONObject()
    }
    val out = JSONObject()
    src.keys().forEach { k ->
      val at = src.optLong(k, 0L)
      if (now - at < HANDLED_TTL_MS) out.put(k, at)
    }
    return out
  }

  /** type: "accept" | "view" | "dismissed" | "expired". */
  @Synchronized
  fun addAction(ctx: Context, type: String, offer: OrderData) {
    val arr = readActions(ctx)
    val entry = JSONObject().put("type", type).put("at", System.currentTimeMillis()).put("offer", offer.toJson())
    arr.put(entry)
    prefs(ctx).edit().putString(K_ACTIONS, arr.toString()).apply()
    val payload = mapOf<String, Any?>("type" to type, "at" to entry.getLong("at").toDouble(), "offer" to offer.toJsMap())
    try {
      actionListener?.invoke(payload)
    } catch (e: Exception) {
      // JS bridge gone; the action stays queued for consumeActions.
    }
  }

  @Synchronized
  fun consumeActions(ctx: Context): List<Map<String, Any?>> {
    val arr = readActions(ctx)
    prefs(ctx).edit().remove(K_ACTIONS).apply()
    val out = ArrayList<Map<String, Any?>>()
    for (i in 0 until arr.length()) {
      val e = arr.optJSONObject(i) ?: continue
      val offer = OrderData.fromJson(e.optJSONObject("offer")?.toString()) ?: continue
      out.add(mapOf("type" to e.optString("type"), "at" to e.optLong("at").toDouble(), "offer" to offer.toJsMap()))
    }
    return out
  }

  private fun readActions(ctx: Context): JSONArray {
    val now = System.currentTimeMillis()
    val src = try {
      JSONArray(prefs(ctx).getString(K_ACTIONS, null) ?: "[]")
    } catch (e: Exception) {
      JSONArray()
    }
    val out = JSONArray()
    for (i in 0 until src.length()) {
      val e = src.optJSONObject(i) ?: continue
      if (now - e.optLong("at", 0L) < ACTION_TTL_MS) out.put(e)
    }
    return out
  }
}
