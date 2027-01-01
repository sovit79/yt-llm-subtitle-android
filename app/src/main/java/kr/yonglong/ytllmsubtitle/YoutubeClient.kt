package kr.yonglong.ytllmsubtitle

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class WatchInfo(
    val videoId: String,
    val title: String,
    val defaultAudioLanguage: String,
    val tracks: List<CaptionTrack>,
    val clientVersion: String,
    val lengthSeconds: Long = 0L,
    val author: String = "",
)

data class SearchHit(val videoId: String, val title: String)

object YoutubeClient {
    private val JSON = "application/json; charset=utf-8".toMediaType()
    private const val UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    private const val FALLBACK_CLIENT_VERSION = "2.20261217.00.00"

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun get(url: String, lang: String = "en"): String {
        val req = Request.Builder().url(url)
            .header("User-Agent", UA)
            .header("Accept-Language", "$lang,en;q=0.7")
            .build()
        http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw RuntimeException("HTTP ${res.code}")
            return res.body?.string() ?: ""
        }
    }

    /** Extracts the JS object literal assigned after [marker] with balanced braces. */
    private fun extractObject(html: String, marker: String): JSONObject? {
        val i = html.indexOf(marker)
        if (i < 0) return null
        var start = html.indexOf('{', i + marker.length)
        if (start < 0) return null
        var depth = 0
        var inStr = false
        var esc = false
        var end = -1
        var j = start
        while (j < html.length) {
            val c = html[j]
            if (inStr) {
                if (esc) esc = false
                else if (c == '\\') esc = true
                else if (c == '"') inStr = false
            } else {
                when (c) {
                    '"' -> inStr = true
                    '{' -> depth++
                    '}' -> { depth--; if (depth == 0) { end = j; break } }
                }
            }
            j++
        }
        if (end < 0) return null
        return try { JSONObject(html.substring(start, end + 1)) } catch (_: Throwable) { null }
    }

    suspend fun fetchWatchInfo(videoId: String): WatchInfo? = withContext(Dispatchers.IO) {
        try {
            val html = get("https://www.youtube.com/watch?v=$videoId&hl=en", "en")
            android.util.Log.i("YoutubeClient", "watch $videoId html=${html.length} hasPR=${html.contains("ytInitialPlayerResponse")}")
            val ver = Regex("\"INNERTUBE_CLIENT_VERSION\"\\s*:\\s*\"([^\"]+)\"").find(html)?.groupValues?.get(1)
                ?: FALLBACK_CLIENT_VERSION
            val pr = extractObject(html, "ytInitialPlayerResponse") ?: return@withContext null
            val vd = pr.optJSONObject("videoDetails") ?: JSONObject()
            val title = vd.optString("title", "")
            val dur = vd.optString("lengthSeconds", "")
            if (vd.optString("videoId", videoId) != videoId) return@withContext null
            val defaultAudio = vd.optString("defaultAudioLanguage", "")
            val lengthSec = vd.optString("lengthSeconds", "0").toLongOrNull() ?: 0L
            val author = vd.optString("author", "")
            android.util.Log.i("YoutubeClient", "watch $videoId title=$title tracks=${pr.optJSONObject("captions")?.optJSONObject("playerCaptionsTracklistRenderer")?.optJSONArray("captionTracks")?.length() ?: 0} dflt=$defaultAudio ver=$ver")
            val tracksJson = pr.optJSONObject("captions")
                ?.optJSONObject("playerCaptionsTracklistRenderer")
                ?.optJSONArray("captionTracks") ?: JSONArray()
            val tracks = ArrayList<CaptionTrack>()
            for (k in 0 until tracksJson.length()) {
                val t = tracksJson.optJSONObject(k) ?: continue
                val nameObj = t.optJSONObject("name")
                val name = nameObj?.optString("simpleText", "")
                    ?: nameObj?.optJSONArray("runs")?.optJSONObject(0)?.optString("text", "") ?: ""
                tracks.add(
                    CaptionTrack(
                        languageCode = t.optString("languageCode", ""),
                        kind = t.optString("kind", ""),
                        baseUrl = t.optString("baseUrl", ""),
                        name = name,
                    )
                )
            }
            android.util.Log.i("YoutubeClient", "watch detail $videoId len=$lengthSec author=$author")
            WatchInfo(videoId, title, defaultAudio, tracks, ver, lengthSec, author)
        } catch (e: Throwable) {
            android.util.Log.w("YoutubeClient", "watch info failed $videoId: $e")
            null
        }
    }

    private fun collectVideoRenderers(node: Any?, out: MutableList<SearchHit>, limit: Int) {
        if (out.size >= limit) return
        when (node) {
            is JSONObject -> {
                val vr = node.optJSONObject("videoRenderer")
                if (vr != null) {
                    val id = vr.optString("videoId", "")
                    val titleObj = vr.optJSONObject("title")
                    var title = titleObj?.optString("simpleText", "") ?: ""
                    if (title.isEmpty()) {
                        val runs = titleObj?.optJSONArray("runs")
                        if (runs != null) {
                            val sb = StringBuilder()
                            for (r in 0 until runs.length()) sb.append(runs.optJSONObject(r)?.optString("text", "") ?: "")
                            title = sb.toString()
                        }
                    }
                    if (id.length == 11) out.add(SearchHit(id, title))
                }
                val it = node.keys()
                while (it.hasNext()) {
                    collectVideoRenderers(node.opt(it.next()), out, limit)
                    if (out.size >= limit) return
                }
            }
            is JSONArray -> {
                for (i in 0 until node.length()) {
                    collectVideoRenderers(node.opt(i), out, limit)
                    if (out.size >= limit) return
                }
            }
        }
    }

    suspend fun searchVideos(query: String, limit: Int = 5, clientVersion: String = FALLBACK_CLIENT_VERSION): List<SearchHit> =
        withContext(Dispatchers.IO) {
            try {
                val ctx = JSONObject().put("client", JSONObject()
                    .put("clientName", "WEB")
                    .put("clientVersion", clientVersion)
                    .put("hl", "ko").put("gl", "KR"))
                val body = JSONObject().put("context", ctx).put("query", query).toString().toRequestBody(JSON)
                val req = Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
                    .header("User-Agent", UA)
                    .header("Accept-Language", "ko-KR,ko;q=0.9")
                    .post(body).build()
                http.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) {
                        android.util.Log.w("YoutubeClient", "search HTTP ${res.code}")
                        return@withContext emptyList()
                    }
                    val text = res.body?.string() ?: return@withContext emptyList()
                    val data = JSONObject(text)
                    val out = ArrayList<SearchHit>()
                    collectVideoRenderers(data, out, limit)
                    android.util.Log.i("YoutubeClient", "search hits=${out.map { it.videoId + ":" + it.title.take(20) }}")
                    out
                }
            } catch (e: Throwable) {
                android.util.Log.w("YoutubeClient", "search failed: $e")
                emptyList()
            }
        }

    suspend fun fetchPanelCues(videoId: String, langCode: String, clientVersion: String): List<Cue> =
        withContext(Dispatchers.IO) {
            try {
                val ctx = JSONObject().put("client", JSONObject()
                    .put("clientName", "WEB")
                    .put("clientVersion", clientVersion)
                    .put("hl", CueLogic.pickTranscriptUiLang(langCode))
                    .put("gl", "US"))
                val body = JSONObject()
                    .put("context", ctx)
                    .put("panelId", "PAmodern_transcript_view")
                    .put("params", CueLogic.encodeTranscriptParams(videoId))
                    .toString().toRequestBody(JSON)
                val req = Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/get_panel?prettyPrint=false")
                    .header("User-Agent", UA)
                    .header("Content-Type", "application/json")
                    .post(body).build()
                http.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) {
                        android.util.Log.w("YoutubeClient", "panel HTTP ${res.code} lang=$langCode")
                        return@withContext emptyList()
                    }
                    val text = res.body?.string() ?: return@withContext emptyList()
                    val data = JSONObject(text)
                    val parsed = CueLogic.parseTranscriptPanel(data)
                    android.util.Log.i("YoutubeClient", "panel lang=$langCode len=${text.length} cues=${parsed.size} keys=${data.keys().asSequence().toList()}")
                    parsed
                }
            } catch (e: Throwable) {
                android.util.Log.w("YoutubeClient", "panel failed: $e")
                emptyList()
            }
        }
}
