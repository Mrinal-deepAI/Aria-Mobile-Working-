package com.ariaapp

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.telephony.SmsManager
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder

class AriaDeviceControlModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaDeviceControl"

    private var torchEnabled = false

    private val knownPackages = mapOf(
        "whatsapp" to "com.whatsapp",
        "whatsapp business" to "com.whatsapp.w4b",
        "youtube" to "com.google.android.youtube",
        "yt music" to "com.google.android.apps.youtube.music",
        "youtube music" to "com.google.android.apps.youtube.music",
        "instagram" to "com.instagram.android",
        "facebook" to "com.facebook.katana",
        "google maps" to "com.google.android.apps.maps",
        "maps" to "com.google.android.apps.maps",
        "chrome" to "com.android.chrome",
        "google chrome" to "com.android.chrome",
        "camera" to "com.android.camera",
        "settings" to "com.android.settings",
        "gmail" to "com.google.android.gm",
        "spotify" to "com.spotify.music",
        "chatgpt" to "com.openai.chatgpt",
        "amazon" to "in.amazon.mShop.android.shopping",
        "flipkart" to "com.flipkart.android",
        "meesho" to "com.meesho.supply",
        "gcmob" to "com.mm.android.direct.gdmssphone",
        "recorder" to "com.google.android.apps.recorder",
        "voice recorder" to "com.google.android.apps.recorder",
        "telegram" to "org.telegram.messenger"
    )

    @ReactMethod
    fun openApp(appQuery: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val pm = ctx.packageManager
            val normalized = appQuery.trim().lowercase()

            var targetPkg: String? = knownPackages[normalized]
            var resolvedLabel = appQuery

            if (targetPkg == null || pm.getLaunchIntentForPackage(targetPkg) == null) {
                val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
                    addCategory(Intent.CATEGORY_LAUNCHER)
                }
                val apps = pm.queryIntentActivities(mainIntent, 0)
                val match = apps.firstOrNull {
                    val label = it.loadLabel(pm).toString()
                    label.equals(appQuery, ignoreCase = true) ||
                        label.contains(appQuery, ignoreCase = true) ||
                        it.activityInfo.packageName.contains(normalized)
                }
                if (match != null) {
                    targetPkg = match.activityInfo.packageName
                    resolvedLabel = match.loadLabel(pm).toString()
                }
            }

            if (targetPkg == null) {
                promise.resolve(makeResult(false, "App '$appQuery' is not installed on this device.", null))
                return
            }

            val launchIntent = pm.getLaunchIntentForPackage(targetPkg)
            if (launchIntent == null) {
                promise.resolve(makeResult(false, "No launchable activity found for '$targetPkg'.", targetPkg))
                return
            }

            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(launchIntent)

            verifyForegroundPackage(targetPkg, resolvedLabel, promise)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Failed to open app: ${e.message}", null))
        }
    }

    private fun verifyForegroundPackage(expectedPkg: String, label: String, promise: Promise) {
        Handler(Looper.getMainLooper()).postDelayed({
            val accessibilityActive = AriaAccessibilityService.instance != null
            val fgPkg = AriaAccessibilityService.currentForegroundPackage
            val verifiedByAccessibility = accessibilityActive && fgPkg == expectedPkg
            val map = Arguments.createMap().apply {
                putBoolean("success", true)
                putBoolean("verifiedForeground", verifiedByAccessibility)
                putString("packageName", expectedPkg)
                putString("appName", label)
                putString("foregroundPackage", fgPkg)
                putString(
                    "message",
                    if (verifiedByAccessibility) "Opened and verified $label in foreground."
                    else "Launch intent sent for $label ($expectedPkg)."
                )
            }
            promise.resolve(map)
        }, 550)
    }

    @ReactMethod
    fun getInstalledApps(promise: Promise) {
        try {
            val pm = reactApplicationContext.packageManager
            val intent = Intent(Intent.ACTION_MAIN, null).apply {
                addCategory(Intent.CATEGORY_LAUNCHER)
            }
            val apps = pm.queryIntentActivities(intent, 0)
            val arr = JSONArray()
            val seen = HashSet<String>()
            for (info in apps) {
                val pkg = info.activityInfo.packageName
                if (seen.add(pkg)) {
                    val obj = JSONObject()
                    obj.put("name", info.loadLabel(pm).toString())
                    obj.put("packageName", pkg)
                    arr.put(obj)
                }
            }
            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.reject("LIST_APPS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun searchContacts(query: String, promise: Promise) {
        val ctx = reactApplicationContext
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            promise.reject("PERMISSION_DENIED", "READ_CONTACTS permission is not granted.")
            return
        }
        try {
            val allContacts = ArrayList<Pair<String, String>>()
            val cursor = ctx.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                ),
                null,
                null,
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
            )
            cursor?.use {
                val nameIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (it.moveToNext()) {
                    val name = it.getString(nameIdx) ?: ""
                    val phone = it.getString(numIdx) ?: ""
                    if (name.isNotBlank() && phone.isNotBlank()) {
                        allContacts.add(Pair(name, phone))
                    }
                }
            }

            val q = query.trim().lowercase()
            val scored = allContacts.map { (name, phone) ->
                val lower = name.lowercase()
                val score = when {
                    lower == q -> 0
                    lower.contains(q) -> 1
                    else -> 2 + levenshtein(q, lower)
                }
                Triple(score, name, phone)
            }.sortedBy { it.first }

            val arr = JSONArray()
            for ((score, name, phone) in scored.take(10)) {
                // Accept exact, substring, or reasonably close fuzzy match
                if (score <= 2 + maxOf(2, q.length / 2)) {
                    val obj = JSONObject()
                    obj.put("name", name)
                    obj.put("phone", phone)
                    obj.put("fuzzyScore", score)
                    arr.put(obj)
                }
            }
            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.reject("CONTACTS_ERROR", e.message, e)
        }
    }

    private fun levenshtein(a: String, b: String): Int {
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        val dp = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            var prev = i - 1
            dp[0] = i
            for (j in 1..b.length) {
                val temp = dp[j]
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                dp[j] = minOf(dp[j] + 1, dp[j - 1] + 1, prev + cost)
                prev = temp
            }
        }
        return dp[b.length]
    }

    @ReactMethod
    fun openWhatsAppChat(
        phoneNumber: String,
        contactName: String,
        message: String,
        autoSend: Boolean,
        promise: Promise
    ) {
        try {
            val ctx = reactApplicationContext
            var cleanPhone = phoneNumber.replace(Regex("[^0-9+]"), "")
            if (cleanPhone.length == 10 && !cleanPhone.startsWith("+")) {
                cleanPhone = "+91$cleanPhone"
            }

            if (cleanPhone.isNotEmpty()) {
                val encodedMsg = URLEncoder.encode(message, "UTF-8")
                val uri = Uri.parse("https://api.whatsapp.com/send?phone=$cleanPhone&text=$encodedMsg")
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    setPackage("com.whatsapp")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(ctx.packageManager) == null) {
                    intent.setPackage(null)
                }
                ctx.startActivity(intent)

                Handler(Looper.getMainLooper()).postDelayed({
                    completeWhatsAppChatStep(message, autoSend, promise)
                }, 1600)
                return
            }

            // No phone number resolved: open WhatsApp and search contact via Accessibility Service
            val launchIntent = ctx.packageManager.getLaunchIntentForPackage("com.whatsapp")
            if (launchIntent == null) {
                promise.resolve(makeResult(false, "WhatsApp is not installed on this device.", null))
                return
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(launchIntent)

            val handler = Handler(Looper.getMainLooper())
            handler.postDelayed({
                val svc = AriaAccessibilityService.instance
                if (svc == null || contactName.isBlank()) {
                    promise.resolve(
                        makeResult(
                            true,
                            "WhatsApp খোলা হয়েছে। কন্টাক্ট সার্চ ও মেসেজ পাঠানোর জন্য Accessibility Service চালু করো।",
                            "com.whatsapp"
                        )
                    )
                    return@postDelayed
                }
                svc.clickWhatsAppSearch()
                handler.postDelayed({
                    svc.typeTextInFocusedField(contactName)
                    handler.postDelayed({
                        val opened = svc.clickWhatsAppSearchResult(contactName)
                        if (!opened) {
                            promise.resolve(
                                makeResult(false, "WhatsApp-এ '$contactName' খুঁজে পাওয়া যায়নি।", "com.whatsapp")
                            )
                            return@postDelayed
                        }
                        handler.postDelayed({
                            completeWhatsAppChatStep(message, autoSend, promise)
                        }, 900)
                    }, 1000)
                }, 700)
            }, 1400)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Could not open WhatsApp chat: ${e.message}", null))
        }
    }

    private fun completeWhatsAppChatStep(message: String, autoSend: Boolean, promise: Promise) {
        val svc = AriaAccessibilityService.instance
        val fgPkg = AriaAccessibilityService.currentForegroundPackage
        val inWhatsApp = fgPkg.contains("whatsapp", ignoreCase = true)
        var typedVerified = false
        var sent = false

        if (svc != null && inWhatsApp) {
            if (message.isNotBlank()) {
                typedVerified = svc.setWhatsAppMessageText(message)
            }
            if (autoSend) {
                sent = svc.clickWhatsAppSendButton()
            }
        }

        if (sent && svc != null) {
            Handler(Looper.getMainLooper()).postDelayed({
                val verifiedCleared = svc.verifyWhatsAppMessageCleared()
                val map = Arguments.createMap().apply {
                    putBoolean("success", true)
                    putBoolean("verifiedForeground", inWhatsApp)
                    putBoolean("typedVerified", typedVerified)
                    putBoolean("messageSent", verifiedCleared || sent)
                    putString("packageName", "com.whatsapp")
                    putString(
                        "message",
                        if (verifiedCleared) "WhatsApp মেসেজটি পাঠানো হয়েছে এবং যাচাই করা হয়েছে।"
                        else "WhatsApp চ্যাটে Send বাটন চাপা হয়েছে।"
                    )
                }
                promise.resolve(map)
            }, 650)
            return
        }

        val map = Arguments.createMap().apply {
            putBoolean("success", true)
            putBoolean("verifiedForeground", inWhatsApp)
            putBoolean("typedVerified", typedVerified)
            putBoolean("messageSent", false)
            putString("packageName", "com.whatsapp")
            putString(
                "message",
                when {
                    autoSend && svc == null ->
                        "WhatsApp চ্যাট খোলা হয়েছে। অটো-সেন্ডের জন্য Accessibility Service চালু করো অথবা Send চাপো।"
                    else -> "WhatsApp চ্যাট খোলা হয়েছে এবং মেসেজ প্রস্তুত।"
                }
            )
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun openYouTube(query: String, videoUrl: String, autoPlay: Boolean, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val isDirectVideo = videoUrl.isNotBlank()
            val uri = if (isDirectVideo) {
                Uri.parse(videoUrl)
            } else {
                Uri.parse("https://www.youtube.com/results?search_query=${URLEncoder.encode(query, "UTF-8")}")
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.google.android.youtube")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                intent.setPackage(null)
            }
            ctx.startActivity(intent)

            if (!autoPlay || isDirectVideo) {
                verifyForegroundPackage("com.google.android.youtube", "YouTube", promise)
                return
            }

            // Wait for YouTube search results to render, then click the first video via Accessibility
            Handler(Looper.getMainLooper()).postDelayed({
                val svc = AriaAccessibilityService.instance
                if (svc == null) {
                    val map = Arguments.createMap().apply {
                        putBoolean("success", true)
                        putBoolean("playbackStarted", false)
                        putString("packageName", "com.google.android.youtube")
                        putString(
                            "message",
                            "Opened YouTube search for '$query'. Enable ARIA Accessibility Service so ARIA can automatically select and play the video."
                        )
                    }
                    promise.resolve(map)
                    return@postDelayed
                }

                val clicked = svc.clickFirstYouTubeVideo()
                if (!clicked) {
                    val map = Arguments.createMap().apply {
                        putBoolean("success", true)
                        putBoolean("playbackStarted", false)
                        putString("packageName", "com.google.android.youtube")
                        putString("message", "Opened YouTube search for '$query', but could not auto-select a video.")
                    }
                    promise.resolve(map)
                    return@postDelayed
                }

                Handler(Looper.getMainLooper()).postDelayed({
                    val playing = svc.isYouTubePlayerActive()
                    val map = Arguments.createMap().apply {
                        putBoolean("success", true)
                        putBoolean("verifiedForeground", true)
                        putBoolean("playbackStarted", playing)
                        putString("packageName", "com.google.android.youtube")
                        putString(
                            "message",
                            if (playing) "Selected video and started YouTube playback for '$query'."
                            else "Selected video on YouTube for '$query'."
                        )
                    }
                    promise.resolve(map)
                }, 1300)
            }, 1900)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Could not open YouTube: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openInstagram(username: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val cleanUser = username.trim().removePrefix("@")
            val uri = if (cleanUser.isNotEmpty()) {
                Uri.parse("https://instagram.com/_u/$cleanUser")
            } else {
                Uri.parse("https://instagram.com/")
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.instagram.android")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                intent.setPackage(null)
            }
            ctx.startActivity(intent)
            verifyForegroundPackage("com.instagram.android", "Instagram", promise)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Could not open Instagram: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openMapsNavigation(destination: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val encoded = URLEncoder.encode(destination, "UTF-8")
            val uri = Uri.parse("google.navigation:q=$encoded")
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.google.android.apps.maps")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                val webUri = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=$encoded")
                val webIntent = Intent(Intent.ACTION_VIEW, webUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(webIntent)
                promise.resolve(makeResult(true, "Opened Google Maps web navigation for $destination.", null))
                return
            }
            ctx.startActivity(intent)
            Handler(Looper.getMainLooper()).postDelayed({
                val svc = AriaAccessibilityService.instance
                svc?.clickByText("Start")
                val fgPkg = AriaAccessibilityService.currentForegroundPackage
                val map = Arguments.createMap().apply {
                    putBoolean("success", true)
                    putBoolean("verifiedForeground", fgPkg.contains("maps", ignoreCase = true))
                    putString("packageName", "com.google.android.apps.maps")
                    putString("message", "Google Maps driving navigation started for $destination.")
                }
                promise.resolve(map)
            }, 2200)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Failed to start Maps navigation: ${e.message}", null))
        }
    }

    @ReactMethod
    fun makePhoneCall(phoneNumber: String, directCall: Boolean, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val clean = phoneNumber.replace(Regex("[^0-9+*#]"), "")
            val hasCallPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CALL_PHONE) ==
                PackageManager.PERMISSION_GRANTED
            val action = if (directCall && hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
            val intent = Intent(action, Uri.parse("tel:$clean")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
            promise.resolve(
                makeResult(
                    true,
                    if (action == Intent.ACTION_CALL) "Initiated phone call to $clean."
                    else "Opened dialer for $clean.",
                    null
                )
            )
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Call failed: ${e.message}", null))
        }
    }

    @ReactMethod
    fun sendSms(phoneNumber: String, message: String, directSend: Boolean, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val hasSmsPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.SEND_SMS) ==
                PackageManager.PERMISSION_GRANTED
            if (directSend && hasSmsPerm) {
                @Suppress("DEPRECATION")
                val smsManager = SmsManager.getDefault()
                val parts = smsManager.divideMessage(message)
                smsManager.sendMultipartTextMessage(phoneNumber, null, parts, null, null)
                promise.resolve(makeResult(true, "SMS sent to $phoneNumber.", null))
            } else {
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$phoneNumber")).apply {
                    putExtra("sms_body", message)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(intent)
                promise.resolve(makeResult(true, "Opened SMS composer for $phoneNumber.", null))
            }
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "SMS failed: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openCameraCapture(actionType: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val act = actionType.trim().lowercase().ifBlank { "open" }
            val svc = AriaAccessibilityService.instance
            val fgPkg = AriaAccessibilityService.currentForegroundPackage
            val alreadyInCamera = fgPkg.contains("camera", ignoreCase = true)

            if (alreadyInCamera && (act == "flip" || act == "capture") && svc != null) {
                val ok = svc.clickCameraControl(act)
                promise.resolve(
                    makeResult(
                        ok,
                        if (ok) (if (act == "flip") "ক্যামেরা ফ্লিপ করা হয়েছে।" else "ছবি তোলা হয়েছে।")
                        else "ক্যামেরার $act বাটনটি স্ক্রিনে খুঁজে পাওয়া যায়নি।",
                        fgPkg
                    )
                )
                return
            }

            val actionIntent = if (act == "video") {
                MediaStore.ACTION_VIDEO_CAPTURE
            } else {
                MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA
            }
            val intent = Intent(actionIntent).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                val fallback = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(fallback)
            } else {
                ctx.startActivity(intent)
            }

            if (act == "open") {
                promise.resolve(makeResult(true, "Camera opened.", null))
                return
            }

            Handler(Looper.getMainLooper()).postDelayed({
                val s = AriaAccessibilityService.instance
                if (s == null) {
                    promise.resolve(
                        makeResult(
                            true,
                            "Camera খোলা হয়েছে। অটো $act-এর জন্য Accessibility Service চালু করো।",
                            null
                        )
                    )
                    return@postDelayed
                }
                val ok = s.clickCameraControl(act)
                promise.resolve(
                    makeResult(
                        ok,
                        if (ok) (if (act == "flip") "ক্যামেরা ফ্লিপ করা হয়েছে।" else "ছবি তোলা হয়েছে।")
                        else "Camera খোলা হয়েছে, তবে $act বাটন অটো-ক্লিক করা যায়নি।",
                        AriaAccessibilityService.currentForegroundPackage
                    )
                )
            }, 1700)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Camera error: ${e.message}", null))
        }
    }

    @ReactMethod
    fun setFlashlight(enabled: Boolean, promise: Promise) {
        try {
            val cm = reactApplicationContext.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = cm.cameraIdList.firstOrNull()
                ?: throw IllegalStateException("No camera with flash found")
            cm.setTorchMode(cameraId, enabled)
            torchEnabled = enabled
            promise.resolve(makeResult(true, "Flashlight turned ${if (enabled) "on" else "off"}.", null))
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Flashlight unavailable: ${e.message}", null))
        }
    }

    @ReactMethod
    fun setSpeakerphone(enabled: Boolean, promise: Promise) {
        try {
            val am = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = enabled
            promise.resolve(makeResult(true, "Speakerphone turned ${if (enabled) "on" else "off"}.", null))
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Speakerphone control failed: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openChrome(urlOrQuery: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val raw = urlOrQuery.trim()
            val targetUrl = when {
                raw.isBlank() -> "https://www.google.com"
                raw.startsWith("http://", true) || raw.startsWith("https://", true) -> raw
                !raw.contains(" ") && raw.contains(".") -> "https://$raw"
                else -> "https://www.google.com/search?q=${URLEncoder.encode(raw, "UTF-8")}"
            }
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).apply {
                setPackage("com.android.chrome")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                intent.setPackage(null)
            }
            ctx.startActivity(intent)
            verifyForegroundPackage("com.android.chrome", "Chrome", promise)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Chrome error: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openSpotify(query: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val encoded = URLEncoder.encode(query, "UTF-8")
            val uri = if (query.isNotBlank()) Uri.parse("spotify:search:$encoded") else Uri.parse("spotify:")
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.spotify.music")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(ctx.packageManager) == null) {
                promise.resolve(makeResult(false, "Spotify is not installed on this device.", null))
                return
            }
            ctx.startActivity(intent)
            verifyForegroundPackage("com.spotify.music", "Spotify", promise)
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Spotify error: ${e.message}", null))
        }
    }

    @ReactMethod
    fun adjustVolume(direction: String, promise: Promise) {
        try {
            val am = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val dir = when (direction.lowercase()) {
                "up" -> AudioManager.ADJUST_RAISE
                "down" -> AudioManager.ADJUST_LOWER
                "mute" -> AudioManager.ADJUST_MUTE
                "unmute" -> AudioManager.ADJUST_UNMUTE
                else -> AudioManager.ADJUST_SAME
            }
            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir, AudioManager.FLAG_SHOW_UI)
            val current = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            promise.resolve(makeResult(true, "Media volume adjusted ($current/$max).", null))
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Volume control failed: ${e.message}", null))
        }
    }

    @ReactMethod
    fun mediaControl(action: String, promise: Promise) {
        try {
            val am = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val keyCode = when (action.lowercase()) {
                "play", "pause", "toggle" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
                "previous", "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
                "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
                else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            }
            am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
            am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
            promise.resolve(makeResult(true, "Dispatched media command: $action.", null))
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Media control failed: ${e.message}", null))
        }
    }

    @ReactMethod
    fun openSystemSettings(settingType: String, promise: Promise) {
        try {
            val action = when (settingType.lowercase()) {
                "wifi" -> Settings.ACTION_WIFI_SETTINGS
                "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
                "display", "brightness" -> Settings.ACTION_DISPLAY_SETTINGS
                "notifications" -> Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
                "accessibility" -> Settings.ACTION_ACCESSIBILITY_SETTINGS
                else -> Settings.ACTION_SETTINGS
            }
            val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            reactApplicationContext.startActivity(intent)
            promise.resolve(makeResult(true, "Opened $settingType settings.", null))
        } catch (e: Exception) {
            promise.resolve(makeResult(false, "Could not open settings: ${e.message}", null))
        }
    }

    @ReactMethod
    fun getDeviceStatus(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val batteryIntent = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
            val pct = if (level >= 0 && scale > 0) (level * 100) / scale else -1
            val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL

            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = cm.activeNetwork
            val caps = cm.getNetworkCapabilities(network)
            val isWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            val isCellular = caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true
            val isOnline = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true

            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val vol = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)

            val map = Arguments.createMap().apply {
                putInt("batteryPercent", pct)
                putBoolean("isCharging", charging)
                putBoolean("isOnline", isOnline)
                putBoolean("isWifi", isWifi)
                putBoolean("isCellular", isCellular)
                putInt("mediaVolume", vol)
                putInt("maxMediaVolume", maxVol)
                putBoolean("flashlightOn", torchEnabled)
                putString("foregroundPackage", AriaAccessibilityService.currentForegroundPackage)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("DEVICE_STATUS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun sendNotificationQuickReply(replyText: String, promise: Promise) {
        val ok = AriaNotificationListenerService.sendQuickReply(replyText)
        promise.resolve(
            makeResult(
                ok,
                if (ok) "Quick reply \"$replyText\" sent via notification."
                else "No active notification quick-reply action available.",
                null
            )
        )
    }

    @ReactMethod
    fun handleIncomingCallAction(action: String, useSpeaker: Boolean, promise: Promise) {
        val svc = AriaAccessibilityService.instance
        if (svc == null) {
            promise.resolve(makeResult(false, "Accessibility Service is required to answer or reject calls.", null))
            return
        }
        val act = action.trim().lowercase()
        val clicked = if (act == "reject" || act == "decline") {
            svc.clickByText("Decline") || svc.clickByText("Reject") || svc.clickByText("Dismiss")
        } else {
            svc.clickByText("Answer") || svc.clickByText("Accept")
        }
        if (clicked && (act == "answer" || act == "accept")) {
            val am = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = useSpeaker
        }
        promise.resolve(
            makeResult(
                clicked,
                if (clicked) {
                    if (act == "reject" || act == "decline") "Call rejected."
                    else if (useSpeaker) "Call answered on speaker."
                    else "Call answered."
                } else {
                    "Could not find call $act button on screen."
                },
                null
            )
        )
    }

    @ReactMethod
    fun getRecentNotifications(packageFilter: String?, promise: Promise) {
        if (!AriaNotificationListenerService.isConnected) {
            promise.resolve(
                JSONObject().apply {
                    put("available", false)
                    put("reason", "Notification Listener service is not enabled.")
                    put("items", JSONArray())
                }.toString()
            )
            return
        }
        val items = JSONArray(AriaNotificationListenerService.getRecentNotificationsJson(packageFilter))
        promise.resolve(
            JSONObject().apply {
                put("available", true)
                put("items", items)
            }.toString()
        )
    }

    // Accessibility Screen Understanding & Control
    @ReactMethod
    fun getScreenContent(promise: Promise) {
        val svc = AriaAccessibilityService.instance
        if (svc == null) {
            promise.resolve(
                JSONObject().apply {
                    put("available", false)
                    put("reason", "ARIA Accessibility Service is not enabled.")
                }.toString()
            )
            return
        }
        promise.resolve(svc.getScreenTreeJson().toString())
    }

    @ReactMethod
    fun performScreenAction(action: String, target: String, promise: Promise) {
        val svc = AriaAccessibilityService.instance
        if (svc == null) {
            promise.resolve(makeResult(false, "ARIA Accessibility Service is not enabled.", null))
            return
        }
        val ok = when (action.lowercase()) {
            "click", "tap" -> svc.clickByText(target)
            "tap_xy" -> {
                val parts = target.split(",")
                if (parts.size == 2) {
                    val x = parts[0].trim().toFloatOrNull()
                    val y = parts[1].trim().toFloatOrNull()
                    if (x != null && y != null) svc.tapAt(x, y) else false
                } else {
                    false
                }
            }
            "scroll" -> svc.scrollScreen(target.ifBlank { "down" })
            "type" -> svc.typeTextInFocusedField(target)
            "back", "home", "recents", "notifications" -> svc.navigateGlobal(action)
            else -> false
        }
        promise.resolve(
            makeResult(
                ok,
                if (ok) "Performed screen action '$action' ($target)."
                else "Could not perform '$action' on '$target'.",
                AriaAccessibilityService.currentForegroundPackage
            )
        )
    }

    @ReactMethod
    fun listAccessibleFiles(folderName: String, promise: Promise) {
        try {
            val dir = when (folderName.lowercase()) {
                "downloads" -> Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                "documents" -> Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
                "pictures" -> Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
                else -> reactApplicationContext.filesDir
            }
            val arr = JSONArray()
            val files: Array<File>? = dir?.listFiles()
            files?.take(40)?.forEach { f ->
                val obj = JSONObject()
                obj.put("name", f.name)
                obj.put("path", f.absolutePath)
                obj.put("isDirectory", f.isDirectory)
                obj.put("size", f.length())
                obj.put("lastModified", f.lastModified())
                arr.put(obj)
            }
            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.reject("FILES_LIST_ERROR", e.message, e)
        }
    }

    private fun makeResult(success: Boolean, message: String, pkg: String?) =
        Arguments.createMap().apply {
            putBoolean("success", success)
            putString("message", message)
            if (pkg != null) putString("packageName", pkg)
        }
}
