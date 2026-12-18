package com.ariaapp

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.sqrt

/**
 * Unified Voice Engine (VOICE_ARCHITECTURE.md):
 * - ONLY uses Google Gemini Neural Audio ("Aoede", 24kHz 16-bit PCM).
 * - Android TextToSpeech is completely disabled/removed so no robotic or system voice ever plays.
 * - Single-recording mutex and single-playback sequence guard prevent overlaps and freezes.
 */
class AriaLiveAudioModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaLiveAudio"

    private val client = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private var audioRecord: AudioRecord? = null
    private var audioTrack: AudioTrack? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null

    private val isRecording = AtomicBoolean(false)
    private val isSttActive = AtomicBoolean(false)
    private val isConnected = AtomicBoolean(false)
    private val isSetupComplete = AtomicBoolean(false)
    private val playbackSequence = AtomicLong(0)
    private var isBridgeMode = false
    private var captureThread: Thread? = null
    private val playbackExecutor = Executors.newSingleThreadExecutor()

    private var speechRecognizer: SpeechRecognizer? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    @ReactMethod
    fun connectLiveSession(
        apiKey: String,
        bridgeUrl: String,
        modelName: String,
        voiceName: String,
        systemInstruction: String,
        toolsJson: String,
        promise: Promise
    ) {
        if (ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            promise.reject("PERMISSION_DENIED", "RECORD_AUDIO permission is required.")
            return
        }

        disconnectInternal()
        stopAudioPlaybackInternal()

        val useBridge = bridgeUrl.isNotBlank()
        isBridgeMode = useBridge
        val targetUrl = if (useBridge) {
            bridgeUrl
        } else {
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"
        }

        initAudioTrack24k()
        val settled = AtomicBoolean(false)

        val timeoutRunnable = Runnable {
            if (settled.compareAndSet(false, true)) {
                disconnectInternal()
                promise.reject("LIVE_SETUP_TIMEOUT", "Gemini Live setup timed out.")
            }
        }
        mainHandler.postDelayed(timeoutRunnable, 8000)

        val request = Request.Builder().url(targetUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                isConnected.set(true)
                if (useBridge) {
                    isSetupComplete.set(true)
                    mainHandler.removeCallbacks(timeoutRunnable)
                    emitState("listening")
                    startMicCapture16k()
                    if (settled.compareAndSet(false, true)) {
                        mainHandler.post { promise.resolve(true) }
                    }
                } else {
                    isSetupComplete.set(false)
                    sendGeminiSetup(ws, modelName, voiceName, systemInstruction, toolsJson)
                }
            }

            override fun onMessage(ws: WebSocket, bytes: ByteString) {
                onMessage(ws, bytes.utf8())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (!useBridge && !isSetupComplete.get()) {
                    try {
                        val json = JSONObject(text)
                        if (json.has("setupComplete")) {
                            isSetupComplete.set(true)
                            mainHandler.removeCallbacks(timeoutRunnable)
                            emitState("listening")
                            startMicCapture16k()
                            if (settled.compareAndSet(false, true)) {
                                mainHandler.post { promise.resolve(true) }
                            }
                            return
                        }
                        if (json.has("error")) {
                            val errMsg = json.optJSONObject("error")?.optString("message") ?: "Live API setup error"
                            mainHandler.removeCallbacks(timeoutRunnable)
                            disconnectInternal()
                            if (settled.compareAndSet(false, true)) {
                                mainHandler.post { promise.reject("LIVE_API_ERROR", errMsg) }
                            }
                            return
                        }
                    } catch (_: Exception) {
                    }
                }
                handleIncomingMessage(text)
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                mainHandler.removeCallbacks(timeoutRunnable)
                isConnected.set(false)
                isSetupComplete.set(false)
                stopMicCapture()
                val msg = t.message ?: "WebSocket connection failed"
                emitEvent("AriaLiveError", Arguments.createMap().apply {
                    putString("message", msg)
                })
                emitState("still")
                if (settled.compareAndSet(false, true)) {
                    mainHandler.post { promise.reject("LIVE_CONNECT_ERROR", msg, t) }
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                mainHandler.removeCallbacks(timeoutRunnable)
                isConnected.set(false)
                isSetupComplete.set(false)
                stopMicCapture()
                emitState("still")
                if (settled.compareAndSet(false, true)) {
                    val err = if (reason.isNotBlank()) reason else "Live session closed ($code)"
                    mainHandler.post { promise.reject("LIVE_CLOSED", err) }
                } else if (code != 1000) {
                    emitEvent("AriaLiveError", Arguments.createMap().apply {
                        putString("message", reason.ifBlank { "Live session closed ($code)" })
                    })
                }
            }
        })
    }

    private fun sendGeminiSetup(
        ws: WebSocket,
        modelName: String,
        voiceName: String,
        systemInstruction: String,
        toolsJson: String
    ) {
        val modelId = if (modelName.startsWith("models/")) modelName else "models/$modelName"
        val setup = JSONObject().apply {
            put("model", modelId)
            put("generationConfig", JSONObject().apply {
                put("responseModalities", JSONArray().put("AUDIO"))
                put("speechConfig", JSONObject().apply {
                    put("voiceConfig", JSONObject().apply {
                        put("prebuiltVoiceConfig", JSONObject().apply {
                            put("voiceName", voiceName.ifBlank { "Aoede" })
                        })
                    })
                })
            })
            if (systemInstruction.isNotBlank()) {
                put("systemInstruction", JSONObject().apply {
                    put("parts", JSONArray().put(JSONObject().put("text", systemInstruction)))
                })
            }
            if (toolsJson.isNotBlank()) {
                try {
                    val declarations = JSONArray(toolsJson)
                    if (declarations.length() > 0) {
                        put("tools", JSONArray().put(JSONObject().put("functionDeclarations", declarations)))
                    }
                } catch (_: Exception) {
                }
            }
        }
        val payload = JSONObject().put("setup", setup)
        ws.send(payload.toString())
    }

    private fun handleIncomingMessage(raw: String) {
        try {
            val json = JSONObject(raw)

            if (json.has("type")) {
                when (json.optString("type")) {
                    "audio" -> {
                        val b64 = json.optString("audio")
                        if (b64.isNotEmpty()) {
                            emitState("talking")
                            playPcm24kChunk(b64)
                        }
                    }
                    "transcription" -> {
                        emitEvent("AriaLiveTranscription", Arguments.createMap().apply {
                            putString("role", json.optString("role", "model"))
                            putString("text", json.optString("text", ""))
                        })
                    }
                    "interrupted" -> handleInterruption()
                    "turnComplete" -> emitState("listening")
                    "toolCall" -> {
                        emitEvent("AriaLiveToolCall", Arguments.createMap().apply {
                            putString("callId", json.optString("callId"))
                            putString("name", json.optString("name"))
                            putString("args", json.optJSONObject("args")?.toString() ?: "{}")
                        })
                    }
                }
                return
            }

            val serverContent = json.optJSONObject("serverContent")
            if (serverContent != null) {
                if (serverContent.optBoolean("interrupted", false)) {
                    handleInterruption()
                }
                val modelTurn = serverContent.optJSONObject("modelTurn")
                val parts = modelTurn?.optJSONArray("parts")
                if (parts != null) {
                    for (i in 0 until parts.length()) {
                        val part = parts.optJSONObject(i) ?: continue
                        val inlineData = part.optJSONObject("inlineData")
                        val audioB64 = inlineData?.optString("data")
                        if (!audioB64.isNullOrEmpty()) {
                            emitState("talking")
                            playPcm24kChunk(audioB64)
                        }
                        val text = part.optString("text")
                        if (text.isNotEmpty()) {
                            emitEvent("AriaLiveTranscription", Arguments.createMap().apply {
                                putString("role", "model")
                                putString("text", text)
                            })
                        }
                    }
                }
                if (serverContent.optBoolean("turnComplete", false)) {
                    emitState("listening")
                }
            }

            val toolCall = json.optJSONObject("toolCall")
            val functionCalls = toolCall?.optJSONArray("functionCalls")
            if (functionCalls != null) {
                emitState("thinking")
                for (i in 0 until functionCalls.length()) {
                    val fc = functionCalls.optJSONObject(i) ?: continue
                    emitEvent("AriaLiveToolCall", Arguments.createMap().apply {
                        putString("callId", fc.optString("id"))
                        putString("name", fc.optString("name"))
                        putString("args", fc.optJSONObject("args")?.toString() ?: "{}")
                    })
                }
            }
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun playBase64Pcm24k(base64Audio: String, promise: Promise) {
        val seq = playbackSequence.incrementAndGet()
        playbackExecutor.execute {
            try {
                if (audioTrack == null) {
                    initAudioTrack24k()
                } else {
                    audioTrack?.pause()
                    audioTrack?.flush()
                    audioTrack?.play()
                }
                val bytes = Base64.decode(base64Audio, Base64.DEFAULT)
                emitState("talking")
                var offset = 0
                val chunkSize = 4096
                while (offset < bytes.size && playbackSequence.get() == seq) {
                    val toWrite = minOf(chunkSize, bytes.size - offset)
                    val written = audioTrack?.write(bytes, offset, toWrite) ?: -1
                    if (written <= 0) break
                    offset += written
                }
                if (playbackSequence.get() == seq) {
                    emitState("still")
                }
                mainHandler.post { promise.resolve(true) }
            } catch (e: Exception) {
                emitState("still")
                mainHandler.post { promise.reject("AUDIO_PLAYBACK_ERROR", e.message, e) }
            }
        }
    }

    @ReactMethod
    fun speakViaGeminiLive(
        apiKey: String,
        modelName: String,
        voiceName: String,
        textToSpeak: String,
        promise: Promise
    ) {
        if (apiKey.isBlank() || textToSpeak.isBlank()) {
            promise.resolve(false)
            return
        }
        val seq = playbackSequence.incrementAndGet()
        initAudioTrack24k()
        val settled = AtomicBoolean(false)
        val url =
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"

        val request = Request.Builder().url(url).build()
        var tempWs: WebSocket? = null

        val timeoutRunnable = Runnable {
            if (settled.compareAndSet(false, true)) {
                try { tempWs?.close(1000, "Timeout") } catch (_: Exception) {}
                emitState("still")
                promise.resolve(false)
            }
        }
        mainHandler.postDelayed(timeoutRunnable, 12000)

        tempWs = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                sendGeminiSetup(
                    ws,
                    modelName.ifBlank { "gemini-3.1-flash-live-preview" },
                    voiceName.ifBlank { "Aoede" },
                    "You are a natural voice narrator. Read the user's exact message aloud warmly and naturally without adding extra commentary.",
                    "[]"
                )
            }

            override fun onMessage(ws: WebSocket, bytes: ByteString) {
                onMessage(ws, bytes.utf8())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (playbackSequence.get() != seq) {
                    ws.close(1000, "Interrupted")
                    return
                }
                try {
                    val json = JSONObject(text)
                    if (json.has("setupComplete")) {
                        val clientContent = JSONObject().put(
                            "clientContent",
                            JSONObject().apply {
                                put("turns", JSONArray().put(JSONObject().apply {
                                    put("role", "user")
                                    put("parts", JSONArray().put(JSONObject().put("text", textToSpeak)))
                                }))
                                put("turnComplete", true)
                            }
                        )
                        ws.send(clientContent.toString())
                        return
                    }
                    val serverContent = json.optJSONObject("serverContent") ?: return
                    val parts = serverContent.optJSONObject("modelTurn")?.optJSONArray("parts")
                    if (parts != null) {
                        for (i in 0 until parts.length()) {
                            val b64 = parts.optJSONObject(i)?.optJSONObject("inlineData")?.optString("data")
                            if (!b64.isNullOrEmpty()) {
                                emitState("talking")
                                playPcm24kChunk(b64)
                            }
                        }
                    }
                    if (serverContent.optBoolean("turnComplete", false)) {
                        mainHandler.removeCallbacks(timeoutRunnable)
                        emitState("still")
                        ws.close(1000, "Done")
                        if (settled.compareAndSet(false, true)) {
                            mainHandler.post { promise.resolve(true) }
                        }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                mainHandler.removeCallbacks(timeoutRunnable)
                emitState("still")
                if (settled.compareAndSet(false, true)) {
                    mainHandler.post { promise.resolve(false) }
                }
            }
        })
    }

    @ReactMethod
    fun stopAudioPlayback(promise: Promise) {
        stopAudioPlaybackInternal()
        emitState("still")
        promise.resolve(true)
    }

    private fun stopAudioPlaybackInternal() {
        playbackSequence.incrementAndGet()
        try {
            audioTrack?.pause()
            audioTrack?.flush()
            audioTrack?.play()
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun sendToolResponse(callId: String, name: String, outputJson: String, promise: Promise) {
        try {
            val ws = webSocket
            if (ws == null || !isConnected.get()) {
                promise.resolve(false)
                return
            }
            val outputObj = try {
                JSONObject(outputJson)
            } catch (_: Exception) {
                JSONObject().put("result", outputJson)
            }
            if (isBridgeMode) {
                val msg = JSONObject().apply {
                    put("type", "toolResponse")
                    put("id", callId)
                    put("name", name)
                    put("output", outputObj)
                }
                ws.send(msg.toString())
            } else {
                val msg = JSONObject().put(
                    "toolResponse",
                    JSONObject().put(
                        "functionResponses",
                        JSONArray().put(
                            JSONObject().apply {
                                put("id", callId)
                                put("name", name)
                                put("response", outputObj)
                            }
                        )
                    )
                )
                ws.send(msg.toString())
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TOOL_RESP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun disconnectLiveSession(promise: Promise) {
        disconnectInternal()
        emitState("still")
        promise.resolve(true)
    }

    private fun disconnectInternal() {
        isConnected.set(false)
        isSetupComplete.set(false)
        stopMicCapture()
        try {
            webSocket?.close(1000, "Session ended")
        } catch (_: Exception) {
        }
        webSocket = null
        releaseAudioTrack()
    }

    private fun initAudioTrack24k() {
        releaseAudioTrack()
        val sampleRate = 24000
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(maxOf(minBuf * 2, 8192))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        audioTrack?.play()
    }

    private fun playPcm24kChunk(base64Audio: String) {
        try {
            val bytes = Base64.decode(base64Audio, Base64.DEFAULT)
            audioTrack?.write(bytes, 0, bytes.size)
        } catch (_: Exception) {
        }
    }

    private fun handleInterruption() {
        stopAudioPlaybackInternal()
        emitState("listening")
    }

    private fun releaseAudioTrack() {
        playbackSequence.incrementAndGet()
        try {
            audioTrack?.stop()
            audioTrack?.release()
        } catch (_: Exception) {
        }
        audioTrack = null
    }

    private fun startMicCapture16k() {
        if (isRecording.get()) return
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        val bufSize = maxOf(minBuf * 2, 4096)

        val recorder = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            bufSize
        )
        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            return
        }

        if (AcousticEchoCanceler.isAvailable()) {
            echoCanceler = AcousticEchoCanceler.create(recorder.audioSessionId)?.apply {
                enabled = true
            }
        }
        if (NoiseSuppressor.isAvailable()) {
            noiseSuppressor = NoiseSuppressor.create(recorder.audioSessionId)?.apply {
                enabled = true
            }
        }

        audioRecord = recorder
        isRecording.set(true)
        recorder.startRecording()

        captureThread = Thread {
            val buffer = ByteArray(2048)
            while (isRecording.get() && isConnected.get()) {
                val read = recorder.read(buffer, 0, buffer.size)
                if (read > 0) {
                    val b64 = Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP)
                    sendAudioChunk(b64)
                    val level = computeRmsLevel(buffer, read)
                    emitEvent("AriaAudioLevel", Arguments.createMap().apply {
                        putDouble("level", level)
                    })
                }
            }
        }.apply { start() }
    }

    private fun sendAudioChunk(base64Pcm: String) {
        val ws = webSocket ?: return
        if (!isConnected.get() || !isSetupComplete.get()) return
        val json = if (isBridgeMode) {
            JSONObject().put("audio", base64Pcm)
        } else {
            JSONObject().put(
                "realtimeInput",
                JSONObject().put(
                    "audio",
                    JSONObject().apply {
                        put("mimeType", "audio/pcm;rate=16000")
                        put("data", base64Pcm)
                    }
                )
            )
        }
        ws.send(json.toString())
    }

    private fun computeRmsLevel(pcm: ByteArray, len: Int): Double {
        var sum = 0.0
        var i = 0
        while (i + 1 < len) {
            val sample = ((pcm[i + 1].toInt() shl 8) or (pcm[i].toInt() and 0xFF)).toShort()
            sum += sample * sample
            i += 2
        }
        val count = len / 2
        if (count == 0) return 0.0
        return (sqrt(sum / count) / 32768.0).coerceIn(0.0, 1.0)
    }

    private fun stopMicCapture() {
        isRecording.set(false)
        try {
            captureThread?.join(300)
        } catch (_: Exception) {
        }
        captureThread = null
        try {
            echoCanceler?.release()
            noiseSuppressor?.release()
        } catch (_: Exception) {
        }
        echoCanceler = null
        noiseSuppressor = null
        try {
            audioRecord?.stop()
            audioRecord?.release()
        } catch (_: Exception) {
        }
        audioRecord = null
    }

    // Speech Recognition (STT only; NO robotic Android TTS)
    @ReactMethod
    fun startNativeSpeechRecognition(languageTag: String, promise: Promise) {
        if (ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            promise.reject("PERMISSION_DENIED", "Microphone permission is required.")
            return
        }
        if (!isSttActive.compareAndSet(false, true)) {
            promise.reject("STT_BUSY", "Microphone is already recording.")
            return
        }

        stopAudioPlaybackInternal()

        mainHandler.post {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(reactApplicationContext)) {
                    isSttActive.set(false)
                    promise.reject("STT_UNAVAILABLE", "Speech recognition service is unavailable on this device.")
                    return@post
                }
                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(reactApplicationContext)
                speechRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        emitState("listening")
                    }
                    override fun onBeginningOfSpeech() {
                        emitEvent("AriaNativeSttSpeechDetected", Arguments.createMap())
                    }
                    override fun onRmsChanged(rmsdB: Float) {
                        val norm = ((rmsdB + 2f) / 12f).toDouble().coerceIn(0.0, 1.0)
                        emitEvent("AriaAudioLevel", Arguments.createMap().apply {
                            putDouble("level", norm)
                        })
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        emitState("thinking")
                    }
                    override fun onError(error: Int) {
                        isSttActive.set(false)
                        emitEvent("AriaNativeSttError", Arguments.createMap().apply { putInt("code", error) })
                        emitState("still")
                    }
                    override fun onResults(results: Bundle?) {
                        isSttActive.set(false)
                        val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull() ?: ""
                        emitEvent("AriaNativeSttResult", Arguments.createMap().apply { putString("text", text) })
                    }
                    override fun onPartialResults(partialResults: Bundle?) {
                        val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull() ?: ""
                        if (text.isNotEmpty()) {
                            emitEvent("AriaNativeSttPartial", Arguments.createMap().apply { putString("text", text) })
                        }
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val lang = languageTag.ifBlank { "bn-IN" }
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
                }
                speechRecognizer?.startListening(intent)
                promise.resolve(true)
            } catch (e: Exception) {
                isSttActive.set(false)
                promise.reject("STT_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopNativeSpeechRecognition(promise: Promise) {
        isSttActive.set(false)
        mainHandler.post {
            try {
                speechRecognizer?.stopListening()
                speechRecognizer?.destroy()
                speechRecognizer = null
            } catch (_: Exception) {
            }
            promise.resolve(true)
        }
    }

    private fun emitState(state: String) {
        emitEvent("AriaVoiceState", Arguments.createMap().apply {
            putString("state", state)
        })
    }

    private fun emitEvent(eventName: String, params: com.facebook.react.bridge.WritableMap) {
        if (reactApplicationContext.hasActiveReactInstance()) {
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        }
    }

    override fun invalidate() {
        isSttActive.set(false)
        disconnectInternal()
        mainHandler.post {
            try {
                speechRecognizer?.destroy()
                speechRecognizer = null
            } catch (_: Exception) {
            }
        }
        playbackExecutor.shutdownNow()
        super.invalidate()
    }
}
