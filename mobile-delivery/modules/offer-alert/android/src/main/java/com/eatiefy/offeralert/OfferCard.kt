package com.eatiefy.offeralert

import android.view.View
import android.widget.TextView

/** Fills hm_offer_card.xml with an offer and wires its buttons. */
object OfferCard {
  fun bind(
    root: View,
    offer: OfferData,
    queued: Int,
    onAccept: () -> Unit,
    onReject: () -> Unit,
  ) {
    root.findViewById<TextView>(R.id.hm_offer_earning).text = offer.earningText

    val distance = root.findViewById<TextView>(R.id.hm_offer_distance)
    val distanceText = offer.distanceText
    distance.text = distanceText.orEmpty()
    distance.visibility = if (distanceText == null) View.GONE else View.VISIBLE

    val payment = root.findViewById<TextView>(R.id.hm_offer_payment)
    payment.text = offer.paymentText
    if (offer.isCod) {
      payment.setBackgroundResource(R.drawable.hm_offer_badge_cash_bg)
      payment.setTextColor(0xFFB45309.toInt())
    } else {
      payment.setBackgroundResource(R.drawable.hm_offer_badge_paid_bg)
      payment.setTextColor(0xFF047857.toInt())
    }

    root.findViewById<TextView>(R.id.hm_offer_pickup).text = offer.pickupText.ifEmpty { "Restaurant" }
    root.findViewById<TextView>(R.id.hm_offer_drop).text = offer.dropAddress.ifEmpty { "Customer location" }
    setQueued(root, queued)

    val accept = root.findViewById<View>(R.id.hm_offer_accept)
    val reject = root.findViewById<View>(R.id.hm_offer_reject)
    accept.isEnabled = true
    reject.isEnabled = true
    // One tap only: a double tap must not accept twice or accept + reject.
    accept.setOnClickListener {
      accept.isEnabled = false
      reject.isEnabled = false
      onAccept()
    }
    reject.setOnClickListener {
      accept.isEnabled = false
      reject.isEnabled = false
      onReject()
    }
    (root as? SwipeDismissLayout)?.apply {
      translationX = 0f
      alpha = 1f
      onSwipedAway = { if (reject.isEnabled) { reject.isEnabled = false; accept.isEnabled = false; onReject() } }
    }
  }

  fun setSeconds(root: View, seconds: Long) {
    root.findViewById<TextView>(R.id.hm_offer_timer)?.text = "${seconds.coerceAtLeast(0)}s"
  }

  fun setQueued(root: View, queued: Int) {
    val more = root.findViewById<TextView>(R.id.hm_offer_more) ?: return
    if (queued > 0) {
      more.text = "+$queued more waiting"
      more.visibility = View.VISIBLE
    } else {
      more.visibility = View.GONE
    }
  }
}
