package com.eatiefy.offeralert

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.ArrayDeque
import java.util.concurrent.TimeUnit

/**
 * Shows one delivery offer at a time while the app is not on screen:
 *  - unlocked + "Display over other apps" allowed -> card drawn on top of whatever is open;
 *  - locked / screen off / no overlay permission -> high-priority notification with the card content,
 *    Accept/Reject buttons and a full-screen intent (OfferLockActivity, like an incoming call).
 * Rings until Accept, Reject (button or swipe), timeout, or the order is taken by someone else.
 * Reject and timeout call PATCH /food/delivery/orders/:id/pass (same as the in-app Pass / auto-pass).
 * Accept opens the app; the JS side accepts the order and shows the trip screen (consumePendingActions).
 */
class OfferAlertService : Service() {

  private val handler = Handler(Looper.getMainLooper())
  private val queue = ArrayDeque<OfferData>()
  private var current: OfferData? = null
  private var deadlineElapsed = 0L
  private var mode = MODE_NONE
  private lateinit var overlay: OfferOverlay
  private lateinit var ringer: OfferRinger
  private var screenReceiver: BroadcastReceiver? = null
  private var wakeLock: PowerManager.WakeLock? = null

  private val tick = object : Runnable {
    override fun run() {
      val offer = current ?: return
      val left = deadlineElapsed - SystemClock.elapsedRealtime()
      val seconds = (left + 999) / 1000
      overlay.setSeconds(seconds)
      lockScreenListener?.onTick(seconds)
      if (left <= 0) {
        resolve(offer, RESULT_EXPIRED)
        return
      }
      handler.postDelayed(this, 250)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    overlay = OfferOverlay(this)
    ringer = OfferRinger(this)
    ensureChannels(this)
    screenReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        // Screen went off while the overlay was up: the overlay can't be seen on the lock screen,
        // so switch to the full-screen notification.
        if (intent.action == Intent.ACTION_SCREEN_OFF && mode == MODE_OVERLAY) {
          current?.let { present(it, forceLocked = true) }
        }
      }
    }
    ContextCompat.registerReceiver(
      this,
      screenReceiver,
      IntentFilter(Intent.ACTION_SCREEN_OFF),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_SHOW -> {
        val offer = OfferData.fromJson(intent.getStringExtra(EXTRA_OFFER))
        if (offer == null) {
          stopIfIdle()
        } else {
          enqueue(offer)
        }
      }
      ACTION_REJECT -> {
        val key = intent.getStringExtra(EXTRA_KEY)
        current?.takeIf { key == null || it.key == key }?.let { resolve(it, RESULT_REJECTED) }
      }
      ACTION_DISMISS_ORDER -> dismissOrder(intent.getStringExtra(EXTRA_ORDER_ID))
      ACTION_DISMISS_ALL -> dismissAll()
      else -> stopIfIdle()
    }
    return START_NOT_STICKY
  }

  // ---------------------------------------------------------------- queue

  private fun enqueue(offer: OfferData) {
    val dup = current?.key == offer.key || current?.orderMongoId == offer.orderMongoId ||
      queue.any { it.orderMongoId == offer.orderMongoId }
    if (dup || OfferStore.wasHandled(this, offer.key) || offer.remainingMs() <= 0) {
      // Still must be in the foreground state after startForegroundService.
      if (current == null) {
        startForegroundCompat(buildNotification(offer, alert = false))
        stopIfIdle()
      }
      return
    }
    if (current == null) {
      present(offer)
    } else {
      queue.add(offer)
      overlay.setQueued(queue.size)
      lockScreenListener?.onOffer(current!!, queue.size)
    }
  }

  private fun present(offer: OfferData, forceLocked: Boolean = false) {
    val isNew = current?.key != offer.key
    current = offer
    if (isNew) {
      deadlineElapsed = SystemClock.elapsedRealtime() + offer.remainingMs()
    }
    val locked = forceLocked || isLockedOrOff()
    val useOverlay = !locked && overlay.canDraw() &&
      overlay.show(offer, queue.size, { accept(offer) }, { resolve(offer, RESULT_REJECTED) })
    if (useOverlay) {
      mode = MODE_OVERLAY
      startForegroundCompat(buildNotification(offer, alert = false))
    } else {
      overlay.hide()
      mode = MODE_NOTIFICATION
      startForegroundCompat(buildNotification(offer, alert = true))
      lockScreenListener?.onOffer(offer, queue.size)
      if (locked) {
        wakeScreen()
        // Some OEMs (Realme/ColorOS) hold back full-screen intents; with "Display over other apps"
        // granted the app may open its lock-screen card directly.
        if (overlay.canDraw() && lockScreenListener == null) openLockCard(this)
      }
    }
    if (isNew) {
      ringer.stop()
      ringer.start()
    }
    handler.removeCallbacks(tick)
    handler.post(tick)
  }

  private fun next() {
    while (queue.isNotEmpty()) {
      val o = queue.poll() ?: break
      if (o.remainingMs() > 0 && !OfferStore.wasHandled(this, o.key)) {
        present(o)
        return
      }
    }
    stopIfIdle()
  }

  private fun stopIfIdle() {
    if (current != null) return
    handler.removeCallbacks(tick)
    ringer.stop()
    overlay.hide()
    lockScreenListener?.onClosed()
    releaseWakeLock()
    stopForegroundCompat()
    stopSelf()
  }

  // ---------------------------------------------------------------- results

  fun accept(offer: OfferData) {
    if (current?.key != offer.key) return
    OfferStore.addAction(this, "accept", offer)
    finishCurrent(offer)
    openApp(this)
    next()
  }

  private fun resolve(offer: OfferData, result: String) {
    if (current?.key != offer.key) return
    OfferStore.addAction(this, result, offer)
    finishCurrent(offer)
    passOffer(applicationContext, offer)
    next()
  }

  private fun finishCurrent(offer: OfferData) {
    OfferStore.markHandled(this, offer.key)
    handler.removeCallbacks(tick)
    ringer.stop()
    overlay.hide()
    lockScreenListener?.onClosed()
    current = null
    mode = MODE_NONE
  }

  /** Taken by another rider / cancelled: close without calling the API. */
  private fun dismissOrder(orderId: String?) {
    if (orderId.isNullOrEmpty()) return
    queue.removeAll { it.orderMongoId == orderId }
    val cur = current
    if (cur != null && cur.orderMongoId == orderId) {
      finishCurrent(cur)
      next()
    } else {
      overlay.setQueued(queue.size)
      stopIfIdle()
    }
  }

  /** The app came to the foreground: its own in-app card takes over. */
  private fun dismissAll() {
    queue.clear()
    current?.let { finishCurrent(it) }
    stopIfIdle()
  }

  // ---------------------------------------------------------------- notification

  private fun buildNotification(offer: OfferData, alert: Boolean): Notification {
    val remaining = (deadlineElapsed - SystemClock.elapsedRealtime()).coerceAtLeast(1000L)
    val content = RemoteViews(packageName, R.layout.hm_offer_notification).apply {
      setTextViewText(R.id.hm_n_earning, offer.earningText)
      setTextViewText(
        R.id.hm_n_meta,
        listOfNotNull(offer.distanceText, offer.paymentText).joinToString(" · "),
      )
      setTextViewText(R.id.hm_n_pickup, "Pickup: " + offer.pickupText.ifEmpty { "Restaurant" })
      setTextViewText(R.id.hm_n_drop, "Drop: " + offer.dropAddress.ifEmpty { "Customer location" })
      setChronometer(R.id.hm_n_timer, SystemClock.elapsedRealtime() + remaining, "%s", true)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) setChronometerCountDown(R.id.hm_n_timer, true)
    }

    val lockIntent = PendingIntent.getActivity(
      this,
      REQ_LOCK,
      Intent(this, OfferLockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val acceptIntent = PendingIntent.getActivity(
      this,
      REQ_ACCEPT,
      Intent(this, OfferActionActivity::class.java)
        .setAction(ACTION_ACCEPT)
        .putExtra(EXTRA_KEY, offer.key)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val rejectIntent = PendingIntent.getService(
      this,
      REQ_REJECT,
      Intent(this, OfferAlertService::class.java).setAction(ACTION_REJECT).putExtra(EXTRA_KEY, offer.key),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val builder = NotificationCompat.Builder(this, if (alert) CHANNEL_ALERT else CHANNEL_SILENT)
      .setSmallIcon(smallIcon())
      .setContentTitle("New food delivery · ${offer.earningText}")
      .setContentText(listOfNotNull(offer.distanceText, offer.paymentText).joinToString(" · "))
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(content)
      .setCustomBigContentView(content)
      .setCustomHeadsUpContentView(content)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(if (alert) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_LOW)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setOnlyAlertOnce(true) // both channels have no sound: the service loops the ringtone itself
      .setTimeoutAfter(remaining + 2000)
      .setContentIntent(lockIntent)
      .addAction(0, "Reject", rejectIntent)
      .addAction(0, "Accept", acceptIntent)
      .setColor(0xFF0A8F61.toInt())
      .setColorized(false)
    if (alert) builder.setFullScreenIntent(lockIntent, true)
    return builder.build()
  }

  private fun smallIcon(): Int {
    val id = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (id != 0) id else applicationInfo.icon
  }

  private fun startForegroundCompat(notification: Notification) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      // Not allowed from the background on this device: still show the card as a plain notification.
      Log.w(TAG, "startForeground failed: ${e.message}")
      try {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, notification)
      } catch (e2: Exception) {
        Log.w(TAG, "notify failed: ${e2.message}")
      }
    }
  }

  private fun stopForegroundCompat() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    } catch (e: Exception) {
      // ignore
    }
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
  }

  // shortService limit (Android 14+, ~3 min): close whatever is still open.
  override fun onTimeout(startId: Int) {
    queue.clear()
    current?.let { resolve(it, RESULT_EXPIRED) }
    stopIfIdle()
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    onTimeout(startId)
  }

  // ---------------------------------------------------------------- screen

  private fun isLockedOrOff(): Boolean {
    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    return km.isKeyguardLocked || !pm.isInteractive
  }

  @Suppress("DEPRECATION")
  private fun wakeScreen() {
    try {
      releaseWakeLock()
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(
        PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
        "eatiefy:offer",
      ).apply { acquire(10_000L) }
    } catch (e: Exception) {
      // the full-screen intent turns the screen on as well
    }
  }

  private fun releaseWakeLock() {
    try {
      wakeLock?.takeIf { it.isHeld }?.release()
    } catch (e: Exception) {
      // ignore
    }
    wakeLock = null
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    ringer.stop()
    overlay.hide()
    releaseWakeLock()
    screenReceiver?.let { runCatching { unregisterReceiver(it) } }
    screenReceiver = null
    if (instance === this) instance = null
    super.onDestroy()
  }

  /** OfferLockActivity listens while it is visible. */
  interface LockScreenListener {
    fun onOffer(offer: OfferData, queued: Int)
    fun onTick(seconds: Long)
    fun onClosed()
  }

  companion object {
    private const val TAG = "OfferAlertService"
    const val ACTION_SHOW = "com.eatiefy.offeralert.SHOW"
    const val ACTION_REJECT = "com.eatiefy.offeralert.REJECT"
    const val ACTION_ACCEPT = "com.eatiefy.offeralert.ACCEPT"
    const val ACTION_DISMISS_ORDER = "com.eatiefy.offeralert.DISMISS_ORDER"
    const val ACTION_DISMISS_ALL = "com.eatiefy.offeralert.DISMISS_ALL"
    const val EXTRA_OFFER = "offer"
    const val EXTRA_KEY = "key"
    const val EXTRA_ORDER_ID = "orderId"
    const val RESULT_REJECTED = "rejected"
    const val RESULT_EXPIRED = "expired"

    const val CHANNEL_ALERT = "hm_offer_card"
    const val CHANNEL_SILENT = "hm_offer_card_silent"
    private const val NOTIFICATION_ID = 7301
    private const val REQ_LOCK = 7311
    private const val REQ_ACCEPT = 7312
    private const val REQ_REJECT = 7313
    private const val MODE_NONE = 0
    private const val MODE_OVERLAY = 1
    private const val MODE_NOTIFICATION = 2

    @Volatile
    var instance: OfferAlertService? = null
      private set

    @Volatile
    var lockScreenListener: LockScreenListener? = null

    /** Offer currently on screen (OfferLockActivity reads it when it opens). */
    fun currentOffer(): Pair<OfferData, Int>? = instance?.let { s -> s.current?.let { it to s.queue.size } }

    fun secondsLeft(): Long = instance?.let { ((it.deadlineElapsed - SystemClock.elapsedRealtime()) + 999) / 1000 } ?: 0

    private val http by lazy {
      OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS).build()
    }

    fun ensureChannels(ctx: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel(CHANNEL_ALERT) == null) {
        nm.createNotificationChannel(
          NotificationChannel(CHANNEL_ALERT, "New order card", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Shows a new delivery offer with Accept / Reject"
            setSound(null, null) // the card plays the offer ringtone itself, in a loop
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
          },
        )
      }
      if (nm.getNotificationChannel(CHANNEL_SILENT) == null) {
        nm.createNotificationChannel(
          NotificationChannel(CHANNEL_SILENT, "New order card (on screen)", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while the order card is on top of the screen"
            setSound(null, null)
            enableVibration(false)
          },
        )
      }
    }

    /** Start (or add to) the card. Returns false if Android refused to start the service. */
    fun show(ctx: Context, offer: OfferData): Boolean {
      val intent = Intent(ctx, OfferAlertService::class.java)
        .setAction(ACTION_SHOW)
        .putExtra(EXTRA_OFFER, offer.toJson().toString())
      return try {
        ContextCompat.startForegroundService(ctx, intent)
        true
      } catch (e: Exception) {
        Log.w(TAG, "could not start offer service: ${e.message}")
        false
      }
    }

    fun dismissOrder(ctx: Context, orderId: String) {
      val s = instance ?: return
      Handler(Looper.getMainLooper()).post { s.dismissOrder(orderId) }
    }

    fun dismissAll(ctx: Context) {
      val s = instance ?: return
      Handler(Looper.getMainLooper()).post { s.dismissAll() }
    }

    fun acceptCurrent(key: String?) {
      val s = instance ?: return
      val cur = s.current ?: return
      if (key == null || cur.key == key) s.accept(cur)
    }

    fun rejectCurrent(key: String?) {
      val s = instance ?: return
      val cur = s.current ?: return
      if (key == null || cur.key == key) s.resolve(cur, RESULT_REJECTED)
    }

    fun openLockCard(ctx: Context) {
      try {
        ctx.startActivity(
          Intent(ctx, OfferLockActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
        )
      } catch (e: Exception) {
        Log.w(TAG, "could not open lock card: ${e.message}")
      }
    }

    /** Bring the app to the front (or start it). */
    fun openApp(ctx: Context) {
      val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
      try {
        ctx.startActivity(launch)
      } catch (e: Exception) {
        Log.w(TAG, "could not open app: ${e.message}")
      }
    }

    /** PATCH /food/delivery/orders/:id/pass with the rider's token (best effort, off the main thread). */
    fun passOffer(ctx: Context, offer: OfferData) {
      val base = OfferStore.apiBaseUrl(ctx) ?: return
      val token = OfferStore.accessToken(ctx) ?: return
      Thread {
        try {
          val req = Request.Builder()
            .url("$base/food/delivery/orders/${java.net.URLEncoder.encode(offer.orderMongoId, "UTF-8")}/pass")
            .header("Authorization", "Bearer $token")
            .patch("{}".toRequestBody("application/json".toMediaType()))
            .build()
          http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) Log.i(TAG, "pass ${offer.orderMongoId} -> ${res.code}")
          }
        } catch (e: Exception) {
          Log.w(TAG, "pass failed: ${e.message}")
        }
      }.start()
    }
  }
}
