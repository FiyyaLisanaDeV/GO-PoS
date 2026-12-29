package com.ariscaplastik.kasmini.pos

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.text.TextUtils
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.net.Uri
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.service.notification.NotificationListenerService
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null
  private var exitDialog: AlertDialog? = null
  private var pendingOAuthTicket: String? = null
  // Hold strong references to offscreen print WebViews until Android PrintManager finishes rendering
  private val activePrintWebViews = mutableSetOf<WebView>()
  private val mainHandler = Handler(Looper.getMainLooper())
  private lateinit var btPermissionLauncher: ActivityResultLauncher<Array<String>>
  private lateinit var cameraPermissionLauncher: ActivityResultLauncher<String>
  private lateinit var takePictureLauncher: ActivityResultLauncher<Uri>
  private var pendingProofPhotoFile: File? = null

  // Override Tauri's default immediate-exit back navigation with smart modal/route + exit confirmation
  override val handleBackNavigation: Boolean = false

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleOAuthDeepLink(intent)
  }

  private fun handleOAuthDeepLink(intent: Intent?) {
    val data = intent?.data ?: return
    val scheme = data.scheme?.lowercase().orEmpty()
    if ((scheme == "gopos" || scheme.startsWith("gopos-") || scheme == "goumkm") && data.host == "auth") {
      val ticket = data.getQueryParameter("ticket")?.trim()
      if (!ticket.isNullOrEmpty()) {
        pendingOAuthTicket = ticket
        flushPendingOAuthTicket()
      }
    }
  }

  private fun flushPendingOAuthTicket() {
    val ticket = pendingOAuthTicket ?: return
    val wv = appWebView ?: return
    if (isFinishing || isDestroyed) return
    pendingOAuthTicket = null
    val escaped = JSONObject.quote(ticket)
    mainHandler.post {
      try {
        wv.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('gopos:oauth-ticket', { detail: { ticket: $escaped } }));",
          null
        )
      } catch (_: Exception) {
        // Ignore if WebView is detaching
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.addJavascriptInterface(AriscaNativeBridge(), "AriscaNative")
    handleOAuthDeepLink(intent)
    mainHandler.postDelayed({ flushPendingOAuthTicket() }, 600L)
    QrisNotificationBus.setListener { captured ->
      val jsonPayload = captured.toJson().toString()
      mainHandler.post {
        val wv = appWebView ?: return@post
        if (isFinishing || isDestroyed) return@post
        try {
          wv.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('arisca:qris-notification', { detail: $jsonPayload }));",
            null
          )
        } catch (_: Exception) {
          // Ignore if WebView is detaching
        }
      }
    }
  }

  private fun sharedCacheDir(): File {
    val dir = File(cacheDir, "shared")
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  private fun schedulePrintWebViewCleanup(wv: WebView) {
    mainHandler.postDelayed({
      activePrintWebViews.remove(wv)
      try {
        wv.destroy()
      } catch (_: Exception) {
        // Ignore
      }
    }, 60_000L)
  }

  private fun dispatchProofPhotoResult(ok: Boolean, dataUrl: String? = null, error: String? = null) {
    val payload = JSONObject().apply {
      put("ok", ok)
      if (dataUrl != null) put("dataUrl", dataUrl)
      if (error != null) put("error", error)
    }.toString()
    mainHandler.post {
      val wv = appWebView ?: return@post
      if (isFinishing || isDestroyed) return@post
      try {
        wv.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('gopos:proof-photo-captured', { detail: $payload }));",
          null
        )
      } catch (_: Exception) {
        // Ignore if WebView is detaching
      }
    }
  }

  private fun launchProofCameraCapture() {
    try {
      val outFile = File(sharedCacheDir(), "proof_capture_${System.currentTimeMillis()}.jpg")
      pendingProofPhotoFile = outFile
      val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", outFile)
      takePictureLauncher.launch(uri)
    } catch (e: Exception) {
      pendingProofPhotoFile = null
      dispatchProofPhotoResult(false, error = e.message ?: "Gagal membuka kamera")
    }
  }

  private fun getOrCreateBiometricKey(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val alias = "gopos_bio_key_v1"
    (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
    val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      alias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    keyGen.init(spec)
    return keyGen.generateKey()
  }

  private fun encryptBioString(plain: String): Pair<String, String> {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateBiometricKey())
    val ivB64 = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
    val ctB64 = Base64.encodeToString(cipher.doFinal(plain.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    return ivB64 to ctB64
  }

  private fun decryptBioString(ivB64: String, ctB64: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    val iv = Base64.decode(ivB64, Base64.NO_WRAP)
    cipher.init(Cipher.DECRYPT_MODE, getOrCreateBiometricKey(), GCMParameterSpec(128, iv))
    return String(cipher.doFinal(Base64.decode(ctB64, Base64.NO_WRAP)), Charsets.UTF_8)
  }

  private fun dispatchBiometricResult(ok: Boolean, email: String? = null, password: String? = null, error: String? = null) {
    val payload = JSONObject().apply {
      put("ok", ok)
      if (email != null) put("email", email)
      if (password != null) put("password", password)
      if (error != null) put("error", error)
    }.toString()
    mainHandler.post {
      val wv = appWebView ?: return@post
      if (isFinishing || isDestroyed) return@post
      try {
        wv.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('gopos:biometric-auth-result', { detail: $payload }));",
          null
        )
      } catch (_: Exception) {
        // Ignore if WebView is detaching
      }
    }
  }

  private inner class AriscaNativeBridge {
    @JavascriptInterface
    fun canUseBiometric(): Boolean {
      return try {
        val mgr = BiometricManager.from(this@MainActivity)
        val res = mgr.canAuthenticate(
          BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.BIOMETRIC_WEAK
        )
        res == BiometricManager.BIOMETRIC_SUCCESS
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun hasSavedBiometricCredentials(): Boolean {
      return try {
        val prefs = getSharedPreferences("gopos_bio_vault", Context.MODE_PRIVATE)
        !prefs.getString("iv", null).isNullOrBlank() && !prefs.getString("ct", null).isNullOrBlank()
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun saveBiometricCredentials(email: String, password: String): Boolean {
      return try {
        if (email.isBlank() || password.isEmpty()) return false
        val json = JSONObject().apply {
          put("email", email.trim())
          put("password", password)
        }.toString()
        val (ivB64, ctB64) = encryptBioString(json)
        getSharedPreferences("gopos_bio_vault", Context.MODE_PRIVATE)
          .edit()
          .putString("iv", ivB64)
          .putString("ct", ctB64)
          .apply()
        true
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun clearBiometricCredentials(): Boolean {
      return try {
        getSharedPreferences("gopos_bio_vault", Context.MODE_PRIVATE)
          .edit()
          .clear()
          .apply()
        true
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun authenticateBiometric(title: String, subtitle: String): Boolean {
      if (!hasSavedBiometricCredentials()) {
        dispatchBiometricResult(false, error = "Belum ada akun tersimpan untuk sidik jari.")
        return false
      }
      mainHandler.post {
        try {
          val executor = ContextCompat.getMainExecutor(this@MainActivity)
          val prompt = BiometricPrompt(
            this@MainActivity,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
              override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                super.onAuthenticationSucceeded(result)
                try {
                  val prefs = getSharedPreferences("gopos_bio_vault", Context.MODE_PRIVATE)
                  val ivB64 = prefs.getString("iv", null).orEmpty()
                  val ctB64 = prefs.getString("ct", null).orEmpty()
                  val obj = JSONObject(decryptBioString(ivB64, ctB64))
                  dispatchBiometricResult(
                    ok = true,
                    email = obj.optString("email"),
                    password = obj.optString("password")
                  )
                } catch (_: Exception) {
                  clearBiometricCredentials()
                  dispatchBiometricResult(false, error = "Data sidik jari perlu didaftarkan ulang dengan login password.")
                }
              }

              override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                super.onAuthenticationError(errorCode, errString)
                dispatchBiometricResult(false, error = errString.toString())
              }

              override fun onAuthenticationFailed() {
                super.onAuthenticationFailed()
                // Allow retry in system dialog
              }
            }
          )
          val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(title.ifBlank { "Masuk dengan Sidik Jari" })
            .setSubtitle(subtitle.ifBlank { "Verifikasi sidik jari untuk masuk lebih cepat" })
            .setNegativeButtonText("Pakai Password")
            .setAllowedAuthenticators(
              BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.BIOMETRIC_WEAK
            )
            .build()
          prompt.authenticate(info)
        } catch (e: Exception) {
          dispatchBiometricResult(false, error = e.message ?: "Sensor sidik jari tidak tersedia.")
        }
      }
      return true
    }

    @JavascriptInterface
    fun hasNativeCameraCapture(): Boolean = true

    @JavascriptInterface
    fun captureProofPhoto(): Boolean {
      mainHandler.post {
        val granted = ContextCompat.checkSelfPermission(
          this@MainActivity,
          Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
          launchProofCameraCapture()
        } else {
          try {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
          } catch (e: Exception) {
            dispatchProofPhotoResult(false, error = e.message ?: "Izin kamera gagal diminta")
          }
        }
      }
      return true
    }

    @JavascriptInterface
    fun getHardwareDeviceId(): String {
      return try {
        val ssaid = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID)?.trim().orEmpty()
        val seed = if (ssaid.isNotEmpty() && ssaid != "9774d56d682e549c") {
          "$ssaid|$packageName"
        } else {
          val prefs = getSharedPreferences("gopos_hw_id_prefs", Context.MODE_PRIVATE)
          val stored = prefs.getString("fallback_uuid", null)?.takeIf { it.isNotBlank() }
            ?: java.util.UUID.randomUUID().toString().also {
              prefs.edit().putString("fallback_uuid", it).apply()
            }
          "$stored|$packageName"
        }
        val digest = java.security.MessageDigest.getInstance("SHA-256")
          .digest(seed.toByteArray(Charsets.UTF_8))
        "hw_" + digest.take(16).joinToString("") { "%02x".format(it) }
      } catch (_: Exception) {
        ""
      }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
      mainHandler.post {
        try {
          val target = Uri.parse(url.trim())
          if (target.scheme == "https" || target.scheme == "http") {
            val viewIntent = Intent(Intent.ACTION_VIEW, target).apply {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(viewIntent)
          }
        } catch (_: Exception) {
          // Ignore invalid URL
        }
      }
    }

    @JavascriptInterface
    fun isNotificationListenerEnabled(): Boolean {
      return try {
        val enabledPackages = NotificationManagerCompat.getEnabledListenerPackages(this@MainActivity)
        if (enabledPackages.contains(packageName)) return true
        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: return false
        val target = ComponentName(this@MainActivity, QrisNotificationListenerService::class.java)
        val expectedFull = target.flattenToString()
        val expectedShort = target.flattenToShortString()
        flat.split(":").any { entry ->
          val trimmed = entry.trim()
          trimmed.equals(expectedFull, ignoreCase = true) ||
            trimmed.equals(expectedShort, ignoreCase = true) ||
            (trimmed.startsWith("$packageName/") && trimmed.endsWith("QrisNotificationListenerService"))
        }
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun getNotificationListenerHealthJson(): String {
      val granted = isNotificationListenerEnabled()
      if (granted && !QrisNotificationBus.isConnected && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        try {
          NotificationListenerService.requestRebind(
            ComponentName(this@MainActivity, QrisNotificationListenerService::class.java)
          )
        } catch (_: Exception) {
          // Ignore if rebind not permitted yet
        }
      }
      return JSONObject().apply {
        put("permission_granted", granted)
        put("service_connected", QrisNotificationBus.isConnected)
        put("captured_count", QrisNotificationBus.totalCapturedCount)
        put("last_captured_at", QrisNotificationBus.lastCapturedAt)
        put("package_name", packageName)
      }.toString()
    }

    @JavascriptInterface
    fun openNotificationListenerSettings(): String {
      return try {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
        "opened"
      } catch (e: Exception) {
        "error:${e.message ?: "unknown"}"
      }
    }

    @JavascriptInterface
    fun openAppInfoSettings(): String {
      return try {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.fromParts("package", packageName, null)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
        "opened"
      } catch (e: Exception) {
        "error:${e.message ?: "unknown"}"
      }
    }

    @JavascriptInterface
    fun getRecentQrisNotificationsJson(): String {
      return QrisNotificationBus.snapshotJson()
    }

    @JavascriptInterface
    fun requestBluetoothPermissions(): String {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        return "granted"
      }
      val needed = arrayOf(
        Manifest.permission.BLUETOOTH_CONNECT,
        Manifest.permission.BLUETOOTH_SCAN
      ).filter {
        ContextCompat.checkSelfPermission(this@MainActivity, it) != PackageManager.PERMISSION_GRANTED
      }
      if (needed.isEmpty()) {
        return "granted"
      }
      runOnUiThread {
        if (!isFinishing && !isDestroyed) {
          try {
            btPermissionLauncher.launch(needed.toTypedArray())
          } catch (_: Exception) {
            // Ignore if launcher unavailable
          }
        }
      }
      return "requested"
    }

    @JavascriptInterface
    fun shareWhatsApp(title: String, text: String): String {
      return launchShareIntent(title, text, preferWhatsApp = true)
    }

    @JavascriptInterface
    fun shareWhatsAppImage(title: String, caption: String, base64Png: String, filename: String): String {
      val safeTitle = if (title.isBlank()) "Bagikan Struk" else title
      val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "struk_arisca.png" }
      val pngBytes = try {
        Base64.decode(base64Png, Base64.DEFAULT)
      } catch (_: Exception) {
        return launchShareIntent(safeTitle, caption, preferWhatsApp = true)
      }

      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        try {
          val outFile = File(sharedCacheDir(), safeName)
          outFile.writeBytes(pngBytes)
          val imageUri = FileProvider.getUriForFile(
            this@MainActivity,
            "${applicationContext.packageName}.fileprovider",
            outFile
          )
          val baseIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, imageUri)
            putExtra(Intent.EXTRA_SUBJECT, safeTitle)
            putExtra(Intent.EXTRA_TEXT, caption)
            clipData = ClipData.newUri(contentResolver, safeTitle, imageUri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
          }

          val hasWa = isPackageInstalled("com.whatsapp")
          val hasWaBiz = isPackageInstalled("com.whatsapp.w4b")
          if (hasWa && !hasWaBiz) {
            try {
              val waIntent = Intent(baseIntent).apply { setPackage("com.whatsapp") }
              startActivity(waIntent)
              return@runOnUiThread
            } catch (_: Exception) {
              // Fall back to chooser below
            }
          } else if (hasWaBiz && !hasWa) {
            try {
              val waBizIntent = Intent(baseIntent).apply { setPackage("com.whatsapp.w4b") }
              startActivity(waBizIntent)
              return@runOnUiThread
            } catch (_: Exception) {
              // Fall back to chooser below
            }
          }

          val chooser = Intent.createChooser(baseIntent, safeTitle).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          startActivity(chooser)
        } catch (_: Exception) {
          launchShareIntent(safeTitle, caption, preferWhatsApp = true)
        }
      }
      return "shared_image"
    }

    @JavascriptInterface
    fun shareText(title: String, text: String): String {
      return launchShareIntent(title, text, preferWhatsApp = false)
    }

    @JavascriptInterface
    fun copyText(text: String): Boolean {
      return try {
        runOnUiThread {
          val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
          cm?.setPrimaryClip(ClipData.newPlainText("Struk Arisca POS", text))
        }
        true
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun printCurrentPage(title: String): Boolean {
      val safeTitle = if (title.isBlank()) "Laporan Arisca POS" else title
      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        val wv = appWebView ?: return@runOnUiThread
        try {
          val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return@runOnUiThread
          val adapter = wv.createPrintDocumentAdapter(safeTitle)
          val attrs = PrintAttributes.Builder()
            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
            .build()
          printManager.print(safeTitle, adapter, attrs)
        } catch (_: Exception) {
          // Ignore if print service unavailable
        }
      }
      return true
    }

    @JavascriptInterface
    fun printHtml(title: String, html: String): Boolean {
      val safeTitle = if (title.isBlank()) "Dokumen Arisca POS" else title
      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        try {
          val printWv = WebView(this@MainActivity)
          activePrintWebViews.add(printWv)
          printWv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = false

            override fun onPageFinished(view: WebView, url: String?) {
              try {
                val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager
                if (printManager != null) {
                  val adapter = view.createPrintDocumentAdapter(safeTitle)
                  val attrs = PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                    .build()
                  printManager.print(safeTitle, adapter, attrs)
                }
              } catch (_: Exception) {
                // Ignore if print service unavailable
              } finally {
                schedulePrintWebViewCleanup(view)
              }
            }
          }
          printWv.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        } catch (_: Exception) {
          // Ignore
        }
      }
      return true
    }

    @JavascriptInterface
    fun printReceipt(title: String, receiptText: String, paperWidthMm: Int): Boolean {
      val safeTitle = if (title.isBlank()) "Struk Arisca POS" else title
      val escaped = TextUtils.htmlEncode(receiptText)
      val paperMm = if (paperWidthMm >= 80) 80 else 58
      val padX = if (paperWidthMm >= 80) "4mm" else "3mm"
      val fontSize = if (paperWidthMm >= 80) "11px" else "9.5px"
      val html = """
        <!DOCTYPE html>
        <html lang="id">
        <head>
          <meta charset="utf-8" />
          <style>
            @page { size: ${paperMm}mm auto; margin: 0mm; }
            * { box-sizing: border-box; }
            html, body {
              margin: 0;
              padding: 0;
              width: ${paperMm}mm;
              background: #ffffff;
              color: #000000;
              font-family: "Courier New", Courier, monospace;
              font-size: $fontSize;
              line-height: 1.35;
            }
            pre {
              margin: 0;
              padding: 2.5mm $padX 5mm $padX;
              width: ${paperMm}mm;
              max-width: 100%;
              white-space: pre-wrap;
              word-break: break-word;
              font-family: "Courier New", Courier, monospace;
              font-size: $fontSize;
              line-height: 1.35;
            }
          </style>
        </head>
        <body><pre>$escaped</pre></body>
        </html>
      """.trimIndent()

      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        try {
          val printWv = WebView(this@MainActivity)
          activePrintWebViews.add(printWv)
          printWv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = false

            override fun onPageFinished(view: WebView, url: String?) {
              try {
                val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager
                if (printManager != null) {
                  val adapter = view.createPrintDocumentAdapter(safeTitle)
                  val attrs = PrintAttributes.Builder()
                    .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                  printManager.print(safeTitle, adapter, attrs)
                }
              } catch (_: Exception) {
                // Ignore
              } finally {
                schedulePrintWebViewCleanup(view)
              }
            }
          }
          printWv.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        } catch (_: Exception) {
          // Ignore
        }
      }
      return true
    }

    @JavascriptInterface
    fun saveAndShareFile(filename: String, content: String, mime: String): String {
      return persistAndShareBytes(filename, content.toByteArray(Charsets.UTF_8), mime)
    }

    @JavascriptInterface
    fun saveAndShareBinaryFile(filename: String, base64Data: String, mime: String): String {
      val bytes = try {
        Base64.decode(base64Data, Base64.DEFAULT)
      } catch (_: Exception) {
        return "error"
      }
      return persistAndShareBytes(filename, bytes, mime)
    }

    @JavascriptInterface
    fun getAppVersion(): String {
      return BuildConfig.VERSION_NAME
    }

    @JavascriptInterface
    fun downloadAndInstallApk(apkUrl: String, expectedSha256: String, version: String): String {
      if (apkUrl.isBlank() || !apkUrl.startsWith("https://")) {
        return "invalid_url"
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
        runOnUiThread {
          try {
            val permIntent = Intent(
              Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
              Uri.parse("package:$packageName")
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            startActivity(permIntent)
          } catch (_: Exception) {
            // Ignore if settings cannot be opened
          }
        }
        return "permission_required"
      }

      val cleanVer = version.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "latest" }
      Thread {
        var conn: HttpURLConnection? = null
        try {
          emitUpdateProgress("downloading", 0, "Mengunduh pembaruan v$cleanVer...")
          val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
          // Clean old cached APKs
          updatesDir.listFiles()?.forEach { f -> if (f.name.endsWith(".apk")) f.delete() }
          val apkFile = File(updatesDir, "GO-PoS-v$cleanVer.apk")

          conn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 20_000
            readTimeout = 60_000
            requestMethod = "GET"
          }
          val status = conn.responseCode
          if (status !in 200..299) {
            emitUpdateProgress("error", 0, "Gagal mengunduh APK (HTTP $status)")
            return@Thread
          }

          val totalLen = conn.contentLengthLong
          val digest = MessageDigest.getInstance("SHA-256")
          var downloaded = 0L
          var lastPct = -1

          conn.inputStream.use { input ->
            FileOutputStream(apkFile).use { output ->
              val buf = ByteArray(16 * 1024)
              while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                output.write(buf, 0, read)
                digest.update(buf, 0, read)
                downloaded += read
                if (totalLen > 0) {
                  val pct = ((downloaded * 100) / totalLen).toInt().coerceIn(0, 100)
                  if (pct != lastPct) {
                    lastPct = pct
                    emitUpdateProgress("downloading", pct, "Mengunduh... $pct%")
                  }
                }
              }
            }
          }

          val cleanExpected = expectedSha256.trim().lowercase()
          if (cleanExpected.isNotEmpty()) {
            val actualHex = digest.digest().joinToString("") { "%02x".format(it) }
            if (actualHex != cleanExpected) {
              apkFile.delete()
              emitUpdateProgress("error", 0, "Verifikasi keamanan SHA-256 APK gagal")
              return@Thread
            }
          }

          emitUpdateProgress("installing", 100, "Membuka pemasang pembaruan...")
          runOnUiThread {
            if (isFinishing || isDestroyed) return@runOnUiThread
            try {
              val uri = FileProvider.getUriForFile(
                this@MainActivity,
                "$packageName.fileprovider",
                apkFile
              )
              val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              }
              startActivity(installIntent)
            } catch (e: Exception) {
              emitUpdateProgress("error", 0, "Gagal membuka installer Android: ${e.message}")
            }
          }
        } catch (e: Exception) {
          emitUpdateProgress("error", 0, "Gagal mengunduh pembaruan: ${e.message}")
        } finally {
          conn?.disconnect()
        }
      }.start()

      return "started"
    }
  }

  private fun emitUpdateProgress(stage: String, percent: Int, message: String) {
    val safeMsg = message.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
    runOnUiThread {
      appWebView?.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('arisca:update-progress',{detail:{stage:'$stage',percent:$percent,message:'$safeMsg'}}));",
        null
      )
    }
  }

  private fun persistAndShareBytes(filename: String, bytes: ByteArray, mime: String): String {
    val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "arisca_export.bin" }
    val cleanMime = mime.substringBefore(';').ifBlank { "application/octet-stream" }

    var savedToDownloads = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        val values = ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, safeName)
          put(MediaStore.Downloads.MIME_TYPE, cleanMime)
          put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        if (uri != null) {
          contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
          savedToDownloads = true
        }
      } catch (_: Exception) {
        // Proceed to share sheet fallback
      }
    }

    runOnUiThread {
      if (isFinishing || isDestroyed) return@runOnUiThread
      try {
        val outFile = File(sharedCacheDir(), safeName)
        outFile.writeBytes(bytes)
        val fileUri = FileProvider.getUriForFile(
          this@MainActivity,
          "${applicationContext.packageName}.fileprovider",
          outFile
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
          type = cleanMime
          putExtra(Intent.EXTRA_SUBJECT, safeName)
          putExtra(Intent.EXTRA_STREAM, fileUri)
          clipData = ClipData.newUri(contentResolver, safeName, fileUri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val chooser = Intent.createChooser(shareIntent, "Bagikan / Simpan $safeName").apply {
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(chooser)
      } catch (_: Exception) {
        // Ignore if share fails
      }
    }
    return if (savedToDownloads) "saved_and_shared" else "shared"
  }

  private fun isPackageInstalled(pkg: String): Boolean {
    return try {
      packageManager.getLaunchIntentForPackage(pkg) != null
    } catch (_: Exception) {
      false
    }
  }

  private fun launchShareIntent(title: String, text: String, preferWhatsApp: Boolean): String {
    val safeTitle = if (title.isBlank()) "Bagikan Struk" else title
    var mode = "shared"
    runOnUiThread {
      if (isFinishing || isDestroyed) return@runOnUiThread
      try {
        val baseIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_SUBJECT, safeTitle)
          putExtra(Intent.EXTRA_TEXT, text)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        if (preferWhatsApp) {
          val hasWa = isPackageInstalled("com.whatsapp")
          val hasWaBiz = isPackageInstalled("com.whatsapp.w4b")
          if (hasWa && !hasWaBiz) {
            try {
              val waIntent = Intent(baseIntent).apply { setPackage("com.whatsapp") }
              startActivity(waIntent)
              return@runOnUiThread
            } catch (_: Exception) {
              // Fall back to chooser below
            }
          } else if (hasWaBiz && !hasWa) {
            try {
              val waBizIntent = Intent(baseIntent).apply { setPackage("com.whatsapp.w4b") }
              startActivity(waBizIntent)
              return@runOnUiThread
            } catch (_: Exception) {
              // Fall back to chooser below
            }
          }
        }

        val chooser = Intent.createChooser(baseIntent, safeTitle).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(chooser)
      } catch (_: Exception) {
        try {
          val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
          cm?.setPrimaryClip(ClipData.newPlainText(safeTitle, text))
          mode = "copied"
        } catch (_: Exception) {
          mode = "error"
        }
      }
    }
    return mode
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    btPermissionLauncher = registerForActivityResult(
      ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
      // Handled asynchronously; user can immediately tap "Pindai Ulang Printer"
    }

    cameraPermissionLauncher = registerForActivityResult(
      ActivityResultContracts.RequestPermission()
    ) { granted ->
      if (granted) {
        launchProofCameraCapture()
      } else {
        dispatchProofPhotoResult(false, error = "Izin kamera ditolak")
      }
    }

    takePictureLauncher = registerForActivityResult(
      ActivityResultContracts.TakePicture()
    ) { success ->
      val file = pendingProofPhotoFile
      pendingProofPhotoFile = null
      if (!success || file == null || !file.exists()) {
        file?.delete()
        dispatchProofPhotoResult(false, error = "Pengambilan foto dibatalkan")
        return@registerForActivityResult
      }
      Thread {
        try {
          val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
          BitmapFactory.decodeFile(file.absolutePath, bounds)
          var sample = 1
          val maxDim = maxOf(bounds.outWidth, bounds.outHeight)
          while (maxDim / sample > 1280) {
            sample *= 2
          }
          val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
          val bmp = BitmapFactory.decodeFile(file.absolutePath, decodeOpts)
          if (bmp == null) {
            dispatchProofPhotoResult(false, error = "Gagal membaca hasil foto")
          } else {
            val baos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 78, baos)
            bmp.recycle()
            val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            dispatchProofPhotoResult(true, dataUrl = "data:image/jpeg;base64,$b64")
          }
        } catch (e: Exception) {
          dispatchProofPhotoResult(false, error = e.message ?: "Gagal memproses foto")
        } finally {
          file.delete()
        }
      }.start()
    }

    val brandHex = when {
      packageName.contains("goumkm") -> "#0B4F8A"
      packageName.contains(".fnb") -> "#7C2D12"
      packageName.contains(".retail") -> "#1E3A5F"
      else -> "#134E3E"
    }
    val brandColor = Color.parseColor(brandHex)

    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(brandColor),
      navigationBarStyle = SystemBarStyle.light(Color.parseColor("#FFFFFF"), brandColor)
    )
    super.onCreate(savedInstanceState)

    val insetsController = WindowInsetsControllerCompat(window, window.decorView)
    insetsController.isAppearanceLightStatusBars = false
    insetsController.isAppearanceLightNavigationBars = true

    val content = findViewById<View>(android.R.id.content)
    var topBarHeight = 0

    val splitBg = object : Drawable() {
      private val topPaint = Paint().apply { color = brandColor }
      private val bottomPaint = Paint().apply { color = Color.parseColor("#FFFFFF") }

      override fun draw(canvas: Canvas) {
        val b = bounds
        val splitY = topBarHeight.coerceIn(0, b.height())
        if (splitY > 0) {
          canvas.drawRect(b.left.toFloat(), b.top.toFloat(), b.right.toFloat(), (b.top + splitY).toFloat(), topPaint)
        }
        canvas.drawRect(b.left.toFloat(), (b.top + splitY).toFloat(), b.right.toFloat(), b.bottom.toFloat(), bottomPaint)
      }

      override fun setAlpha(alpha: Int) {}
      override fun setColorFilter(colorFilter: ColorFilter?) {}
      @Deprecated("Deprecated in Java")
      override fun getOpacity(): Int = PixelFormat.OPAQUE
    }
    content.background = splitBg

    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val bottomInset = maxOf(sysBars.bottom, ime.bottom)
      topBarHeight = sysBars.top
      view.setPadding(sysBars.left, sysBars.top, sysBars.right, bottomInset)
      splitBg.invalidateSelf()
      insets
    }
    ViewCompat.requestApplyInsets(content)

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = appWebView
        if (wv == null) {
          showExitConfirmDialog()
          return
        }
        wv.evaluateJavascript(
          "(function(){ try { return window.__ariscaHandleAndroidBack ? window.__ariscaHandleAndroidBack() : false; } catch(e) { return false; } })()"
        ) { result ->
          if (result != "true") {
            showExitConfirmDialog()
          }
        }
      }
    })
  }

  override fun onDestroy() {
    QrisNotificationBus.setListener(null)
    for (wv in activePrintWebViews) {
      try {
        wv.destroy()
      } catch (_: Exception) {
        // Ignore
      }
    }
    activePrintWebViews.clear()
    super.onDestroy()
  }

  private fun showExitConfirmDialog() {
    runOnUiThread {
      if (isFinishing || isDestroyed) return@runOnUiThread
      if (exitDialog?.isShowing == true) return@runOnUiThread
      exitDialog = AlertDialog.Builder(this)
        .setTitle("Keluar dari Arisca POS?")
        .setMessage("Apakah Anda yakin ingin keluar dari aplikasi? Pastikan transaksi yang sedang berjalan sudah disimpan.")
        .setNegativeButton("Batal") { dialog, _ -> dialog.dismiss() }
        .setPositiveButton("Ya, Keluar") { _, _ -> finishAffinity() }
        .setCancelable(true)
        .show()
    }
  }
}
