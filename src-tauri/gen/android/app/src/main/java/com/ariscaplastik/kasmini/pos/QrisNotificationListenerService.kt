package com.ariscaplastik.kasmini.pos

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.util.ArrayDeque

/**
 * Thread-safe event bus & ring buffer (maks 25 item) untuk notifikasi QRIS merchant yang tertangkap
 * oleh [QrisNotificationListenerService], sehingga aman walau WebView sempat di background.
 */
object QrisNotificationBus {
  data class CapturedNotification(
    val id: String,
    val packageName: String,
    val title: String,
    val text: String,
    val bigText: String,
    val subText: String,
    val postTime: Long,
  ) {
    fun toJson(): JSONObject = JSONObject().apply {
      put("id", id)
      put("package_name", packageName)
      put("title", title)
      put("text", text)
      put("big_text", bigText)
      put("sub_text", subText)
      put("post_time", postTime)
    }
  }

  private const val MAX_BUFFER = 25
  private const val DEDUPE_WINDOW_MS = 5_000L

  private val lock = Any()
  private val buffer = ArrayDeque<CapturedNotification>(MAX_BUFFER)
  private var listener: ((CapturedNotification) -> Unit)? = null

  /**
   * Whitelist resmi aplikasi QRIS Merchant di Indonesia (anti-spoofing: abaikan WA/SMS/Telegram).
   */
  val ALLOWED_PACKAGES: Set<String> = setOf(
    "com.gojek.gopaymerchant",   // GoPay Merchant: QRIS
    "com.gojek.resto",           // GoFood Merchant (ex-GoBiz)
    "com.shopeepay.merchant.id", // Shopee Partner / Merchant
    "id.bmri.livinmerchant",     // Livin' Merchant by Mandiri
    "id.co.bri.merchant",        // BRImerchant
    "id.dana",                   // DANA / DANA Bisnis
    "com.bca.merchant",          // Merchant BCA
  )

  fun setListener(cb: ((CapturedNotification) -> Unit)?) {
    synchronized(lock) {
      listener = cb
    }
  }

  fun publish(item: CapturedNotification) {
    val activeListener: ((CapturedNotification) -> Unit)?
    synchronized(lock) {
      // Deduplikasi notifikasi identik dalam jendela 5 detik
      val isDuplicate = buffer.any { prev ->
        prev.packageName == item.packageName &&
          prev.title == item.title &&
          prev.text == item.text &&
          prev.bigText == item.bigText &&
          kotlin.math.abs(item.postTime - prev.postTime) <= DEDUPE_WINDOW_MS
      }
      if (isDuplicate) return

      if (buffer.size >= MAX_BUFFER) {
        buffer.removeFirst()
      }
      buffer.addLast(item)
      activeListener = listener
    }
    try {
      activeListener?.invoke(item)
    } catch (_: Exception) {
      // Abaikan jika WebView sedang destroy
    }
  }

  fun snapshotJson(): String {
    val arr = JSONArray()
    synchronized(lock) {
      for (item in buffer) {
        arr.put(item.toJson())
      }
    }
    return arr.toString()
  }
}

class QrisNotificationListenerService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val pkg = sbn.packageName ?: return
    if (pkg !in QrisNotificationBus.ALLOWED_PACKAGES) return

    // Abaikan notifikasi ongoing (persistent) & grup summary agar tidak memicu false-positive
    if (sbn.isOngoing) return
    val notification = sbn.notification ?: return
    if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
    val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()

    if (title.isEmpty() && text.isEmpty() && bigText.isEmpty()) return

    val postTime = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()
    val uniqueId = "${pkg}:${postTime}:${sbn.id}"

    QrisNotificationBus.publish(
      QrisNotificationBus.CapturedNotification(
        id = uniqueId,
        packageName = pkg,
        title = title,
        text = text,
        bigText = bigText,
        subText = subText,
        postTime = postTime,
      )
    )
  }
}
