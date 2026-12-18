package com.ariaapp

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.text.TextUtils
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class AriaPermissionModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaPermission"

    @ReactMethod
    fun getAllPermissionStatuses(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val map = Arguments.createMap()

            map.putBoolean("microphone", hasPerm(ctx, Manifest.permission.RECORD_AUDIO))
            map.putBoolean("camera", hasPerm(ctx, Manifest.permission.CAMERA))
            map.putBoolean("contacts", hasPerm(ctx, Manifest.permission.READ_CONTACTS))
            map.putBoolean("callPhone", hasPerm(ctx, Manifest.permission.CALL_PHONE))
            map.putBoolean("readPhoneState", hasPerm(ctx, Manifest.permission.READ_PHONE_STATE))
            map.putBoolean("sendSms", hasPerm(ctx, Manifest.permission.SEND_SMS))
            map.putBoolean("readSms", hasPerm(ctx, Manifest.permission.READ_SMS))
            map.putBoolean("location", hasPerm(ctx, Manifest.permission.ACCESS_FINE_LOCATION))

            val postNotif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                hasPerm(ctx, Manifest.permission.POST_NOTIFICATIONS)
            } else {
                true
            }
            map.putBoolean("postNotifications", postNotif)

            val mediaGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                hasPerm(ctx, Manifest.permission.READ_MEDIA_IMAGES)
            } else {
                hasPerm(ctx, Manifest.permission.READ_EXTERNAL_STORAGE)
            }
            map.putBoolean("mediaFiles", mediaGranted)

            val bluetoothGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                hasPerm(ctx, Manifest.permission.BLUETOOTH_CONNECT)
            } else {
                true
            }
            map.putBoolean("bluetooth", bluetoothGranted)

            // Special manual permissions & services
            map.putBoolean("overlay", Settings.canDrawOverlays(ctx))
            map.putBoolean("accessibility", isAccessibilityEnabled(ctx))
            map.putBoolean("notificationListener", isNotificationListenerEnabled(ctx))
            map.putBoolean("batteryOptimizationIgnored", isIgnoringBatteryOptimizations(ctx))
            map.putBoolean("foregroundService", true)
            map.putBoolean("speechRecognition", android.speech.SpeechRecognizer.isRecognitionAvailable(ctx))

            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("PERM_CHECK_ERROR", e.message, e)
        }
    }

    private fun hasPerm(ctx: Context, perm: String): Boolean {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun isAccessibilityEnabled(ctx: Context): Boolean {
        if (AriaAccessibilityService.instance != null) return true
        val expectedComponent = ComponentName(ctx, AriaAccessibilityService::class.java)
        val enabledServices = Settings.Secure.getString(
            ctx.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val splitter = TextUtils.SimpleStringSplitter(':')
        splitter.setString(enabledServices)
        while (splitter.hasNext()) {
            val componentStr = splitter.next()
            val enabledComponent = ComponentName.unflattenFromString(componentStr)
            if (enabledComponent != null && enabledComponent == expectedComponent) {
                return true
            }
        }
        return false
    }

    private fun isNotificationListenerEnabled(ctx: Context): Boolean {
        return NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName)
    }

    private fun isIgnoringBatteryOptimizations(ctx: Context): Boolean {
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    @ReactMethod
    fun openOverlaySettings(promise: Promise) {
        launchSettingsIntent(
            Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${reactApplicationContext.packageName}")
            ),
            promise
        )
    }

    @ReactMethod
    fun openAccessibilitySettings(promise: Promise) {
        launchSettingsIntent(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), promise)
    }

    @ReactMethod
    fun openNotificationListenerSettings(promise: Promise) {
        launchSettingsIntent(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS), promise)
    }

    @ReactMethod
    fun openBatteryOptimizationSettings(promise: Promise) {
        try {
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${reactApplicationContext.packageName}")
            )
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            launchSettingsIntent(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), promise)
        }
    }

    @ReactMethod
    fun openAppDetailsSettings(promise: Promise) {
        launchSettingsIntent(
            Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${reactApplicationContext.packageName}")
            ),
            promise
        )
    }

    private fun launchSettingsIntent(intent: Intent, promise: Promise) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SETTINGS_LAUNCH_ERROR", e.message, e)
        }
    }
}
