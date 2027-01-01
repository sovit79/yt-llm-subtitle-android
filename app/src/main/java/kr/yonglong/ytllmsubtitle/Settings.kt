package kr.yonglong.ytllmsubtitle

import android.content.Context

data class SubSettings(
    var apiUrl: String = "https://opencode.ai/inference/go/openai/v1",
    var apiKey: String = "",
    var model: String = "deepseek-v4.1-flash",
    var targetLang: String = "auto",
    var sourceLang: String = "auto",
    var style: String = "default",
    var styleCustom: String = "",
    var displayMode: String = "translated", // translated | both | original
    var syncMs: Long = 0L,
    var fontSize: Int = 22,
    /** Overlay background opacity in percent (0 = fully transparent, 100 = solid black). */
    var bgOpacity: Int = 65,
    /** Overlay text color as RRGGBB hex. */
    var textColor: String = "FFFFFF",
    var overlayOn: Boolean = true,
    var preciseSync: Boolean = true,
    var subtitleWidthPct: Int = 92,
    var maxCharsPerLine: Int = 48,
    var ovXFrac: Float = 0f,
    var ovYFrac: Float = 0.12f,   // landscape / fullscreen (from bottom)
    var ovYFracP: Float = 0.72f,  // portrait watch page (from bottom)
    // subscription ("sub") vs own API key ("own")
    var useMode: String = "sub",
    var subToken: String = "",
    var subActive: Boolean = false,
    var subExpiresAt: String = "",
    var subPlan: String = "",
    var appLang: String = "system",
) {
    fun cacheKey(videoId: String): String {
        val eff = effective()
        val host = try { java.net.URL(CueLogic.buildEndpoint(eff.apiUrl)).host } catch (_: Throwable) { eff.apiUrl }
        val styleTag = if (style == "custom") CueLogic.normalizeTitle(styleCustom).take(40) else style
        return "$videoId|$targetLang|$sourceLang|${host}|${eff.model}|$styleTag|${if (preciseSync) "ps1" else "ps0"}"
    }

    /** When subscribed, translation goes through our proxy with the purchase token as the key. */
    fun effective(): SubSettings {
        if (useMode != "sub" || subToken.isBlank()) return this
        return this.copy(
            apiUrl = PROXY_BASE + "/v1",
            apiKey = subToken,
            model = PROXY_MODEL,
        )
    }

    companion object {
        const val PROXY_BASE = "https://yt-llm-subtitle-proxy.sovit79.workers.dev"
        const val PROXY_MODEL = "deepseek-v4.1-flash"
    }
}

object SettingsStore {
    private const val PREFS = "ytsub_prefs"
    private const val KEY = "settings_json"

    fun load(ctx: Context): SubSettings {
        val sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = sp.getString(KEY, null) ?: return SubSettings()
        return try {
            val o = org.json.JSONObject(raw)
            val d = SubSettings()
            SubSettings(
                apiUrl = o.optString("apiUrl", d.apiUrl),
                apiKey = o.optString("apiKey", d.apiKey),
                model = o.optString("model", d.model),
                targetLang = o.optString("targetLang", d.targetLang),
                sourceLang = o.optString("sourceLang", d.sourceLang),
                style = o.optString("style", d.style),
                styleCustom = o.optString("styleCustom", d.styleCustom),
                displayMode = o.optString("displayMode", d.displayMode),
                syncMs = o.optLong("syncMs", d.syncMs),
                fontSize = o.optInt("fontSize", d.fontSize),
                bgOpacity = o.optInt("bgOpacity", d.bgOpacity),
                textColor = o.optString("textColor", d.textColor),
                overlayOn = o.optBoolean("overlayOn", d.overlayOn),
                preciseSync = o.optBoolean("preciseSync", d.preciseSync),
                subtitleWidthPct = o.optInt("subtitleWidthPct", d.subtitleWidthPct),
                maxCharsPerLine = o.optInt("maxCharsPerLine", d.maxCharsPerLine),
                ovXFrac = o.optDouble("ovXFrac", d.ovXFrac.toDouble()).toFloat(),
                ovYFrac = o.optDouble("ovYFrac", d.ovYFrac.toDouble()).toFloat(),
                ovYFracP = o.optDouble("ovYFracP", d.ovYFracP.toDouble()).toFloat(),
                useMode = o.optString("useMode", d.useMode),
                subToken = o.optString("subToken", d.subToken),
                subActive = o.optBoolean("subActive", d.subActive),
                subExpiresAt = o.optString("subExpiresAt", d.subExpiresAt).let { if (it == "null") "" else it },
                subPlan = o.optString("subPlan", d.subPlan),
                appLang = o.optString("appLang", d.appLang),
            )
        } catch (_: Throwable) { SubSettings() }
    }

    fun save(ctx: Context, s: SubSettings) {
        val o = org.json.JSONObject()
        o.put("apiUrl", s.apiUrl)
        o.put("apiKey", s.apiKey)
        o.put("model", s.model)
        o.put("targetLang", s.targetLang)
        o.put("sourceLang", s.sourceLang)
        o.put("style", s.style)
        o.put("styleCustom", s.styleCustom)
        o.put("displayMode", s.displayMode)
        o.put("syncMs", s.syncMs)
        o.put("fontSize", s.fontSize)
        o.put("bgOpacity", s.bgOpacity)
        o.put("textColor", s.textColor)
        o.put("overlayOn", s.overlayOn)
        o.put("preciseSync", s.preciseSync)
        o.put("subtitleWidthPct", s.subtitleWidthPct)
        o.put("maxCharsPerLine", s.maxCharsPerLine)
        o.put("ovXFrac", s.ovXFrac.toDouble())
        o.put("ovYFrac", s.ovYFrac.toDouble())
        o.put("ovYFracP", s.ovYFracP.toDouble())
        o.put("useMode", s.useMode)
        o.put("subToken", s.subToken)
        o.put("subActive", s.subActive)
        o.put("subExpiresAt", s.subExpiresAt)
        o.put("subPlan", s.subPlan)
        o.put("appLang", s.appLang)
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply()
    }

    fun setStatus(ctx: Context, status: String, videoTitle: String = "", progress: String = "") {
        ctx.getSharedPreferences("ytsub_status", Context.MODE_PRIVATE).edit()
            .putString("status", status)
            .putString("videoTitle", videoTitle)
            .putString("progress", progress)
            .apply()
    }

    fun getStatus(ctx: Context): Triple<String, String, String> {
        val sp = ctx.getSharedPreferences("ytsub_status", Context.MODE_PRIVATE)
        return Triple(sp.getString("status", "") ?: "", sp.getString("videoTitle", "") ?: "", sp.getString("progress", "") ?: "")
    }
}
