package com.eatiefy.orderalert

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * Loops the app's new-order ringtone (res/raw/restaurant_order_ring, copied there by the expo-notifications plugin)
 * on the ringtone stream and repeats the order vibration until [stop].
 */
class OrderRinger(private val context: Context) {
  private var player: MediaPlayer? = null
  private var vibrator: Vibrator? = null

  fun start() {
    if (player != null) return
    try {
      val res = context.resources.getIdentifier("restaurant_order_ring", "raw", context.packageName)
      val uri = if (res != 0) {
        Uri.parse("android.resource://${context.packageName}/$res")
      } else {
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      }
      player = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        setDataSource(context, uri)
        isLooping = true
        prepare()
        start()
      }
    } catch (e: Exception) {
      Log.w(TAG, "ringtone failed: ${e.message}")
      player?.release()
      player = null
    }
    startVibration()
  }

  private fun startVibration() {
    try {
      val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      } ?: return
      if (!v.hasVibrator()) return
      vibrator = v
      val pattern = longArrayOf(0, 200, 100, 200, 100, 300, 1200)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        v.vibrate(VibrationEffect.createWaveform(pattern, 0))
      } else {
        @Suppress("DEPRECATION")
        v.vibrate(pattern, 0)
      }
    } catch (e: Exception) {
      Log.w(TAG, "vibration failed: ${e.message}")
    }
  }

  fun stop() {
    try {
      player?.let {
        if (it.isPlaying) it.stop()
        it.release()
      }
    } catch (e: Exception) {
      // already released
    }
    player = null
    try {
      vibrator?.cancel()
    } catch (e: Exception) {
      // ignore
    }
    vibrator = null
  }

  companion object {
    private const val TAG = "OrderRinger"
  }
}
