package kr.yonglong.ytllmsubtitle

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/** Tracks which app is in the foreground so subtitles only show over the YouTube app. */
class YtSubAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        super.onServiceConnected()
        connected = true
        instance = this
    }

    override fun onDestroy() {
        connected = false
        instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val pkg = event.packageName?.toString() ?: return
            foregroundPackage = pkg
            YtSubService.onForegroundPackage(pkg)
        }
    }

    override fun onInterrupt() {}

    companion object {
        @Volatile var connected: Boolean = false
        @Volatile var foregroundPackage: String = ""
        const val YT_PACKAGE = "com.google.android.youtube"

        @Volatile var instance: YtSubAccessibilityService? = null

        private val PLAYER_IDS = setOf(
            "com.google.android.youtube:id/watch_player",
            "com.google.android.youtube:id/player_view",
            "com.google.android.youtube:id/next_gen_watch_container_layout",
            "com.google.android.youtube:id/reel_player_view",
            "com.google.android.youtube:id/reel_player_container",
            "com.google.android.youtube:id/shorts_player_view",
            "com.google.android.youtube:id/fullscreen_player",
            "com.google.android.youtube:id/fullscreen_player_view",
            "com.google.android.youtube:id/player_fragment_container",
        )

        fun activePackage(): String? = try { instance?.rootInActiveWindow?.packageName?.toString() } catch (_: Throwable) { null }

        @Volatile var lastDebug: String = ""

        /**
         * True when the full-screen YouTube player (watch page or Shorts) is on screen.
         * Looks through ALL interactive windows of YouTube: in fullscreen the video surface
         * and the controls live in different windows, so rootInActiveWindow alone misses watch_player.
         */
        fun isPlayerVisible(screenWidth: Int, screenHeight: Int): Boolean {
            val svc = instance ?: run { lastDebug = "no-instance"; return false }
            return try {
                val roots = ArrayList<AccessibilityNodeInfo>()
                try {
                    val wins = svc.windows
                    if (wins != null) {
                        for (w in wins) {
                            val r = w.root ?: continue
                            if (r.packageName == YT_PACKAGE) roots.add(r)
                        }
                    }
                } catch (_: Throwable) {}
                if (roots.isEmpty()) {
                    val r = svc.rootInActiveWindow ?: run { lastDebug = "no-root"; return false }
                    roots.add(r)
                }
                val stack = ArrayDeque<AccessibilityNodeInfo>()
                for (r in roots) stack.add(r)
                var visited = 0
                var seen = ""
                val minW = (minOf(screenWidth, screenHeight) * 0.45).toInt()
                while (stack.isNotEmpty() && visited < 1500) {
                    val n = stack.removeLast()
                    visited++
                    val id = n.viewIdResourceName
                    if (id != null && id in PLAYER_IDS) {
                        val r = Rect()
                        n.getBoundsInScreen(r)
                        val w = r.width()
                        if (seen.length < 80) seen += "${id.substringAfterLast('/')}:$w,"
                        if (w >= minW) { lastDebug = "windows=${roots.size} ok=$id w=$w visited=$visited"; return true }
                    }
                    for (i in 0 until n.childCount) {
                        val c = n.getChild(i) ?: continue
                        stack.add(c)
                    }
                }
                lastDebug = "windows=${roots.size} visited=$visited seen=$seen minW=$minW"
                false
            } catch (e: Throwable) { lastDebug = "err=${e.message}"; false }
        }
    }
}
