package com.ariaapp

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream

class AriaMediaProjectionModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaMediaProjection"

    companion object {
        private const val REQ_CODE_CAPTURE = 9104
    }

    private var pendingPermissionPromise: Promise? = null
    private var mediaProjection: MediaProjection? = null

    private val activityListener: ActivityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity?,
            requestCode: Int,
            resultCode: Int,
            data: Intent?
        ) {
            if (requestCode != REQ_CODE_CAPTURE) return
            val p = pendingPermissionPromise
            pendingPermissionPromise = null
            if (resultCode != Activity.RESULT_OK || data == null) {
                p?.resolve(false)
                return
            }
            try {
                val svcIntent = Intent(reactApplicationContext, AriaMediaProjectionService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    reactApplicationContext.startForegroundService(svcIntent)
                } else {
                    reactApplicationContext.startService(svcIntent)
                }
                val mgr = reactApplicationContext.getSystemService(Context.MEDIA_PROJECTION_SERVICE)
                    as MediaProjectionManager
                mediaProjection?.stop()
                mediaProjection = mgr.getMediaProjection(resultCode, data)
                p?.resolve(mediaProjection != null)
            } catch (e: Exception) {
                p?.reject("MEDIA_PROJECTION_INIT_ERROR", e.message, e)
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityListener)
    }

    @ReactMethod
    fun isReady(promise: Promise) {
        promise.resolve(mediaProjection != null)
    }

    @ReactMethod
    fun requestPermission(promise: Promise) {
        val act = currentActivity
        if (act == null) {
            promise.reject("NO_ACTIVITY", "Cannot request screen capture without an active screen.")
            return
        }
        if (mediaProjection != null) {
            promise.resolve(true)
            return
        }
        pendingPermissionPromise = promise
        val mgr = reactApplicationContext.getSystemService(Context.MEDIA_PROJECTION_SERVICE)
            as MediaProjectionManager
        act.startActivityForResult(mgr.createScreenCaptureIntent(), REQ_CODE_CAPTURE)
    }

    @ReactMethod
    fun captureScreenBase64(promise: Promise) {
        val mp = mediaProjection
        if (mp == null) {
            promise.reject("NOT_AUTHORIZED", "Screen capture permission not granted.")
            return
        }
        val dm = reactApplicationContext.resources.displayMetrics
        val fullW = dm.widthPixels
        val fullH = dm.heightPixels
        val scale = if (fullW > 720) 720f / fullW.toFloat() else 1f
        val capW = (fullW * scale).toInt().coerceAtLeast(360)
        val capH = (fullH * scale).toInt().coerceAtLeast(640)

        val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
        var virtualDisplay: VirtualDisplay? = null

        try {
            virtualDisplay = mp.createVirtualDisplay(
                "AriaScreenCapture",
                capW,
                capH,
                dm.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                null
            )

            Handler(Looper.getMainLooper()).postDelayed({
                try {
                    val image = reader.acquireLatestImage()
                    if (image == null) {
                        virtualDisplay?.release()
                        reader.close()
                        promise.reject("CAPTURE_EMPTY", "No frame captured.")
                        return@postDelayed
                    }
                    val plane = image.planes[0]
                    val buffer = plane.buffer
                    val pixelStride = plane.pixelStride
                    val rowStride = plane.rowStride
                    val rowPadding = rowStride - pixelStride * capW
                    val bmp = Bitmap.createBitmap(
                        capW + rowPadding / pixelStride,
                        capH,
                        Bitmap.Config.ARGB_8888
                    )
                    bmp.copyPixelsFromBuffer(buffer)
                    image.close()

                    val cropped = Bitmap.createBitmap(bmp, 0, 0, capW, capH)
                    bmp.recycle()

                    val baos = ByteArrayOutputStream()
                    cropped.compress(Bitmap.CompressFormat.JPEG, 65, baos)
                    cropped.recycle()
                    val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)

                    virtualDisplay?.release()
                    reader.close()

                    val map = Arguments.createMap().apply {
                        putString("base64", b64)
                        putInt("width", fullW)
                        putInt("height", fullH)
                    }
                    promise.resolve(map)
                } catch (e: Exception) {
                    virtualDisplay?.release()
                    reader.close()
                    promise.reject("CAPTURE_ERROR", e.message, e)
                }
            }, 320)
        } catch (e: Exception) {
            virtualDisplay?.release()
            reader.close()
            promise.reject("VIRTUAL_DISPLAY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stop(promise: Promise) {
        try {
            mediaProjection?.stop()
            mediaProjection = null
            reactApplicationContext.stopService(
                Intent(reactApplicationContext, AriaMediaProjectionService::class.java)
            )
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    override fun invalidate() {
        try {
            mediaProjection?.stop()
        } catch (_: Exception) {
        }
        mediaProjection = null
        super.invalidate()
    }
}
