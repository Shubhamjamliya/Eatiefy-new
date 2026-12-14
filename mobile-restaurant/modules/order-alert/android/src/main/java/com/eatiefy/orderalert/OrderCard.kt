package com.eatiefy.orderalert

import android.view.View
import android.widget.TextView

/** Fills hm_order_card.xml with an order and wires its buttons. */
object OrderCard {
  interface Actions {
    fun onAccept()
    fun onView()
    fun onToggleMute()
    /** Card swiped sideways: hide it (no API call; the order still waits in the app). */
    fun onSwipedAway()
  }

  fun bind(root: View, order: OrderData, queued: Int, muted: Boolean, actions: Actions) {
    root.findViewById<TextView>(R.id.hm_order_total).text = order.totalText
    root.findViewById<TextView>(R.id.hm_order_meta).text = order.metaText
    val items = root.findViewById<TextView>(R.id.hm_order_items)
    items.text = order.itemsSummary
    items.visibility = if (order.itemsSummary.isEmpty()) View.GONE else View.VISIBLE
    setQueued(root, queued)
    setMuted(root, muted)

    val accept = root.findViewById<View>(R.id.hm_order_accept)
    val view = root.findViewById<View>(R.id.hm_order_view)
    val mute = root.findViewById<View>(R.id.hm_order_mute)
    accept.isEnabled = true
    view.isEnabled = true
    mute.isEnabled = true
    // Accept / View close the card: one tap only, never both.
    accept.setOnClickListener {
      accept.isEnabled = false
      view.isEnabled = false
      actions.onAccept()
    }
    view.setOnClickListener {
      accept.isEnabled = false
      view.isEnabled = false
      actions.onView()
    }
    mute.setOnClickListener { actions.onToggleMute() }
    (root as? SwipeDismissLayout)?.apply {
      translationX = 0f
      alpha = 1f
      onSwipedAway = {
        if (accept.isEnabled) {
          accept.isEnabled = false
          view.isEnabled = false
          actions.onSwipedAway()
        }
      }
    }
  }

  fun setSeconds(root: View, seconds: Long) {
    root.findViewById<TextView>(R.id.hm_order_timer)?.text = "${seconds.coerceAtLeast(0)}s"
  }

  fun setMuted(root: View, muted: Boolean) {
    root.findViewById<TextView>(R.id.hm_order_mute)?.text = if (muted) "Unmute" else "Mute"
  }

  fun setQueued(root: View, queued: Int) {
    val more = root.findViewById<TextView>(R.id.hm_order_more) ?: return
    if (queued > 0) {
      more.text = "+$queued more waiting"
      more.visibility = View.VISIBLE
    } else {
      more.visibility = View.GONE
    }
  }
}
