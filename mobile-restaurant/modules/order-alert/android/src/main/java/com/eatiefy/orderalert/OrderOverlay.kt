package com.eatiefy.orderalert

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.WindowManager

/** The new-order card drawn over other apps (needs "Display over other apps"). */
class OrderOverlay(private val context: Context) {
  private val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private var view: View? = null

  val isShowing: Boolean get() = view != null

  fun canDraw(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

  /** Returns false when the window could not be added (permission revoked, OEM block, ...). */
  fun show(order: OrderData, queued: Int, muted: Boolean, actions: OrderCard.Actions): Boolean {
    if (!canDraw()) return false
    val v = view ?: LayoutInflater.from(context).inflate(R.layout.hm_order_card, null)
    OrderCard.bind(v, order, queued, muted, actions)
    if (view != null) return true
    val metrics = context.resources.displayMetrics
    val density = metrics.density
    val params = WindowManager.LayoutParams(
      (metrics.widthPixels * 0.96f).toInt(),
      WindowManager.LayoutParams.WRAP_CONTENT,
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      } else {
        @Suppress("DEPRECATION")
        WindowManager.LayoutParams.TYPE_PHONE
      },
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
        WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
      y = statusBarHeight() + (4 * density).toInt()
      windowAnimations = android.R.style.Animation_Toast
    }
    return try {
      wm.addView(v, params)
      view = v
      true
    } catch (e: Exception) {
      Log.w(TAG, "overlay add failed: ${e.message}")
      false
    }
  }

  fun setSeconds(seconds: Long) {
    view?.let { OrderCard.setSeconds(it, seconds) }
  }

  fun setQueued(queued: Int) {
    view?.let { OrderCard.setQueued(it, queued) }
  }

  fun setMuted(muted: Boolean) {
    view?.let { OrderCard.setMuted(it, muted) }
  }

  fun hide() {
    val v = view ?: return
    view = null
    try {
      wm.removeView(v)
    } catch (e: Exception) {
      // already gone
    }
  }

  private fun statusBarHeight(): Int {
    val id = context.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) context.resources.getDimensionPixelSize(id) else 0
  }

  companion object {
    private const val TAG = "OrderOverlay"
  }
}
