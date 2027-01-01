package kr.yonglong.ytllmsubtitle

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
    private val onDismiss: () -> Unit = {},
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
    private var dropTarget: TextView? = null
    private var attached = false
    private var fontSp = 22
    private var lastText = ""
    private var subtitleWidthPct: Int = 92
    private var maxCharsPerLine: Int = 48
    private var bgAlpha: Int = 0xA6
    private var textColor: Int = Color.WHITE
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
                setTextColor(textColor)
                setShadowLayer(4f, 0f, 2f, Color.BLACK)
                includeFontPadding = true
                setLineSpacing(0f, 1.1f)
                background = bg(Color.argb(bgAlpha, 0, 0, 0), 10)
                val hp = dp(12); val vp = dp(7)
                setPadding(hp, vp, hp, vp)
                gravity = Gravity.CENTER
                maxWidth = (sw * subtitleWidthPct / 100).toInt() + dp(24)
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
            var dismissArmed = false
            fun showPillDismiss(on: Boolean) {
                if (on == dismissArmed) return
                dismissArmed = on
                p.text = I18n.t(if (on) "끄기" else "자막")
                p.background = bg(Color.parseColor(if (on) "#CCB3261E" else "#CC1E1E1E"), 18)
                updateDropTarget(on)
            }
            p.setOnTouchListener(object : View.OnTouchListener {
                var downX = 0f; var downY = 0f; var startX = 0; var startY = 0; var moved = false
                override fun onTouch(v: View, e: MotionEvent): Boolean {
                    return when (e.action) {
                        MotionEvent.ACTION_DOWN -> {
                            downX = e.rawX; downY = e.rawY; startX = plp.x; startY = plp.y
                            moved = false; dismissArmed = false
                            true
                        }
                        MotionEvent.ACTION_MOVE -> {
                            val dx = e.rawX - downX; val dy = e.rawY - downY
                            if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) moved = true
                            if (moved) {
                                showDropTarget()
                                val (sw2, sh2) = screenSize()
                                val w2 = maxOf(1, sw2); val h2 = maxOf(1, sh2)
                                // gravity END|CENTER_VERTICAL: x is offset from the right edge, y from screen center
                                val maxX = (w2 - v.width - dp(4)).coerceAtLeast(0)
                                val maxY = (h2 / 2 - v.height - dp(6)).coerceAtLeast(0)
                                plp.x = (startX - dx.toInt()).coerceIn(0, maxX)
                                plp.y = (startY + dy.toInt()).coerceIn(-maxY, maxY)
                                showPillDismiss(h2 / 2f + plp.y >= h2 * 0.86f)
                                try { wm.updateViewLayout(v, plp) } catch (_: Throwable) {}
                            }
                            true
                        }
                        MotionEvent.ACTION_UP -> {
                            hideDropTarget()
                            if (!moved) {
                                showPillDismiss(false)
                                v.performClick()
                            } else if (dismissArmed) {
                                showPillDismiss(false)
                                onDismiss()
                            }
                            true
                        }
                        MotionEvent.ACTION_CANCEL -> { showPillDismiss(false); hideDropTarget(); true }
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
                tv.maxWidth = (w * subtitleWidthPct / 100).toInt() + dp(24)
                if (land) {
                    lp.width = (w * subtitleWidthPct / 100).toInt()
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

    /** Drop-target guide shown at the bottom while the pill is being dragged. */
    private fun showDropTarget() {
        if (dropTarget != null) return
        try {
            val tv = TextView(ctx).apply {
                text = I18n.t("여기로 끌어서 끄기")
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = Typeface.DEFAULT_BOLD
                background = bg(Color.parseColor("#B3101010"), 24).apply {
                    setStroke(dp(2), Color.parseColor("#66FFFFFF"))
                }
                setPadding(dp(22), dp(12), dp(22), dp(12))
                gravity = Gravity.CENTER
            }
            val lp = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                x = 0
                y = dp(70)
            }
            wm.addView(tv, lp)
            dropTarget = tv
        } catch (_: Throwable) {}
    }

    private fun updateDropTarget(armed: Boolean) {
        val tv = dropTarget ?: return
        try {
            tv.text = I18n.t(if (armed) "놓으면 꺼짐" else "여기로 끌어서 끄기")
            tv.background = bg(Color.parseColor(if (armed) "#CCB3261E" else "#B3101010"), 24).apply {
                setStroke(dp(2), Color.parseColor(if (armed) "#FFFFFFFF" else "#66FFFFFF"))
            }
        } catch (_: Throwable) {}
    }

    private fun hideDropTarget() {
        try { dropTarget?.let { wm.removeView(it) } } catch (_: Throwable) {}
        dropTarget = null
    }

    private fun applyVisibility() {
        val vis = if (enabled) View.VISIBLE else View.GONE
        root?.visibility = vis
        pill?.visibility = View.VISIBLE
    }

    fun detach() {
        if (!attached) return
        hideDropTarget()
        try { root?.let { wm.removeView(it) } } catch (_: Throwable) {}
        try { pill?.let { wm.removeView(it) } } catch (_: Throwable) {}
        root = null; pill = null; attached = false
    }

    fun setFontSize(sp: Int) {
        fontSp = sp.coerceIn(12, 56)
    }

    /** Overlay display width in percent of screen (50..100) and per-line char budget. */
    fun setSubtitleLayout(widthPct: Int, maxChars: Int) {
        val w = widthPct.coerceIn(50, 100)
        val c = maxChars.coerceIn(20, 120)
        if (w == subtitleWidthPct && c == maxCharsPerLine) return
        subtitleWidthPct = w
        maxCharsPerLine = c
        lastText = ""
        relayout()
    }

    /** Overlay colors: [bgOpacityPercent] 0..100 black background opacity, [colorHex] RRGGBB text color. */
    fun setAppearance(bgOpacityPercent: Int, colorHex: String) {
        val a = (bgOpacityPercent.coerceIn(0, 100) * 255 / 100)
        val hex = colorHex.trim().removePrefix("#")
        val c = try { Color.parseColor("#" + hex.padStart(6, '0').takeLast(6)) } catch (_: Throwable) { Color.WHITE }
        if (a == bgAlpha && c == textColor) return
        bgAlpha = a
        textColor = c
        lastText = ""
        ui.post {
            val tv = root ?: return@post
            tv.setTextColor(textColor)
            tv.background = bg(Color.argb(bgAlpha, 0, 0, 0), 10)
        }
    }

    fun setText(orig: String, trans: String, mode: String) {
        val key = "$orig\u0001$trans\u0001$mode\u0001$fontSp"
        if (key == lastText) return
        lastText = key
        ui.post { applyText(orig, trans, mode) }
    }

    private fun applyText(orig: String, trans: String, mode: String) {
        val tv = root ?: return
        val wrapped = wrapForDisplay(orig, trans, mode)
        val showOrig = mode != "translated"
        val showTrans = mode != "original" && wrapped.first.isNotEmpty()
        if (!showOrig && !showTrans) { tv.text = ""; tv.visibility = View.GONE; return }
        tv.visibility = if (enabled) View.VISIBLE else View.GONE
        val sepIdx = wrapped.second
        val text = wrapped.third
        val sp = SpannableString(text)
        if (showOrig && showTrans && sepIdx >= 0) {
            sp.setSpan(RelativeSizeSpan(fontSpRatioOrig()), 0, sepIdx, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            sp.setSpan(ForegroundColorSpan(Color.argb(0xCC, Color.red(textColor), Color.green(textColor), Color.blue(textColor))), 0, sepIdx, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, fontSp.toFloat())
        tv.text = sp
    }

    /** Wrap long cue text to maxCharsPerLine columns (extension v1.9.6: 48 default),
     *  by sentence then by length, without touching text content. */
    private fun wrapForDisplay(orig: String, trans: String, mode: String): Triple<String, Int, String> {
        fun wrapLine(s: String): String {
            if (s.length <= maxCharsPerLine) return s
            val out = StringBuilder()
            var rest = s.trim()
            var first = true
            while (rest.isNotEmpty()) {
                if (!first) out.append("\n")
                first = false
                if (rest.length <= maxCharsPerLine) { out.append(rest); break }
                var cut = rest.lastIndexOf(' ', maxCharsPerLine)
                if (cut < maxCharsPerLine * 0.4) cut = maxCharsPerLine
                if (cut <= 0) cut = maxCharsPerLine
                out.append(rest.substring(0, cut).trim())
                rest = rest.substring(cut).trim()
            }
            return out.toString()
        }
        val showOrig = mode != "translated"
        val showTrans = mode != "original" && trans.isNotEmpty()
        val pick = when {
            showOrig && (trans.isEmpty() || mode == "original") -> wrapLine(orig) to -1
            showOrig && showTrans -> {
                val o = wrapLine(orig)
                val t = wrapLine(trans)
                (o + "\n" + t) to o.length
            }
            else -> (if (trans.isNotEmpty()) wrapLine(trans) else wrapLine(orig)) to -1
        }
        return Triple(pick.first, pick.second, pick.first)
    }

    private fun fontSpRatioOrig(): Float = 0.82f
}
