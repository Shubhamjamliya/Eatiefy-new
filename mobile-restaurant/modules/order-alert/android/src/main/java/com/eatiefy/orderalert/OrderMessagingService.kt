package com.eatiefy.orderalert

import android.app.ActivityManager
import android.content.Context
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * The app's FCM entry point (declared with a higher priority than expo-notifications' own service).
 *  - new_order while the app is NOT on screen -> the new-order card (OrderAlertService);
 *  - order_cancelled (customer cancelled) / a status update that moved the order on -> close its card;
 *  - everything else, and new_order while the app is open -> expo-notifications exactly as before
 *    (in-app ring + new-order popup, tray notifications, token refresh).
 */
class OrderMessagingService : FirebaseMessagingService() {
  private val expo by lazy { ExpoMessagingBridge(this) }

  override fun onMessageReceived(message: RemoteMessage) {
    val data = message.data
    val type = data["type"]?.trim()?.lowercase().orEmpty()
    val id = data["orderMongoId"]?.takeIf { it.isNotBlank() } ?: data["orderId"]
    var handled = false
    try {
      when (type) {
        "new_order" -> handled = showOrderCard(this, data)
        "order_cancelled" -> if (!id.isNullOrBlank()) OrderAlertService.dismissOrder(this, id)
        "order_status_update" -> {
          val status = data["orderStatus"]?.trim()?.lowercase().orEmpty()
          if (!id.isNullOrBlank() && status.isNotEmpty() && status !in setOf("created", "confirmed", "pending")) {
            OrderAlertService.dismissOrder(this, id)
          }
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "order card failed: ${e.message}")
    }
    if (!handled) expo.onMessageReceived(message)
  }

  override fun onNewToken(token: String) {
    expo.onNewToken(token)
  }

  override fun onDeletedMessages() {
    expo.onDeletedMessages()
  }

  companion object {
    private const val TAG = "OrderMessagingService"

    /** Scheduled orders further ahead than this are not rung for (the app's socket rule). */
    private const val SCHEDULED_RING_WINDOW_MS = 15 * 60_000L

    /** True when the card took the order; false -> let the normal (in-app) flow handle it. */
    fun showOrderCard(ctx: Context, data: Map<String, Any?>): Boolean {
      if (isAppInForeground(ctx)) return false
      if (!OrderStore.isEnabled(ctx)) return false
      val order = OrderData.fromMap(data) ?: return false
      val scheduledAt = data["scheduledAt"]?.toString()?.trim()?.toLongOrNull()
      if (scheduledAt != null && scheduledAt > System.currentTimeMillis() + SCHEDULED_RING_WINDOW_MS) {
        // A later scheduled order: a normal notification, no ringing card.
        OrderAlertService.postWaitingNotification(ctx, listOf(order))
        return true
      }
      if (order.remainingMs() <= 0) return true // stale: nothing to show, nothing to ring
      return OrderAlertService.show(ctx, order)
    }

    fun isAppInForeground(ctx: Context): Boolean {
      val info = ActivityManager.RunningAppProcessInfo()
      ActivityManager.getMyMemoryState(info)
      return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }
  }
}

/**
 * Calls expo-notifications' FirebaseMessagingDelegate by reflection, so this module doesn't need a
 * compile-time dependency on expo-notifications' internals (it ships as a prebuilt AAR).
 */
private class ExpoMessagingBridge(context: Context) {
  private val delegate: Any? = try {
    Class.forName("expo.modules.notifications.service.delegates.FirebaseMessagingDelegate")
      .getConstructor(Context::class.java)
      .newInstance(context)
  } catch (e: Throwable) {
    Log.e("OrderMessagingService", "expo-notifications delegate unavailable: ${e.message}")
    null
  }

  private fun call(name: String, types: Array<Class<*>>, args: Array<Any>) {
    val d = delegate ?: return
    try {
      d.javaClass.getMethod(name, *types).invoke(d, *args)
    } catch (e: Throwable) {
      Log.e("OrderMessagingService", "expo $name failed: ${e.cause?.message ?: e.message}")
    }
  }

  fun onMessageReceived(message: RemoteMessage) =
    call("onMessageReceived", arrayOf(RemoteMessage::class.java), arrayOf(message))

  fun onNewToken(token: String) = call("onNewToken", arrayOf(String::class.java), arrayOf(token))

  fun onDeletedMessages() = call("onDeletedMessages", emptyArray(), emptyArray())
}
