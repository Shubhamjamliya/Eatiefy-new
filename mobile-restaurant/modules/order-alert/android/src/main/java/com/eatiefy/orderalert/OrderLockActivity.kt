package com.eatiefy.orderalert

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout

/**
 * The order card over the lock screen (full-screen intent / notification tap). Same card as the overlay;
 * Accept / View unlock the phone (if needed) and open the app.
 */
class OrderLockActivity : Activity(), OrderAlertService.LockScreenListener {
  private var card: View? = null
  private var boundKey: String? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
      )
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    val density = resources.displayMetrics.density
    val root = FrameLayout(this).apply {
      setBackgroundResource(R.drawable.hm_order_scrim)
      fitsSystemWindows = true
    }
    val c = LayoutInflater.from(this).inflate(R.layout.hm_order_card, root, false)
    root.addView(
      c,
      FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        gravity = Gravity.TOP
        topMargin = (32 * density).toInt()
        leftMargin = (4 * density).toInt()
        rightMargin = (4 * density).toInt()
      },
    )
    card = c
    setContentView(root)
  }

  override fun onStart() {
    super.onStart()
    val cur = OrderAlertService.currentOrder()
    if (cur == null) {
      finish()
      return
    }
    OrderAlertService.lockScreenListener = this
    onOrder(cur.first, cur.second, cur.third)
    onTick(OrderAlertService.secondsLeft())
  }

  override fun onStop() {
    if (OrderAlertService.lockScreenListener === this) OrderAlertService.lockScreenListener = null
    super.onStop()
  }

  override fun onOrder(order: OrderData, queued: Int, muted: Boolean) {
    val c = card ?: return
    runOnUiThread {
      if (boundKey == order.key) {
        OrderCard.setQueued(c, queued)
        OrderCard.setMuted(c, muted)
        return@runOnUiThread
      }
      boundKey = order.key
      OrderCard.bind(
        c,
        order,
        queued,
        muted,
        object : OrderCard.Actions {
          override fun onAccept() = unlockAndOpen(order) { OrderAlertService.acceptCurrent(order.key) }
          override fun onView() = unlockAndOpen(order) { OrderAlertService.viewCurrent(order.key) }
          override fun onToggleMute() = OrderAlertService.toggleMuteCurrent()
          override fun onSwipedAway() = finish() // the card stays on the notification
        },
      )
    }
  }

  override fun onTick(seconds: Long) {
    val c = card ?: return
    runOnUiThread { OrderCard.setSeconds(c, seconds) }
  }

  override fun onClosed() {
    runOnUiThread {
      // The next queued order (if any) is bound again by onOrder; otherwise close.
      if (OrderAlertService.currentOrder() == null) finish() else boundKey = null
    }
  }

  /** Records the action first (so the order can't expire during the PIN), then unlocks and opens the app. */
  private fun unlockAndOpen(order: OrderData, record: () -> Unit) {
    // Stop listening first: the service closing the order must not finish() us mid-unlock.
    if (OrderAlertService.lockScreenListener === this) OrderAlertService.lockScreenListener = null
    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    record()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km.isKeyguardLocked) {
      km.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
          override fun onDismissSucceeded() {
            OrderAlertService.openApp(this@OrderLockActivity)
            finish()
          }

          override fun onDismissCancelled() {
            finish()
          }

          override fun onDismissError() {
            finish()
          }
        },
      )
    } else {
      finish()
    }
  }

  @Deprecated("Back = leave the card on the notification; the order keeps counting down.")
  override fun onBackPressed() {
    finish()
  }
}
