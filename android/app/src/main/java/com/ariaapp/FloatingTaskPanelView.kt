package com.ariaapp

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

class FloatingTaskPanelView(
    context: Context,
    private val onStopRequested: () -> Unit,
    private val onConfirmAction: (Boolean) -> Unit = {}
) : LinearLayout(context) {

    private val headerLabel: TextView
    private val statusBadge: TextView
    private val minimizeBtn: TextView
    private val stopBtn: TextView
    private val stepsContainer: LinearLayout
    private var isMinimized = false

    private var initialX = 0
    private var initialY = 0
    private var initialTouchX = 0f
    private var initialTouchY = 0f
    var windowParams: WindowManager.LayoutParams? = null
    var windowManager: WindowManager? = null

    init {
        orientation = VERTICAL
        setPadding(dp(12), dp(8), dp(12), dp(8))
        background = GradientDrawable().apply {
            setColor(Color.parseColor("#E00A1228"))
            cornerRadius = dp(14).toFloat()
            setStroke(dp(1), Color.parseColor("#38BDF8"))
        }

        val headerRow = LinearLayout(context).apply {
            orientation = HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        headerLabel = TextView(context).apply {
            text = "ARIA"
            setTextColor(Color.parseColor("#38BDF8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }

        statusBadge = TextView(context).apply {
            text = " | READY"
            setTextColor(Color.parseColor("#E2E8F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            layoutParams = LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
        }

        stepsContainer = LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(0, dp(6), 0, 0)
        }

        minimizeBtn = TextView(context).apply {
            text = "—"
            setTextColor(Color.parseColor("#CBD5E1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(8), dp(2), dp(8), dp(2))
            setOnClickListener {
                isMinimized = !isMinimized
                stepsContainer.visibility = if (isMinimized) View.GONE else View.VISIBLE
                text = if (isMinimized) "+" else "—"
            }
        }

        stopBtn = TextView(context).apply {
            text = "STOP"
            setTextColor(Color.parseColor("#FFFFFF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(dp(8), dp(3), dp(8), dp(3))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#DC2626"))
                cornerRadius = dp(8).toFloat()
            }
            setOnClickListener { onStopRequested() }
        }

        headerRow.addView(headerLabel)
        headerRow.addView(statusBadge)
        headerRow.addView(minimizeBtn)
        headerRow.addView(stopBtn)
        addView(headerRow)

        val defaultStep = TextView(context).apply {
            text = "Say \"ARIA\" for voice automation"
            setTextColor(Color.parseColor("#94A3B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
        }
        stepsContainer.addView(defaultStep)
        addView(stepsContainer)

        setOnTouchListener { _, event ->
            val lp = windowParams ?: return@setOnTouchListener false
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = lp.x
                    initialY = lp.y
                    initialTouchX = event.rawX
                    initialTouchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    lp.x = initialX + (event.rawX - initialTouchX).toInt()
                    lp.y = initialY + (event.rawY - initialTouchY).toInt()
                    try {
                        windowManager?.updateViewLayout(this, lp)
                    } catch (_: Exception) {
                    }
                    true
                }
                else -> false
            }
        }
    }

    fun updateFromJson(planJson: String) {
        try {
            val obj = JSONObject(planJson)
            val status = obj.optString("status", "WORKING")
            statusBadge.text = " | $status"
            stepsContainer.removeAllViews()

            val confirmPrompt = obj.optString("confirmPrompt", "")
            if (confirmPrompt.isNotBlank()) {
                val promptTv = TextView(context).apply {
                    text = confirmPrompt
                    setTextColor(Color.parseColor("#FDE68A"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setPadding(0, dp(2), 0, dp(6))
                }
                val btnRow = LinearLayout(context).apply {
                    orientation = HORIZONTAL
                    gravity = Gravity.END
                }
                val cancelBtn = TextView(context).apply {
                    text = "Cancel"
                    setTextColor(Color.parseColor("#E2E8F0"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    setPadding(dp(10), dp(4), dp(10), dp(4))
                    background = GradientDrawable().apply {
                        setColor(Color.parseColor("#334155"))
                        cornerRadius = dp(8).toFloat()
                    }
                    setOnClickListener {
                        onConfirmAction(false)
                    }
                }
                val allowBtn = TextView(context).apply {
                    text = "Allow"
                    setTextColor(Color.parseColor("#FFFFFF"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setPadding(dp(12), dp(4), dp(12), dp(4))
                    val lp = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                        leftMargin = dp(8)
                    }
                    layoutParams = lp
                    background = GradientDrawable().apply {
                        setColor(Color.parseColor("#2563EB"))
                        cornerRadius = dp(8).toFloat()
                    }
                    setOnClickListener {
                        onConfirmAction(true)
                    }
                }
                btnRow.addView(cancelBtn)
                btnRow.addView(allowBtn)
                stepsContainer.addView(promptTv)
                stepsContainer.addView(btnRow)
                return
            }

            val steps = obj.optJSONArray("steps") ?: return
            for (i in 0 until steps.length()) {
                val st = steps.optJSONObject(i) ?: continue
                val sStatus = st.optString("status", "PENDING")
                val desc = st.optString("description", "")
                val icon = when (sStatus) {
                    "COMPLETED" -> "[✓]"
                    "FAILED" -> "[✕]"
                    "IN_PROGRESS" -> "[⟳]"
                    else -> "[ ]"
                }
                val color = when (sStatus) {
                    "COMPLETED" -> "#34D399"
                    "FAILED" -> "#F87171"
                    "IN_PROGRESS" -> "#38BDF8"
                    else -> "#CBD5E1"
                }
                val tv = TextView(context).apply {
                    text = "$icon $desc"
                    setTextColor(Color.parseColor(color))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    setPadding(0, dp(1), 0, dp(1))
                }
                stepsContainer.addView(tv)
            }
        } catch (_: Exception) {
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
}
