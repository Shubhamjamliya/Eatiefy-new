package com.eatiefy.orderalert

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS API: src/lib/orderCard.js. Android only. */
class OrderAlertModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  override fun definition() = ModuleDefinition {
    Name("OrderAlert")

    Events("onOrderAction")

    OnCreate {
      OrderStore.actionListener = { payload -> sendEvent("onOrderAction", payload) }
    }

    OnDestroy {
      OrderStore.actionListener = null
    }

    /** Mirror of the restaurant session (status check + auto-reject); enabled=false after logout. */
    Function("setSession") { apiBaseUrl: String?, accessToken: String?, enabled: Boolean ->
      OrderStore.setSession(context, apiBaseUrl, accessToken, enabled)
    }

    Function("clearSession") {
      OrderStore.clearSession(context)
      OrderAlertService.dismissAll(context)
    }

    /** Order that arrived over the socket while the app is in the background. */
    Function("showOrder") { order: Map<String, Any?> ->
      OrderMessagingService.showOrderCard(context, order)
    }

    Function("dismissOrder") { orderId: String ->
      OrderAlertService.dismissOrder(context, orderId)
    }

    /** App is on screen again: its own new-order popup takes over. */
    Function("dismissAll") {
      OrderAlertService.dismissAll(context)
    }

    /** Accept / view / swipe / expiry done on the card since JS last looked. */
    Function("consumePendingActions") {
      OrderStore.consumeActions(context)
    }

    Function("getPermissionStatus") {
      val ctx = context
      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
      mapOf(
        "overlay" to (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx)),
        "fullScreenIntent" to (Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent()),
        "notifications" to nm.areNotificationsEnabled(),
        "batteryUnrestricted" to (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || pm.isIgnoringBatteryOptimizations(ctx.packageName)),
        "manufacturer" to Build.MANUFACTURER.orEmpty(),
      )
    }

    Function("openOverlaySettings") {
      openSettings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, withPackageUri = true)
    }

    Function("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        openSettings(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, withPackageUri = true)
      } else {
        openAppDetails()
      }
    }

    Function("openBatterySettings") {
      openSettings(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS, withPackageUri = false)
    }

    Function("openAppSettings") {
      openAppDetails()
    }
  }

  private fun openSettings(action: String, withPackageUri: Boolean) {
    val ctx = context
    val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (withPackageUri) intent.data = Uri.parse("package:${ctx.packageName}")
    try {
      ctx.startActivity(intent)
    } catch (e: Exception) {
      openAppDetails()
    }
  }

  private fun openAppDetails() {
    val ctx = context
    try {
      ctx.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    } catch (e: Exception) {
      // nothing else to open
    }
  }
}
