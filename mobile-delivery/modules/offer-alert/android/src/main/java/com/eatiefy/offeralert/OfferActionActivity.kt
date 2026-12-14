package com.eatiefy.offeralert

import android.app.Activity
import android.os.Bundle

/** Invisible: the notification's Accept button lands here, records the accept and opens the app. */
class OfferActionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (intent?.action == OfferAlertService.ACTION_ACCEPT) {
      val key = intent.getStringExtra(OfferAlertService.EXTRA_KEY)
      if (OfferAlertService.currentOffer()?.first?.key == key) {
        OfferAlertService.acceptCurrent(key)
      } else {
        OfferAlertService.openApp(this)
      }
    }
    finish()
  }
}
