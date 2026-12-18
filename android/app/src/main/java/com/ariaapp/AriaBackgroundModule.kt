package com.ariaapp

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.sqrt

class AriaBackgroundModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaBackground"

    private val mainHandler = Handler(Looper.getMainLooper())
    private val vadLock = Any()
    private var fgVadRecord: AudioRecord? = null
    private var fgVadThread: Thread? = null
    private var fgRecognizer: SpeechRecognizer? = null
    @Volatile
    private var fgWakeRunning = false
    private val wakeKeywords = listOf(
        "hello aria", "hi aria", "hey aria",
        "hello ariya", "hi ariya", "hey ariya",
        "হ্যালো আরিয়া", "হাই আরিয়া", "হে আরিয়া",
        "aria", "ariya", "আরিয়া"
    )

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
            } else if (intent.action == "com.ariaapp.FLOATING_CONFIRM_RESULT") {
                val map = Arguments.createMap().apply {
                    putBoolean("approved", intent.getBooleanExtra("approved", false))
                }
                if (reactApplicationContext.hasActiveReactInstance()) {
                    reactApplicationContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("AriaFloatingConfirmResult", map)
                }
            } else if (intent.action == AriaNotificationListenerService.ACTION_INCOMING_MESSAGE) {
                val map = Arguments.createMap().apply {
                    putString("packageName", intent.getStringExtra("packageName") ?: "")
                    putString("title", intent.getStringExtra("title") ?: "")
                    putString("text", intent.getStringExtra("text") ?: "")
                    putBoolean("hasQuickReply", intent.getBooleanExtra("hasQuickReply", false))
                }
                if (reactApplicationContext.hasActiveReactInstance()) {
                    reactApplicationContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("AriaIncomingMessage", map)
                }
            } else if (intent.action == AriaNotificationListenerService.ACTION_INCOMING_CALL) {
                val map = Arguments.createMap().apply {
                    putString("packageName", intent.getStringExtra("packageName") ?: "")
                    putString("title", intent.getStringExtra("title") ?: "")
                    putString("text", intent.getStringExtra("text") ?: "")
                }
                if (reactApplicationContext.hasActiveReactInstance()) {
                    reactApplicationContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("AriaIncomingCall", map)
                }
            }
        }
    }

    init {
        val filter = IntentFilter().apply {
            addAction(AriaEdgeLightingService.ACTION_BROADCAST_STATE)
            addAction("com.ariaapp.WAKE_WORD_DETECTED")
            addAction("com.ariaapp.FLOATING_CONFIRM_RESULT")
            addAction(AriaNotificationListenerService.ACTION_INCOMING_MESSAGE)
            addAction(AriaNotificationListenerService.ACTION_INCOMING_CALL)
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
    fun startForegroundWakeWord(promise: Promise) {
        if (fgWakeRunning) {
            promise.resolve(true)
            return
        }
        if (ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            promise.resolve(false)
            return
        }
        fgWakeRunning = true
        startFgVadLoop()
        promise.resolve(true)
    }

    @ReactMethod
    fun stopForegroundWakeWord(promise: Promise) {
        stopFgWakeInternal()
        promise.resolve(true)
    }

    private fun stopFgWakeInternal() {
        fgWakeRunning = false
        stopFgVadOnly()
        mainHandler.post {
            try {
                fgRecognizer?.cancel()
                fgRecognizer?.destroy()
            } catch (_: Exception) {
            }
            fgRecognizer = null
        }
    }

    private fun stopFgVadOnly() {
        synchronized(vadLock) {
            try {
                fgVadRecord?.stop()
            } catch (_: Exception) {
            }
            try {
                fgVadRecord?.release()
            } catch (_: Exception) {
            }
            fgVadRecord = null
        }
    }

    private fun startFgVadLoop() {
        if (!fgWakeRunning) return
        fgVadThread = Thread {
            val sampleRate = 16000
            val minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val recorder = try {
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    maxOf(minBuf * 2, 4096)
                )
            } catch (_: Exception) {
                null
            }
            if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
                fgWakeRunning = false
                return@Thread
            }
            fgVadRecord = recorder
            val buffer = ByteArray(2048)
            var speechFrames = 0
            try {
                recorder.startRecording()
                while (fgWakeRunning) {
                    val read = recorder.read(buffer, 0, buffer.size)
                    if (read > 0) {
                        var sum = 0.0
                        var i = 0
                        while (i + 1 < read) {
                            val sample = ((buffer[i + 1].toInt() shl 8) or (buffer[i].toInt() and 0xFF)).toShort()
                            sum += sample * sample
                            i += 2
                        }
                        val rms = sqrt(sum / (read / 2)) / 32768.0
                        if (rms > 0.045) {
                            speechFrames++
                            if (speechFrames >= 3) {
                                speechFrames = 0
                                stopFgVadOnly()
                                runFgWakeWordCheck()
                                return@Thread
                            }
                        } else {
                            speechFrames = 0
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                stopFgVadOnly()
            }
        }.apply { start() }
    }

    private fun runFgWakeWordCheck() {
        mainHandler.post {
            if (!fgWakeRunning) return@post
            if (!SpeechRecognizer.isRecognitionAvailable(reactApplicationContext)) {
                fgWakeRunning = false
                return@post
            }
            try {
                fgRecognizer?.destroy()
                fgRecognizer = SpeechRecognizer.createSpeechRecognizer(reactApplicationContext)
                fgRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) {
                        if (fgWakeRunning) {
                            mainHandler.postDelayed({ startFgVadLoop() }, 1000)
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull()?.lowercase() ?: ""
                        if (wakeKeywords.any { text.contains(it) }) {
                            fgWakeRunning = false
                            mainHandler.post {
                                try {
                                    fgRecognizer?.destroy()
                                } catch (_: Exception) {
                                }
                                fgRecognizer = null
                            }
                            mainHandler.postDelayed({
                                if (reactApplicationContext.hasActiveReactInstance()) {
                                    val map = Arguments.createMap().apply {
                                        putString("transcript", text)
                                    }
                                    reactApplicationContext
                                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                                        .emit("AriaWakeWordDetected", map)
                                }
                            }, 250)
                        } else if (fgWakeRunning) {
                            mainHandler.postDelayed({ startFgVadLoop() }, 1000)
                        }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                }
                fgRecognizer?.startListening(intent)
            } catch (_: Exception) {
                if (fgWakeRunning) {
                    mainHandler.postDelayed({ startFgVadLoop() }, 1200)
                }
            }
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
        stopFgWakeInternal()
        try {
            reactApplicationContext.unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
        super.invalidate()
    }
}
