package com.eatiefy.offeralert

import android.app.ActivityManager
import android.content.Context
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * The app's FCM entry point (declared with a higher priority than expo-notifications' own service).
 *  - new_order while the app is NOT on screen -> the offer card (OfferAlertService);
 *  - order_claimed / order_cancelled for the offer on the card -> close it;
 *  - everything else, and new_order while the app is open -> expo-notifications exactly as before
 *    (in-app ring + offer modal, tray notifications, background task, token refresh).
 */
class OfferMessagingService : FirebaseMessagingService() {
  private val expo by lazy { ExpoMessagingBridge(this) }

  override fun onMessageReceived(message: RemoteMessage) {
    val data = message.data
    val type = data["type"]?.trim()?.lowercase().orEmpty()
    var handled = false
    try {
      when (type) {
        "new_order" -> handled = showOfferCard(this, data)
        "order_claimed", "order_cancelled", "order_reassigned_elsewhere", "order_auto_killed" -> {
          val id = data["orderMongoId"]?.takeIf { it.isNotBlank() } ?: data["orderId"]
          if (!id.isNullOrBlank()) OfferAlertService.dismissOrder(this, id)
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "offer card failed: ${e.message}")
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
    private const val TAG = "OfferMessagingService"

    /** True when the card took the offer; false -> let the normal (in-app) flow handle it. */
    fun showOfferCard(ctx: Context, data: Map<String, Any?>): Boolean {
      if (isAppInForeground(ctx)) return false
      if (!OfferStore.isEnabled(ctx)) return false
      @Suppress("UNCHECKED_CAST")
      val offer = OfferData.fromMap(data) ?: return false
      if (offer.remainingMs() <= 0) return true // stale: nothing to show, nothing to ring
      return OfferAlertService.show(ctx, offer)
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
    Log.e("OfferMessagingService", "expo-notifications delegate unavailable: ${e.message}")
    null
  }

  private fun call(name: String, types: Array<Class<*>>, args: Array<Any>) {
    val d = delegate ?: return
    try {
      d.javaClass.getMethod(name, *types).invoke(d, *args)
    } catch (e: Throwable) {
      Log.e("OfferMessagingService", "expo $name failed: ${e.cause?.message ?: e.message}")
    }
  }

  fun onMessageReceived(message: RemoteMessage) =
    call("onMessageReceived", arrayOf(RemoteMessage::class.java), arrayOf(message))

  fun onNewToken(token: String) = call("onNewToken", arrayOf(String::class.java), arrayOf(token))

  fun onDeletedMessages() = call("onDeletedMessages", emptyArray(), emptyArray())
}
