package kr.yonglong.ytllmsubtitle

import android.content.Context
import org.json.JSONObject

/**
 * UI translations for every language in I18n.LANG_OPTIONS (Korean source keys → localized text).
 * Stored as assets/i18n/<lang>.json (generated); Korean is the source and needs no file.
 */
object I18nData {
    private val cache = java.util.concurrent.ConcurrentHashMap<String, Map<String, String>>()

    @Volatile
    private var loaded = false

    fun isLoaded(): Boolean = loaded

    @Synchronized
    fun init(ctx: Context) {
        if (loaded) return
        try {
            val names = ctx.assets.list("i18n") ?: emptyArray()
            for (n in names) {
                if (!n.endsWith(".json")) continue
                val lang = n.removeSuffix(".json")
                val text = ctx.assets.open("i18n/$n").bufferedReader(Charsets.UTF_8).use { it.readText() }
                val obj = JSONObject(text)
                val m = HashMap<String, String>()
                val it = obj.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    m[k] = obj.optString(k)
                }
                cache[lang] = m
            }
        } catch (_: Throwable) {
            // assets missing -> English fallback map in I18n
        } finally {
            loaded = true
        }
    }

    fun get(lang: String, key: String): String? = cache[lang]?.get(key)
}
