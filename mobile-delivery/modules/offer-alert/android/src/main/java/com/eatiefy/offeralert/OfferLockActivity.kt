package com.eatiefy.offeralert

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
 * The offer card over the lock screen (full-screen intent / notification tap). Same card as the overlay;
 * Accept unlocks the phone (if needed) and opens the app.
 */
class OfferLockActivity : Activity(), OfferAlertService.LockScreenListener {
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
      setBackgroundResource(R.drawable.hm_offer_scrim)
      fitsSystemWindows = true
    }
    val c = LayoutInflater.from(this).inflate(R.layout.hm_offer_card, root, false)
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
    val cur = OfferAlertService.currentOffer()
    if (cur == null) {
      finish()
      return
    }
    OfferAlertService.lockScreenListener = this
    onOffer(cur.first, cur.second)
    onTick(OfferAlertService.secondsLeft())
  }

  override fun onStop() {
    if (OfferAlertService.lockScreenListener === this) OfferAlertService.lockScreenListener = null
    super.onStop()
  }

  override fun onOffer(offer: OfferData, queued: Int) {
    val c = card ?: return
    runOnUiThread {
      if (boundKey == offer.key) {
        OfferCard.setQueued(c, queued)
        return@runOnUiThread
      }
      boundKey = offer.key
      OfferCard.bind(
        c,
        offer,
        queued,
        onAccept = { acceptAndOpen(offer) },
        onReject = { OfferAlertService.rejectCurrent(offer.key) },
      )
    }
  }

  override fun onTick(seconds: Long) {
    val c = card ?: return
    runOnUiThread { OfferCard.setSeconds(c, seconds) }
  }

  override fun onClosed() {
    runOnUiThread {
      // The next queued offer (if any) is bound again by onOffer; otherwise close.
      if (OfferAlertService.currentOffer() == null) finish() else boundKey = null
    }
  }

  private fun acceptAndOpen(offer: OfferData) {
    // Stop listening first: the service closing the offer must not finish() us mid-unlock.
    if (OfferAlertService.lockScreenListener === this) OfferAlertService.lockScreenListener = null
    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km.isKeyguardLocked) {
      // Record the accept first so the offer can't expire while the rider enters the PIN.
      OfferAlertService.acceptCurrent(offer.key)
      km.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
          override fun onDismissSucceeded() {
            OfferAlertService.openApp(this@OfferLockActivity)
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
      OfferAlertService.acceptCurrent(offer.key)
      finish()
    }
  }

  @Deprecated("Back = leave the card on the notification; the offer keeps counting down.")
  override fun onBackPressed() {
    finish()
  }
}
