package com.ariaapp

import android.content.Context
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.view.TextureView
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.RawResourceDataSource
import androidx.media3.exoplayer.ExoPlayer
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

@OptIn(UnstableApi::class)
class AriaAvatarContainer(context: Context) : FrameLayout(context) {

    private val textureView = TextureView(context)
    private var player: ExoPlayer? = null
    private var currentState: String = "still"
    private var isPausedBg: Boolean = false
    private var videoWidth = 0
    private var videoHeight = 0

    init {
        setBackgroundColor(Color.parseColor("#060A18"))
        textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, w: Int, h: Int) {
                if (!isPausedBg) {
                    if (player == null) {
                        initPlayer()
                    } else {
                        player?.setVideoTextureView(textureView)
                        player?.playWhenReady = true
                        player?.play()
                    }
                }
                applyCenterCropTransform()
            }

            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, w: Int, h: Int) {
                applyCenterCropTransform()
            }

            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
                try {
                    player?.clearVideoTextureView(textureView)
                } catch (_: Exception) {
                }
                return true
            }

            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}
        }

        addView(
            textureView,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
        )
        initPlayer()
    }

    private fun initPlayer() {
        if (player != null) return
        val exo = ExoPlayer.Builder(context).build().apply {
            val stillItem = MediaItem.fromUri(RawResourceDataSource.buildRawResourceUri(R.raw.still))
            val thinkingItem = MediaItem.fromUri(RawResourceDataSource.buildRawResourceUri(R.raw.thinking))
            val talkingItem = MediaItem.fromUri(RawResourceDataSource.buildRawResourceUri(R.raw.talking))

            setMediaItems(listOf(stillItem, thinkingItem, talkingItem))
            repeatMode = Player.REPEAT_MODE_ONE
            volume = 0f
            videoScalingMode = C.VIDEO_SCALING_MODE_SCALE_TO_FIT_WITH_CROPPING
            setVideoTextureView(textureView)

            addListener(object : Player.Listener {
                override fun onVideoSizeChanged(size: VideoSize) {
                    if (size.width > 0 && size.height > 0) {
                        videoWidth = size.width
                        videoHeight = size.height
                        applyCenterCropTransform()
                    }
                }
            })

            prepare()
            playWhenReady = !isPausedBg
        }
        player = exo
        seekToState(currentState)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!isPausedBg) {
            if (player == null) {
                initPlayer()
            } else {
                player?.setVideoTextureView(textureView)
                player?.playWhenReady = true
                player?.play()
            }
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        applyCenterCropTransform()
    }

    private fun applyCenterCropTransform() {
        val vw = width.toFloat()
        val vh = height.toFloat()
        if (vw <= 0f || vh <= 0f || videoWidth <= 0 || videoHeight <= 0) return

        val videoRatio = videoWidth.toFloat() / videoHeight.toFloat()
        val viewRatio = vw / vh
        val scaleX: Float
        val scaleY: Float
        if (videoRatio > viewRatio) {
            scaleX = videoRatio / viewRatio
            scaleY = 1f
        } else {
            scaleX = 1f
            scaleY = viewRatio / videoRatio
        }
        val matrix = Matrix()
        matrix.setScale(scaleX, scaleY, vw / 2f, vh / 2f)
        textureView.setTransform(matrix)
    }

    fun setAvatarState(state: String) {
        val normalized = state.lowercase()
        currentState = normalized
        seekToState(normalized)
    }

    private fun seekToState(state: String) {
        val exo = player ?: return
        val targetIndex = when (state) {
            "talking" -> 2
            "thinking" -> 1
            else -> 0
        }
        if (exo.currentMediaItemIndex != targetIndex) {
            exo.seekTo(targetIndex, 0L)
        }
        if (!isPausedBg) {
            exo.playWhenReady = true
        }
    }

    fun setBackgroundPaused(paused: Boolean) {
        isPausedBg = paused
        if (paused) {
            player?.playWhenReady = false
            player?.pause()
        } else {
            if (player == null) {
                initPlayer()
            } else {
                player?.setVideoTextureView(textureView)
                player?.playWhenReady = true
                player?.play()
            }
        }
    }

    fun releasePlayer() {
        try {
            player?.clearVideoTextureView(textureView)
            player?.release()
        } catch (_: Exception) {
        }
        player = null
    }

    override fun onDetachedFromWindow() {
        // Pause when detached from tab/window; full release happens in onDropViewInstance
        player?.playWhenReady = false
        player?.pause()
        super.onDetachedFromWindow()
    }
}

class AriaAvatarViewManager : SimpleViewManager<AriaAvatarContainer>() {

    override fun getName(): String = "AriaAvatarView"

    override fun createViewInstance(reactContext: ThemedReactContext): AriaAvatarContainer {
        return AriaAvatarContainer(reactContext)
    }

    @ReactProp(name = "avatarState")
    fun setAvatarState(view: AriaAvatarContainer, state: String?) {
        view.setAvatarState(state ?: "still")
    }

    @ReactProp(name = "backgroundPaused")
    fun setBackgroundPaused(view: AriaAvatarContainer, paused: Boolean) {
        view.setBackgroundPaused(paused)
    }

    override fun onDropViewInstance(view: AriaAvatarContainer) {
        view.releasePlayer()
        super.onDropViewInstance(view)
    }
}
