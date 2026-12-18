package com.ariaapp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class AriaBackgroundModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaBackground"

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            intent ?: return
            if (intent.action == AriaEdgeLightingService.ACTION_BROADCAST_STATE) {
                val map = Arguments.createMap().apply {
                    putString("state", AriaEdgeLightingService.serviceState)
                    putBoolean("isRunning", AriaEdgeLightingService.isRunning)
                    putBoolean("isEdgeLightingVisible", AriaEdgeLightingService.isEdgeLightingVisible)
                    putBoolean("wakeWordActive", AriaEdgeLightingService.wakeWordActive)
                    putString("lastError", AriaEdgeLightingService.lastError)
                    putBoolean("overlayPermitted", Settings.canDrawOverlays(reactApplicationContext))
                }
                if (reactApplicationContext.hasActiveReactInstance()) {
                    reactApplicationContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("AriaBackgroundStateChanged", map)
                }
            } else if (intent.action == "com.ariaapp.WAKE_WORD_DETECTED") {
                val map = Arguments.createMap().apply {
                    putString("transcript", intent.getStringExtra("transcript") ?: "aria")
                }
                if (reactApplicationContext.hasActiveReactInstance()) {
                    reactApplicationContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("AriaWakeWordDetected", map)
                }
            }
        }
    }

    init {
        val filter = IntentFilter().apply {
            addAction(AriaEdgeLightingService.ACTION_BROADCAST_STATE)
            addAction("com.ariaapp.WAKE_WORD_DETECTED")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            reactContext.registerReceiver(stateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            reactContext.registerReceiver(stateReceiver, filter)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    @ReactMethod
    fun startBackgroundMode(edgeEnabled: Boolean, intensity: Double, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val intent = Intent(ctx, AriaEdgeLightingService::class.java).apply {
                action = AriaEdgeLightingService.ACTION_START
                putExtra(AriaEdgeLightingService.EXTRA_EDGE_ENABLED, edgeEnabled)
                putExtra(AriaEdgeLightingService.EXTRA_INTENSITY, intensity.toFloat())
                putExtra(AriaEdgeLightingService.EXTRA_WAKE_WORD, true)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
            val res = Arguments.createMap().apply {
                putBoolean("started", true)
                putString("state", AriaEdgeLightingService.serviceState)
                putBoolean("overlayPermitted", Settings.canDrawOverlays(ctx))
            }
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("BG_START_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopBackgroundMode(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val intent = Intent(ctx, AriaEdgeLightingService::class.java).apply {
                action = AriaEdgeLightingService.ACTION_STOP
            }
            ctx.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BG_STOP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun updateEdgeLighting(edgeEnabled: Boolean, intensity: Double, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            if (!AriaEdgeLightingService.isRunning) {
                promise.resolve(false)
                return
            }
            val intent = Intent(ctx, AriaEdgeLightingService::class.java).apply {
                action = AriaEdgeLightingService.ACTION_UPDATE_EDGE
                putExtra(AriaEdgeLightingService.EXTRA_EDGE_ENABLED, edgeEnabled)
                putExtra(AriaEdgeLightingService.EXTRA_INTENSITY, intensity.toFloat())
            }
            ctx.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("EDGE_UPDATE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun updateFloatingTasks(planJson: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            if (!AriaEdgeLightingService.isRunning) {
                promise.resolve(false)
                return
            }
            val intent = Intent(ctx, AriaEdgeLightingService::class.java).apply {
                action = AriaEdgeLightingService.ACTION_UPDATE_TASKS
                putExtra(AriaEdgeLightingService.EXTRA_TASKS_JSON, planJson)
            }
            ctx.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun minimizeAppToBackground(promise: Promise) {
        try {
            val act = currentActivity
            if (act != null) {
                act.moveTaskToBack(true)
                promise.resolve(true)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        val map = Arguments.createMap().apply {
            putString("state", AriaEdgeLightingService.serviceState)
            putBoolean("isRunning", AriaEdgeLightingService.isRunning)
            putBoolean("isEdgeLightingVisible", AriaEdgeLightingService.isEdgeLightingVisible)
            putBoolean("wakeWordActive", AriaEdgeLightingService.wakeWordActive)
            putString("lastError", AriaEdgeLightingService.lastError)
            putBoolean("overlayPermitted", Settings.canDrawOverlays(reactApplicationContext))
        }
        promise.resolve(map)
    }

    override fun invalidate() {
        try {
            reactApplicationContext.unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
        super.invalidate()
    }
}
