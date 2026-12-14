package com.eatiefy.orderalert

import android.app.Activity
import android.os.Bundle

/** Invisible: the notification's View / Accept buttons land here, record the action and open the app. */
class OrderActionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val key = intent?.getStringExtra(OrderAlertService.EXTRA_KEY)
    val isCurrent = OrderAlertService.currentOrder()?.first?.key == key
    when {
      isCurrent && intent?.action == OrderAlertService.ACTION_ACCEPT -> OrderAlertService.acceptCurrent(key)
      isCurrent && intent?.action == OrderAlertService.ACTION_VIEW -> OrderAlertService.viewCurrent(key)
      else -> OrderAlertService.openApp(this)
    }
    finish()
  }
}
