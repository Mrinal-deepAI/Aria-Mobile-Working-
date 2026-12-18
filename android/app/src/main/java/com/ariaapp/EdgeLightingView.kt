package com.ariaapp

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.SweepGradient
import android.view.View
import android.view.animation.LinearInterpolator

class EdgeLightingView(context: Context) : View(context) {

    private var rotationAngle = 0f
    private var intensity = 1.0f

    // Rainbow neon palette matching Background UI.jpeg reference
    private val neonColors = intArrayOf(
        Color.parseColor("#00E5FF"), // Cyan
        Color.parseColor("#2979FF"), // Electric Blue
        Color.parseColor("#AA00FF"), // Neon Purple
        Color.parseColor("#FF1744"), // Magenta/Red
        Color.parseColor("#FF9100"), // Warm Amber
        Color.parseColor("#00E676"), // Neon Green
        Color.parseColor("#00E5FF")  // Seamless loop back to Cyan
    )

    private val outerGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 26f
        maskFilter = BlurMaskFilter(22f, BlurMaskFilter.Blur.NORMAL)
    }

    private val coreLinePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 7f
    }

    private val gradientMatrix = Matrix()
    private var sweepGradient: SweepGradient? = null
    private val rectF = RectF()

    private val animator = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = 4200L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            rotationAngle = it.animatedValue as Float
            invalidate()
        }
    }

    init {
        setLayerType(LAYER_TYPE_SOFTWARE, null)
    }

    fun setIntensity(value: Float) {
        intensity = value.coerceIn(0.2f, 1.5f)
        outerGlowPaint.strokeWidth = 24f * intensity
        coreLinePaint.strokeWidth = 6.5f * intensity
        invalidate()
    }

    fun startAnimation() {
        if (!animator.isStarted) {
            animator.start()
        }
    }

    fun stopAnimation() {
        animator.cancel()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w > 0 && h > 0) {
            sweepGradient = SweepGradient(w / 2f, h / 2f, neonColors, null)
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val gradient = sweepGradient ?: return
        val cx = width / 2f
        val cy = height / 2f

        gradientMatrix.setRotate(rotationAngle, cx, cy)
        gradient.setLocalMatrix(gradientMatrix)

        outerGlowPaint.shader = gradient
        coreLinePaint.shader = gradient

        val inset = 8f
        rectF.set(inset, inset, width - inset, height - inset)
        val cornerRadius = 64f

        canvas.drawRoundRect(rectF, cornerRadius, cornerRadius, outerGlowPaint)
        canvas.drawRoundRect(rectF, cornerRadius, cornerRadius, coreLinePaint)
    }
}
