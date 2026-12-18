package com.ariaapp

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class AriaEdgeLightingService : Service() {

    companion object {
        const val CHANNEL_ID = "aria_background_channel"
        const val NOTIFICATION_ID = 7701
        const val ACTION_START = "com.ariaapp.ACTION_START_BACKGROUND"
        const val ACTION_STOP = "com.ariaapp.ACTION_STOP_BACKGROUND"
        const val ACTION_UPDATE_EDGE = "com.ariaapp.ACTION_UPDATE_EDGE"
        const val ACTION_UPDATE_TASKS = "com.ariaapp.ACTION_UPDATE_TASKS"
        const val ACTION_BROADCAST_STATE = "com.ariaapp.BACKGROUND_STATE_CHANGED"

        const val EXTRA_EDGE_ENABLED = "edge_enabled"
        const val EXTRA_INTENSITY = "intensity"
        const val EXTRA_WAKE_WORD = "wake_word_enabled"
        const val EXTRA_TASKS_JSON = "tasks_json"

        @Volatile
        var serviceState: String = "STOPPED" // STOPPED, STARTING, RUNNING, PAUSED, STOPPING, ERROR
            private set

        @Volatile
        var lastError: String = ""
            private set

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var isEdgeLightingVisible: Boolean = false
            private set

        @Volatile
        var wakeWordActive: Boolean = false
            private set
    }

    private var windowManager: WindowManager? = null
    private var edgeView: EdgeLightingView? = null
    private var floatingPanel: FloatingTaskPanelView? = null
    private var edgeEnabled: Boolean = true
    private var intensity: Float = 1.0f
    private var wakeWordEnabled: Boolean = true

    private val mainHandler = Handler(Looper.getMainLooper())
    private val vadLock = Any()
    private var wakeRecognizer: SpeechRecognizer? = null
    private var vadAudioRecord: AudioRecord? = null
    private var vadThread: Thread? = null
    @Volatile
    private var vadListening: Boolean = false
    private val wakeKeywords = listOf(
        "hello aria", "hi aria", "hey aria",
        "hello ariya", "hi ariya", "hey ariya",
        "হ্যালো আরিয়া", "হাই আরিয়া", "হে আরিয়া",
        "aria", "ariya", "আরিয়া"
    )

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                shutdownServiceSafely()
                return START_NOT_STICKY
            }
            ACTION_UPDATE_EDGE -> {
                edgeEnabled = intent.getBooleanExtra(EXTRA_EDGE_ENABLED, edgeEnabled)
                intensity = intent.getFloatExtra(EXTRA_INTENSITY, intensity)
                if (isRunning && edgeEnabled) {
                    showEdgeOverlay()
                    edgeView?.setIntensity(intensity)
                } else {
                    removeEdgeOverlay()
                }
                notifyStateChanged()
                return START_STICKY
            }
            ACTION_UPDATE_TASKS -> {
                val json = intent.getStringExtra(EXTRA_TASKS_JSON) ?: return START_STICKY
                mainHandler.post {
                    floatingPanel?.updateFromJson(json)
                }
                return START_STICKY
            }
            else -> {
                serviceState = "STARTING"
                lastError = ""
                notifyStateChanged()

                edgeEnabled = intent?.getBooleanExtra(EXTRA_EDGE_ENABLED, true) ?: true
                intensity = intent?.getFloatExtra(EXTRA_INTENSITY, 1.0f) ?: 1.0f
                wakeWordEnabled = intent?.getBooleanExtra(EXTRA_WAKE_WORD, true) ?: true

                val hasMic = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED

                try {
                    val notification = buildNotification()
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        if (!hasMic) {
                            serviceState = "ERROR"
                            lastError = "Microphone permission is required for Android 14+ Background Voice Service."
                            isRunning = false
                            notifyStateChanged()
                            stopSelf()
                            return START_NOT_STICKY
                        }
                        startForeground(
                            NOTIFICATION_ID,
                            notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        )
                    } else {
                        startForeground(NOTIFICATION_ID, notification)
                    }

                    isRunning = true
                    serviceState = "RUNNING"

                    if (edgeEnabled) {
                        showEdgeOverlay()
                    } else {
                        removeEdgeOverlay()
                    }
                    showFloatingPanel()

                    if (wakeWordEnabled && hasMic) {
                        startWakeWordLoop()
                    }
                    notifyStateChanged()
                    return START_STICKY
                } catch (e: SecurityException) {
                    serviceState = "ERROR"
                    lastError = "Background service blocked by Android security policy: ${e.message}"
                    isRunning = false
                    removeEdgeOverlay()
                    removeFloatingPanel()
                    notifyStateChanged()
                    stopSelf()
                    return START_NOT_STICKY
                } catch (e: Exception) {
                    serviceState = "ERROR"
                    lastError = e.message ?: "Failed to start Background Service"
                    isRunning = false
                    removeEdgeOverlay()
                    removeFloatingPanel()
                    notifyStateChanged()
                    stopSelf()
                    return START_NOT_STICKY
                }
            }
        }
    }

    private fun shutdownServiceSafely() {
        serviceState = "STOPPING"
        notifyStateChanged()
        stopWakeWordLoop()
        removeEdgeOverlay()
        removeFloatingPanel()
        isRunning = false
        serviceState = "STOPPED"
        lastError = ""
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
            val nm = getSystemService(NotificationManager::class.java)
            nm?.cancel(NOTIFICATION_ID)
        } catch (_: Exception) {
        }
        notifyStateChanged()
        stopSelf()
    }

    private fun startWakeWordLoop() {
        if (!isRunning || !wakeWordEnabled || vadListening) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            wakeWordActive = false
            return
        }
        vadListening = true
        wakeWordActive = true
        vadThread = Thread {
            val sampleRate = 16000
            val minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val bufSize = maxOf(minBuf * 2, 4096)
            val recorder = try {
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufSize
                )
            } catch (_: Exception) {
                null
            }
            if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
                vadListening = false
                wakeWordActive = false
                return@Thread
            }
            vadAudioRecord = recorder
            val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            val buffer = ByteArray(2048)
            var speechFrames = 0
            try {
                recorder.startRecording()
                while (vadListening && isRunning && wakeWordEnabled) {
                    val read = recorder.read(buffer, 0, buffer.size)
                    if (read > 0) {
                        if (audioManager?.isMusicActive == true) {
                            speechFrames = 0
                            continue
                        }
                        var sum = 0.0
                        var i = 0
                        while (i + 1 < read) {
                            val sample = ((buffer[i + 1].toInt() shl 8) or (buffer[i].toInt() and 0xFF)).toShort()
                            sum += sample * sample
                            i += 2
                        }
                        val rms = kotlin.math.sqrt(sum / (read / 2)) / 32768.0
                        if (rms > 0.22) {
                            speechFrames++
                            if (speechFrames >= 10) {
                                // Sustained close-range speech detected — run one STT check for wake word
                                speechFrames = 0
                                stopVadRecorderOnly()
                                runSingleWakeWordCheck()
                                return@Thread
                            }
                        } else {
                            speechFrames = 0
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                stopVadRecorderOnly()
            }
        }.apply { start() }
    }

    private fun stopVadRecorderOnly() {
        vadListening = false
        synchronized(vadLock) {
            try {
                vadAudioRecord?.stop()
            } catch (_: Exception) {
            }
            try {
                vadAudioRecord?.release()
            } catch (_: Exception) {
            }
            vadAudioRecord = null
        }
    }

    private fun runSingleWakeWordCheck() {
        mainHandler.post {
            if (!isRunning || !wakeWordEnabled) return@post
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                mainHandler.postDelayed({ startWakeWordLoop() }, 1500)
                return@post
            }
            try {
                wakeRecognizer?.destroy()
                wakeRecognizer = SpeechRecognizer.createSpeechRecognizer(this)
                wakeRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) {
                        if (isRunning && wakeWordEnabled) {
                            mainHandler.postDelayed({ startWakeWordLoop() }, 8000)
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull()?.lowercase() ?: ""
                        if (wakeKeywords.any { text.contains(it) }) {
                            handleWakeWordDetected(text)
                            if (isRunning && wakeWordEnabled) {
                                mainHandler.postDelayed({ startWakeWordLoop() }, 6000)
                            }
                        } else if (isRunning && wakeWordEnabled) {
                            mainHandler.postDelayed({ startWakeWordLoop() }, 8000)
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
                wakeRecognizer?.startListening(intent)
            } catch (_: Exception) {
                if (isRunning && wakeWordEnabled) {
                    mainHandler.postDelayed({ startWakeWordLoop() }, 1500)
                }
            }
        }
    }

    private fun handleWakeWordDetected(spokenText: String) {
        val wakeIntent = Intent("com.ariaapp.WAKE_WORD_DETECTED").apply {
            setPackage(packageName)
            putExtra("transcript", spokenText)
        }
        sendBroadcast(wakeIntent)
    }

    private fun stopWakeWordLoop() {
        wakeWordActive = false
        stopVadRecorderOnly()
        mainHandler.post {
            try {
                wakeRecognizer?.stopListening()
                wakeRecognizer?.destroy()
            } catch (_: Exception) {
            }
            wakeRecognizer = null
        }
    }

    private fun showEdgeOverlay() {
        if (!Settings.canDrawOverlays(this)) return
        if (edgeView != null) {
            edgeView?.setIntensity(intensity)
            return
        }
        val view = EdgeLightingView(this).apply {
            setIntensity(intensity)
        }
        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        try {
            windowManager?.addView(view, params)
            view.startAnimation()
            edgeView = view
            isEdgeLightingVisible = true
        } catch (_: Exception) {
            isEdgeLightingVisible = false
        }
    }

    private fun removeEdgeOverlay() {
        edgeView?.let { view ->
            try {
                view.stopAnimation()
                windowManager?.removeViewImmediate(view)
            } catch (_: Exception) {
            }
        }
        edgeView = null
        isEdgeLightingVisible = false
    }

    private fun showFloatingPanel() {
        if (!Settings.canDrawOverlays(this)) return
        if (floatingPanel != null) return

        val panel = FloatingTaskPanelView(
            this,
            onStopRequested = { shutdownServiceSafely() },
            onConfirmAction = { approved ->
                val confirmIntent = Intent("com.ariaapp.FLOATING_CONFIRM_RESULT").apply {
                    setPackage(packageName)
                    putExtra("approved", approved)
                }
                sendBroadcast(confirmIntent)
            }
        )
        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            (resources.displayMetrics.widthPixels * 0.72).toInt(),
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = 110
        }

        panel.windowParams = params
        panel.windowManager = windowManager
        try {
            windowManager?.addView(panel, params)
            floatingPanel = panel
        } catch (_: Exception) {
        }
    }

    private fun removeFloatingPanel() {
        floatingPanel?.let { panel ->
            try {
                windowManager?.removeViewImmediate(panel)
            } catch (_: Exception) {
            }
        }
        floatingPanel = null
    }

    private fun notifyStateChanged() {
        val intent = Intent(ACTION_BROADCAST_STATE).apply {
            setPackage(packageName)
            putExtra("state", serviceState)
            putExtra("isRunning", isRunning)
            putExtra("isEdgeLightingVisible", isEdgeLightingVisible)
            putExtra("wakeWordActive", wakeWordActive)
            putExtra("lastError", lastError)
        }
        sendBroadcast(intent)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "ARIA Background Assistant",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps ARIA wake-word voice and neon edge lighting active in Background Mode"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, AriaEdgeLightingService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("ARIA Background Mode Active")
            .setContentText("Say \"ARIA\" or tap Stop ARIA to disable")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(0, "Stop ARIA", stopPending)
            .build()
    }

    override fun onDestroy() {
        stopWakeWordLoop()
        removeEdgeOverlay()
        removeFloatingPanel()
        isRunning = false
        serviceState = "STOPPED"
        notifyStateChanged()
        super.onDestroy()
    }
}
