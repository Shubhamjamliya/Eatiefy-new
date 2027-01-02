package com.eatiefy.orderalert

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
import org.json.JSONObject
import java.util.ArrayDeque
import java.util.concurrent.TimeUnit

/**
 * Shows one new order at a time to the restaurant while the app is not on screen:
 *  - unlocked + "Display over other apps" allowed -> card drawn on top of whatever is open;
 *  - locked / screen off / no overlay permission -> high-priority notification with the card content,
 *    Mute / View / Accept buttons and a full-screen intent (OrderLockActivity, like an incoming call).
 * Rings until Accept, View, swipe, timeout, or the order stops waiting (cancelled / handled elsewhere).
 *  - Accept / View open the app; JS accepts the order (Accept) or shows its new-order popup (View).
 *  - Timeout = the app's 10 min auto-reject: PATCH status cancelled_by_restaurant, only if the order
 *    is still waiting (re-read first, so an order accepted elsewhere is never cancelled).
 *  - Swipe = hide the card only; the order keeps waiting in the app.
 */
class OrderAlertService : Service() {

  private val handler = Handler(Looper.getMainLooper())
  private val queue = ArrayDeque<OrderData>()
  private var current: OrderData? = null
  private var deadlineElapsed = 0L
  private var mode = MODE_NONE
  private var muted = false
  private lateinit var overlay: OrderOverlay
  private lateinit var ringer: OrderRinger
  private var screenReceiver: BroadcastReceiver? = null
  private var wakeLock: PowerManager.WakeLock? = null

  private val tick = object : Runnable {
    override fun run() {
      val order = current ?: return
      val left = deadlineElapsed - SystemClock.elapsedRealtime()
      val seconds = (left + 999) / 1000
      overlay.setSeconds(seconds)
      lockScreenListener?.onTick(seconds)
      if (left <= 0) {
        expire(order)
        return
      }
      handler.postDelayed(this, 250)
    }
  }

  // Accepted / cancelled from another device or the admin panel: stop ringing for it.
  private val statusCheck = object : Runnable {
    override fun run() {
      val order = current ?: return
      checkStillWaiting(applicationContext, order) { waiting ->
        if (waiting == false) handler.post { dismissOrder(order.orderMongoId) }
      }
      handler.postDelayed(this, STATUS_CHECK_MS)
    }
  }

  private val cardActions = object : OrderCard.Actions {
    override fun onAccept() { current?.let { accept(it) } }
    override fun onView() { current?.let { view(it) } }
    override fun onToggleMute() = toggleMute()
    override fun onSwipedAway() { current?.let { close(it, RESULT_DISMISSED) } }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    overlay = OrderOverlay(this)
    ringer = OrderRinger(this)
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
        val order = OrderData.fromJson(intent.getStringExtra(EXTRA_ORDER))
        if (order == null) stopIfIdle() else enqueue(order)
      }
      ACTION_MUTE -> {
        val key = intent.getStringExtra(EXTRA_KEY)
        if (current != null && (key == null || current?.key == key)) toggleMute()
      }
      ACTION_DISMISS_ORDER -> dismissOrder(intent.getStringExtra(EXTRA_ORDER_ID))
      ACTION_DISMISS_ALL -> dismissAll()
      else -> stopIfIdle()
    }
    return START_NOT_STICKY
  }

  // ---------------------------------------------------------------- queue

  private fun enqueue(order: OrderData) {
    val dup = current?.key == order.key || queue.any { it.key == order.key }
    if (dup || OrderStore.wasHandled(this, order.key) || order.remainingMs() <= 0) {
      // Still must be in the foreground state after startForegroundService.
      if (current == null) {
        startForegroundCompat(buildNotification(order, alert = false))
        stopIfIdle()
      }
      return
    }
    if (current == null) {
      present(order)
    } else {
      queue.add(order)
      overlay.setQueued(queue.size)
      lockScreenListener?.onOrder(current!!, queue.size, muted)
    }
  }

  private fun present(order: OrderData, forceLocked: Boolean = false) {
    val isNew = current?.key != order.key
    current = order
    if (isNew) {
      deadlineElapsed = SystemClock.elapsedRealtime() + order.remainingMs()
      muted = false
    }
    val locked = forceLocked || isLockedOrOff()
    val useOverlay = !locked && overlay.canDraw() && overlay.show(order, queue.size, muted, cardActions)
    if (useOverlay) {
      mode = MODE_OVERLAY
      startForegroundCompat(buildNotification(order, alert = false))
    } else {
      overlay.hide()
      mode = MODE_NOTIFICATION
      startForegroundCompat(buildNotification(order, alert = true))
      lockScreenListener?.onOrder(order, queue.size, muted)
      if (locked) {
        wakeScreen()
        // Some OEMs (Realme/ColorOS) hold back full-screen intents; with "Display over other apps"
        // granted the app may open its lock-screen card directly.
        if (overlay.canDraw() && lockScreenListener == null) openLockCard(this)
      }
    }
    if (isNew) {
      ringer.stop()
      if (!muted) ringer.start()
      handler.removeCallbacks(statusCheck)
      handler.postDelayed(statusCheck, STATUS_CHECK_MS)
    }
    handler.removeCallbacks(tick)
    handler.post(tick)
  }

  private fun next() {
    while (queue.isNotEmpty()) {
      val o = queue.poll() ?: break
      if (o.remainingMs() > 0 && !OrderStore.wasHandled(this, o.key)) {
        present(o)
        return
      }
    }
    stopIfIdle()
  }

  private fun stopIfIdle() {
    if (current != null) return
    handler.removeCallbacks(tick)
    handler.removeCallbacks(statusCheck)
    ringer.stop()
    overlay.hide()
    lockScreenListener?.onClosed()
    releaseWakeLock()
    stopForegroundCompat()
    stopSelf()
  }

  // ---------------------------------------------------------------- actions

  fun accept(order: OrderData) {
    if (current?.key != order.key) return
    OrderStore.addAction(this, "accept", order)
    finishCurrent(order)
    openApp(this)
    next()
  }

  fun view(order: OrderData) {
    if (current?.key != order.key) return
    OrderStore.addAction(this, "view", order)
    finishCurrent(order)
    openApp(this)
    next()
  }

  private fun close(order: OrderData, result: String) {
    if (current?.key != order.key) return
    OrderStore.addAction(this, result, order)
    finishCurrent(order)
    next()
  }

  private fun expire(order: OrderData) {
    if (current?.key != order.key) return
    close(order, RESULT_EXPIRED)
    autoReject(applicationContext, order)
  }

  fun toggleMute() {
    val order = current ?: return
    muted = !muted
    if (muted) ringer.stop() else ringer.start()
    overlay.setMuted(muted)
    lockScreenListener?.onOrder(order, queue.size, muted)
    if (mode == MODE_NOTIFICATION) {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .notify(NOTIFICATION_ID, buildNotification(order, alert = true))
    }
  }

  private fun finishCurrent(order: OrderData) {
    OrderStore.markHandled(this, order.key)
    handler.removeCallbacks(tick)
    handler.removeCallbacks(statusCheck)
    ringer.stop()
    overlay.hide()
    lockScreenListener?.onClosed()
    current = null
    mode = MODE_NONE
  }

  /** Cancelled / handled elsewhere: close without calling the API. */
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

  /** The app came to the foreground: its own new-order popup takes over. */
  private fun dismissAll() {
    queue.clear()
    current?.let { finishCurrent(it) }
    stopIfIdle()
  }

  // ---------------------------------------------------------------- notification

  private fun buildNotification(order: OrderData, alert: Boolean): Notification {
    val remaining = (deadlineElapsed - SystemClock.elapsedRealtime()).coerceAtLeast(1000L)
    val content = RemoteViews(packageName, R.layout.hm_order_notification).apply {
      setTextViewText(R.id.hm_n_total, order.totalText)
      setTextViewText(R.id.hm_n_meta, order.metaText)
      setTextViewText(R.id.hm_n_items, order.itemsSummary)
      setChronometer(R.id.hm_n_timer, SystemClock.elapsedRealtime() + remaining, "%s", true)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) setChronometerCountDown(R.id.hm_n_timer, true)
    }

    val lockIntent = PendingIntent.getActivity(
      this,
      REQ_LOCK,
      Intent(this, OrderLockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    fun activityAction(action: String, req: Int) = PendingIntent.getActivity(
      this,
      req,
      Intent(this, OrderActionActivity::class.java)
        .setAction(action)
        .putExtra(EXTRA_KEY, order.key)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val muteIntent = PendingIntent.getService(
      this,
      REQ_MUTE,
      Intent(this, OrderAlertService::class.java).setAction(ACTION_MUTE).putExtra(EXTRA_KEY, order.key),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val builder = NotificationCompat.Builder(this, if (alert) CHANNEL_ALERT else CHANNEL_SILENT)
      .setSmallIcon(smallIcon())
      .setContentTitle("New food order · ${order.totalText}")
      .setContentText(order.metaText)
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
      .addAction(0, if (muted) "Unmute" else "Mute", muteIntent)
      .addAction(0, "View", activityAction(ACTION_VIEW, REQ_VIEW))
      .addAction(0, "Accept", activityAction(ACTION_ACCEPT, REQ_ACCEPT))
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
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, notification)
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

  /**
   * shortService limit (Android 14+, ~3 min from the first card). The service must stop now: the
   * current order is auto-rejected only if its window has really run out; anything still waiting
   * gets a plain "open the app" notification so it is not lost.
   */
  override fun onTimeout(startId: Int) {
    val waiting = ArrayList<OrderData>(queue)
    queue.clear()
    val cur = current
    if (cur != null) {
      val left = deadlineElapsed - SystemClock.elapsedRealtime()
      if (left <= TIMEOUT_GRACE_MS) {
        expire(cur)
      } else {
        waiting.add(0, cur)
        finishCurrent(cur)
      }
    }
    if (waiting.isNotEmpty()) postWaitingNotification(this, waiting)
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
        "eatiefy:order",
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

  /** OrderLockActivity listens while it is visible. */
  interface LockScreenListener {
    fun onOrder(order: OrderData, queued: Int, muted: Boolean)
    fun onTick(seconds: Long)
    fun onClosed()
  }

  companion object {
    private const val TAG = "OrderAlertService"
    const val ACTION_SHOW = "com.eatiefy.orderalert.SHOW"
    const val ACTION_MUTE = "com.eatiefy.orderalert.MUTE"
    const val ACTION_VIEW = "com.eatiefy.orderalert.VIEW"
    const val ACTION_ACCEPT = "com.eatiefy.orderalert.ACCEPT"
    const val ACTION_DISMISS_ORDER = "com.eatiefy.orderalert.DISMISS_ORDER"
    const val ACTION_DISMISS_ALL = "com.eatiefy.orderalert.DISMISS_ALL"
    const val EXTRA_ORDER = "order"
    const val EXTRA_KEY = "key"
    const val EXTRA_ORDER_ID = "orderId"
    const val RESULT_DISMISSED = "dismissed"
    const val RESULT_EXPIRED = "expired"

    /** Same reason the app sends when its 10 min popup runs out (RestaurantNotificationsContext). */
    const val AUTO_REJECT_REASON = "No response from restaurant (Auto-rejected)"
    private val WAITING_STATUSES = setOf("created", "confirmed", "pending")

    const val CHANNEL_ALERT = "hm_order_card"
    const val CHANNEL_SILENT = "hm_order_card_silent"
    const val CHANNEL_WAITING = "hm_order_waiting"
    private const val NOTIFICATION_ID = 7401
    private const val WAITING_NOTIFICATION_ID = 7402
    private const val REQ_LOCK = 7411
    private const val REQ_ACCEPT = 7412
    private const val REQ_VIEW = 7413
    private const val REQ_MUTE = 7414
    private const val REQ_WAITING = 7415
    private const val MODE_NONE = 0
    private const val MODE_OVERLAY = 1
    private const val MODE_NOTIFICATION = 2
    private const val STATUS_CHECK_MS = 20_000L
    private const val TIMEOUT_GRACE_MS = 5_000L

    @Volatile
    var instance: OrderAlertService? = null
      private set

    @Volatile
    var lockScreenListener: LockScreenListener? = null

    /** Order currently on screen: (order, queued, muted). OrderLockActivity reads it when it opens. */
    fun currentOrder(): Triple<OrderData, Int, Boolean>? =
      instance?.let { s -> s.current?.let { Triple(it, s.queue.size, s.muted) } }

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
            description = "Shows a new order with Mute / View / Accept"
            setSound(null, null) // the card plays the order ringtone itself, in a loop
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
      if (nm.getNotificationChannel(CHANNEL_WAITING) == null) {
        nm.createNotificationChannel(
          NotificationChannel(CHANNEL_WAITING, "Orders waiting", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "New orders still waiting for you to accept"
          },
        )
      }
    }

    /** Start (or add to) the card. Returns false if Android refused to start the service. */
    fun show(ctx: Context, order: OrderData): Boolean {
      val intent = Intent(ctx, OrderAlertService::class.java)
        .setAction(ACTION_SHOW)
        .putExtra(EXTRA_ORDER, order.toJson().toString())
      return try {
        ContextCompat.startForegroundService(ctx, intent)
        true
      } catch (e: Exception) {
        Log.w(TAG, "could not start order service: ${e.message}")
        false
      }
    }

    fun dismissOrder(ctx: Context, orderId: String) {
      val s = instance ?: return
      Handler(Looper.getMainLooper()).post { s.dismissOrder(orderId) }
    }

    fun dismissAll(ctx: Context) {
      (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(WAITING_NOTIFICATION_ID)
      val s = instance ?: return
      Handler(Looper.getMainLooper()).post { s.dismissAll() }
    }

    fun acceptCurrent(key: String?) {
      val s = instance ?: return
      val cur = s.current ?: return
      if (key == null || cur.key == key) s.accept(cur)
    }

    fun viewCurrent(key: String?) {
      val s = instance ?: return
      val cur = s.current ?: return
      if (key == null || cur.key == key) s.view(cur)
    }

    fun toggleMuteCurrent() {
      instance?.toggleMute()
    }

    fun openLockCard(ctx: Context) {
      try {
        ctx.startActivity(
          Intent(ctx, OrderLockActivity::class.java)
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

    fun postWaitingNotification(ctx: Context, orders: List<OrderData>) {
      try {
        ensureChannels(ctx)
        val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return
        val pi = PendingIntent.getActivity(ctx, REQ_WAITING, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val first = orders.first()
        val title = if (orders.size == 1) "New order ${first.orderLabel} is waiting" else "${orders.size} new orders are waiting"
        val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName)
          .takeIf { it != 0 } ?: ctx.applicationInfo.icon
        val n = NotificationCompat.Builder(ctx, CHANNEL_WAITING)
          .setSmallIcon(icon)
          .setContentTitle(title)
          .setContentText("${first.totalText} · ${first.metaText}. Open the app to accept.")
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setAutoCancel(true)
          .setContentIntent(pi)
          .setColor(0xFF0A8F61.toInt())
          .build()
        (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(WAITING_NOTIFICATION_ID, n)
      } catch (e: Exception) {
        Log.w(TAG, "waiting notification failed: ${e.message}")
      }
    }

    private fun encode(id: String) = java.net.URLEncoder.encode(id, "UTF-8")

    /**
     * GET /food/restaurant/orders/:id -> callback(true) while it waits for the restaurant
     * (created / confirmed), false when it moved on, null when unknown (no session / network).
     * Runs off the main thread.
     */
    fun checkStillWaiting(ctx: Context, order: OrderData, callback: (Boolean?) -> Unit) {
      val base = OrderStore.apiBaseUrl(ctx)
      val token = OrderStore.accessToken(ctx)
      if (base == null || token == null) {
        callback(null)
        return
      }
      Thread {
        val result: Boolean? = try {
          val req = Request.Builder()
            .url("$base/food/restaurant/orders/${encode(order.orderMongoId)}")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
          http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) {
              null
            } else {
              val body = JSONObject(res.body?.string() ?: "{}")
              val o = body.optJSONObject("data")?.optJSONObject("order") ?: body.optJSONObject("order")
              val status = (o?.optString("orderStatus")?.takeIf { it.isNotEmpty() } ?: o?.optString("status"))
                ?.trim()?.lowercase().orEmpty()
              if (status.isEmpty()) null else status in WAITING_STATUSES
            }
          }
        } catch (e: Exception) {
          Log.w(TAG, "status check failed: ${e.message}")
          null
        }
        callback(result)
      }.start()
    }

    /**
     * The app's 10 min auto-reject: PATCH /food/restaurant/orders/:id/status
     * {orderStatus: cancelled_by_restaurant, note}, only after confirming the order still waits.
     */
    fun autoReject(ctx: Context, order: OrderData) {
      checkStillWaiting(ctx, order) { waiting ->
        if (waiting != true) {
          Log.i(TAG, "auto-reject ${order.orderMongoId} skipped (waiting=$waiting)")
          return@checkStillWaiting
        }
        val base = OrderStore.apiBaseUrl(ctx) ?: return@checkStillWaiting
        val token = OrderStore.accessToken(ctx) ?: return@checkStillWaiting
        try {
          val body = JSONObject()
            .put("orderStatus", "cancelled_by_restaurant")
            .put("note", AUTO_REJECT_REASON)
            .toString()
          val req = Request.Builder()
            .url("$base/food/restaurant/orders/${encode(order.orderMongoId)}/status")
            .header("Authorization", "Bearer $token")
            .patch(body.toRequestBody("application/json".toMediaType()))
            .build()
          http.newCall(req).execute().use { res ->
            Log.i(TAG, "auto-reject ${order.orderMongoId} -> ${res.code}")
          }
        } catch (e: Exception) {
          Log.w(TAG, "auto-reject failed: ${e.message}")
        }
      }
    }
  }
}
