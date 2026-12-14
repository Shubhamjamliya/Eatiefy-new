package com.eatiefy.offeralert

import android.content.Context
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.FrameLayout
import kotlin.math.abs

/** Card container: a sideways swipe past a third of its width calls [onSwipedAway] (= Reject). */
class SwipeDismissLayout @JvmOverloads constructor(
  context: Context,
  attrs: AttributeSet? = null,
) : FrameLayout(context, attrs) {

  var onSwipedAway: (() -> Unit)? = null

  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private var downX = 0f
  private var downY = 0f
  private var dragging = false

  override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
    when (ev.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = ev.rawX
        downY = ev.rawY
        dragging = false
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = ev.rawX - downX
        val dy = ev.rawY - downY
        if (abs(dx) > touchSlop * 2 && abs(dx) > abs(dy) * 1.5f) {
          dragging = true
          return true
        }
      }
    }
    return false
  }

  override fun onTouchEvent(ev: MotionEvent): Boolean {
    when (ev.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = ev.rawX
        downY = ev.rawY
        return true
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = ev.rawX - downX
        if (dragging || abs(dx) > touchSlop) {
          dragging = true
          translationX = dx
          alpha = (1f - abs(dx) / (width.coerceAtLeast(1) * 0.9f)).coerceIn(0.2f, 1f)
        }
        return true
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        val dx = ev.rawX - downX
        if (dragging && abs(dx) > width / 3f && ev.actionMasked == MotionEvent.ACTION_UP) {
          animate().translationX(if (dx > 0) width.toFloat() else -width.toFloat()).alpha(0f)
            .setDuration(150).withEndAction { onSwipedAway?.invoke() }.start()
        } else {
          animate().translationX(0f).alpha(1f).setDuration(150).start()
        }
        dragging = false
        return true
      }
    }
    return super.onTouchEvent(ev)
  }
}
