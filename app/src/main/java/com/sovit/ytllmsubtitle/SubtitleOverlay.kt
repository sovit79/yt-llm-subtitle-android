package com.sovit.ytllmsubtitle

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView

/** Draws the subtitle block + a small draggable toggle pill over the YouTube app. */
class SubtitleOverlay(
    private val ctx: Context,
    private val onToggle: () -> Unit,
    private val onMoved: (Float, Float, Float) -> Unit,
) {
    var xFrac: Float = 0f
    var yFrac: Float = 0.12f    // landscape / fullscreen
    var yFracP: Float = 0.72f   // portrait
    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var lastW = 0
    @Volatile private var lastH = 0

    /** Real current screen size in px; Service resources.displayMetrics can stay stale after rotation. */
    fun screenSize(): Pair<Int, Int> {
        try {
            val wmgr = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                val b = wmgr.currentWindowMetrics.bounds
                if (b.width() > 0 && b.height() > 0) return b.width() to b.height()
            }
        } catch (_: Throwable) {}
        val dm = ctx.resources.displayMetrics
        return dm.widthPixels to dm.heightPixels
    }

    /** Called from the clock loop: re-anchors when rotation / folding changed the screen size. */
    fun updateIfScreenChanged() {
        val (w, h) = screenSize()
        if (w != lastW || h != lastH) relayout()
    }
    private var root: TextView? = null
    private var rootLp: WindowManager.LayoutParams? = null
    private var pill: TextView? = null
    private var attached = false
    private var fontSp = 22
    private var lastText = ""
    var enabled: Boolean = true
        set(v) { field = v; ui.post { applyVisibility() } }

    private fun dp(v: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()

    private fun bg(color: Int, radiusDp: Int): GradientDrawable =
        GradientDrawable().apply { setColor(color); cornerRadius = dp(radiusDp).toFloat() }

    fun attach() {
        if (attached) return
        try {
            val (sw, sh) = screenSize()
            lastW = sw; lastH = sh
            val tv = TextView(ctx).apply {
                setTextColor(Color.WHITE)
                setShadowLayer(4f, 0f, 2f, Color.BLACK)
                includeFontPadding = true
                setLineSpacing(0f, 1.1f)
                background = bg(Color.parseColor("#A6000000"), 10)
                val hp = dp(12); val vp = dp(7)
                setPadding(hp, vp, hp, vp)
                gravity = Gravity.CENTER
                maxWidth = (sw * 0.94).toInt()
            }
            val lp = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                x = if (sw > sh) 0 else (sw * xFrac).toInt()
                y = (sh * (if (sw > sh) yFrac else yFracP)).toInt()
            }
            tv.setOnTouchListener(object : View.OnTouchListener {
                var downX = 0f; var downY = 0f; var startX = 0; var startY = 0; var moved = false
                override fun onTouch(v: View, e: MotionEvent): Boolean {
                    return when (e.action) {
                        MotionEvent.ACTION_DOWN -> {
                            downX = e.rawX; downY = e.rawY; startX = lp.x; startY = lp.y; moved = false
                            android.util.Log.i("YtSubOverlay", "touch down raw=(${e.rawX},${e.rawY}) lp=(${lp.x},${lp.y}) w=${v.width} h=${v.height}")
                            true
                        }
                        MotionEvent.ACTION_MOVE -> {
                            val dx = e.rawX - downX; val dy = e.rawY - downY
                            if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) moved = true
                            if (moved) {
                                val (sw2, sh2) = screenSize()
                                val land = sw2 > sh2
                                if (!land) lp.x = startX + dx.toInt()
                                lp.y = (startY - dy.toInt()).coerceAtLeast(0)
                                try { wm.updateViewLayout(v, lp) } catch (_: Throwable) {}
                            }
                            true
                        }
                        MotionEvent.ACTION_UP -> {
                            android.util.Log.i("YtSubOverlay", "touch up moved=$moved lp=(${lp.x},${lp.y})")
                            if (moved) {
                                val (sw2, sh2) = screenSize()
                                val sw1 = maxOf(1, sw2); val sh1 = maxOf(1, sh2)
                                val land = sw2 > sh2
                                if (!land) xFrac = lp.x.toFloat() / sw1
                                val yf = lp.y.coerceIn(0, sh1).toFloat() / sh1
                                if (land) yFrac = yf else yFracP = yf
                                android.util.Log.i("YtSubOverlay", "saving xFrac=$xFrac yFrac=$yFrac yFracP=$yFracP")
                                onMoved(xFrac, yFrac, yFracP)
                            }
                            true
                        }
                        else -> false
                    }
                }
            })
            wm.addView(tv, lp)
            root = tv
            rootLp = lp
            relayout()

            val p = TextView(ctx).apply {
                text = I18n.t("자막")
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                typeface = Typeface.DEFAULT_BOLD
                background = bg(Color.parseColor("#CC1E1E1E"), 18)
                setPadding(dp(12), dp(8), dp(12), dp(8))
                setOnClickListener { onToggle() }
            }
            val plp = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.END or Gravity.CENTER_VERTICAL
                x = dp(6)
                y = 0
            }
            p.setOnTouchListener(object : View.OnTouchListener {
                var downX = 0f; var downY = 0f; var startX = 0; var startY = 0; var moved = false
                override fun onTouch(v: View, e: MotionEvent): Boolean {
                    return when (e.action) {
                        MotionEvent.ACTION_DOWN -> { downX = e.rawX; downY = e.rawY; startX = plp.x; startY = plp.y; moved = false; true }
                        MotionEvent.ACTION_MOVE -> {
                            val dx = e.rawX - downX; val dy = e.rawY - downY
                            if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) moved = true
                            if (moved) {
                                plp.x = startX - dx.toInt(); plp.y = startY + dy.toInt()
                                try { wm.updateViewLayout(v, plp) } catch (_: Throwable) {}
                            }
                            true
                        }
                        MotionEvent.ACTION_UP -> { if (!moved) v.performClick(); true }
                        else -> false
                    }
                }
            })
            wm.addView(p, plp)
            pill = p
            attached = true
            applyVisibility()
        } catch (_: Throwable) { }
    }

    /** Re-anchors + resizes the subtitle block after rotation / fold changes. */
    fun onDisplayChanged() = relayout()

    fun setPosition(x: Float, yLand: Float, yPort: Float) {
        if (Math.abs(x - xFrac) < 0.002f && Math.abs(yLand - yFrac) < 0.002f && Math.abs(yPort - yFracP) < 0.002f) return
        xFrac = x; yFrac = yLand; yFracP = yPort
        relayout()
    }

    /**
     * Portrait: compact bubble you can drag freely.
     * Landscape / fullscreen: stretches across 92% of the screen width so long
     * sentences stay on one or two lines without any manual stretching.
     */
    fun relayout() {
        val (w, h) = screenSize()
        lastW = w; lastH = h
        ui.post {
            val tv = root ?: return@post
            val lp = rootLp ?: return@post
            try {
                val land = w > h
                tv.maxWidth = (w * 0.94).toInt()
                if (land) {
                    lp.width = (w * 0.92).toInt()
                    lp.x = 0
                    lp.y = (h * yFrac).toInt()
                } else {
                    lp.width = WindowManager.LayoutParams.WRAP_CONTENT
                    lp.x = (w * xFrac).toInt()
                    lp.y = (h * yFracP).toInt()
                }
                lastText = ""
                wm.updateViewLayout(tv, lp)
            } catch (_: Throwable) {}
        }
    }

    private fun applyVisibility() {
        val vis = if (enabled) View.VISIBLE else View.GONE
        root?.visibility = vis
        pill?.visibility = View.VISIBLE
    }

    fun detach() {
        if (!attached) return
        try { root?.let { wm.removeView(it) } } catch (_: Throwable) {}
        try { pill?.let { wm.removeView(it) } } catch (_: Throwable) {}
        root = null; pill = null; attached = false
    }

    fun setFontSize(sp: Int) {
        fontSp = sp.coerceIn(12, 56)
    }

    fun setText(orig: String, trans: String, mode: String) {
        val key = "$orig\u0001$trans\u0001$mode\u0001$fontSp"
        if (key == lastText) return
        lastText = key
        ui.post { applyText(orig, trans, mode) }
    }

    private fun applyText(orig: String, trans: String, mode: String) {
        val tv = root ?: return
        val showOrig = mode != "translated"
        val showTrans = mode != "original" && trans.isNotEmpty()
        if (!showOrig && !showTrans) { tv.text = ""; tv.visibility = View.GONE; return }
        tv.visibility = if (enabled) View.VISIBLE else View.GONE
        val sb = StringBuilder()
        val sp = SpannableString(
            when {
                showOrig && (trans.isEmpty() || mode == "original") -> orig
                showOrig && showTrans -> "$orig\n$trans"
                else -> trans.ifEmpty { orig }
            }
        )
        if (showOrig && showTrans) {
            // translation line slightly larger/brighter than original
            val nl = sb.toString()
            val idx = sp.toString().indexOf('\n')
            if (idx >= 0) {
                sp.setSpan(RelativeSizeSpan(fontSpRatioOrig()), 0, idx, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                sp.setSpan(ForegroundColorSpan(Color.parseColor("#CCE6E6E6")), 0, idx, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, fontSp.toFloat())
        tv.text = sp
    }

    private fun fontSpRatioOrig(): Float = 0.82f
}
