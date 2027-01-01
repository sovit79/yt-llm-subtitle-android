package kr.yonglong.ytllmsubtitle

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

data class CachedSub(
    val cues: List<Cue>,
    val translations: List<String>,
    val targetLang: String,
    val sourceLangCode: String,
    val completed: Boolean,
)

object TranslationStore {
    private fun dir(ctx: Context): File = File(ctx.filesDir, "ytcache").apply { mkdirs() }
    private fun file(ctx: Context, key: String): File {
        val h = MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir(ctx), h.take(32) + ".json")
    }

    fun load(ctx: Context, key: String): CachedSub? {
        val f = file(ctx, key)
        if (!f.exists()) return null
        return try {
            val o = JSONObject(f.readText())
            if (o.optString("key") != key) return null
            val cj = o.optJSONArray("cues") ?: return null
            val cues = ArrayList<Cue>()
            for (i in 0 until cj.length()) {
                val c = cj.optJSONObject(i)
                cues.add(Cue(c.optLong("s"), c.optLong("e"), c.optString("t")))
            }
            val tj = o.optJSONArray("translations") ?: JSONArray()
            val tr = ArrayList<String>()
            for (i in 0 until tj.length()) tr.add(tj.optString(i, ""))
            while (tr.size < cues.size) tr.add("")
            CachedSub(cues, tr, o.optString("targetLang", "ko"), o.optString("sourceLangCode", ""), o.optBoolean("completed", false))
        } catch (_: Throwable) { null }
    }

    fun save(ctx: Context, key: String, cues: List<Cue>, translations: List<String>, targetLang: String, sourceLangCode: String, completed: Boolean) {
        try {
            val o = JSONObject()
            o.put("key", key)
            o.put("targetLang", targetLang)
            o.put("sourceLangCode", sourceLangCode)
            o.put("completed", completed)
            val cj = JSONArray()
            for (c in cues) cj.put(JSONObject().put("s", c.start).put("e", c.end).put("t", c.text))
            o.put("cues", cj)
            val tj = JSONArray()
            for (t in translations) tj.put(t)
            o.put("translations", tj)
            file(ctx, key).writeText(o.toString())
        } catch (_: Throwable) { }
    }

    /** Deletes every cached cue/translation file. Returns the number of files removed. */
    fun clearAll(ctx: Context): Int {
        return try {
            val files = dir(ctx).listFiles() ?: return 0
            var n = 0
            for (f in files) if (f.name.endsWith(".json") && f.delete()) n++
            n
        } catch (_: Throwable) { 0 }
    }
}

/** Cross-video sentence cache: same source line + target lang + model is
 *  never sent to the LLM twice (saves API cost on repeated intros/outros). */
object SentenceStore {
    private const val MAX_ENTRIES = 4000
    private fun file(ctx: Context): File = File(ctx.filesDir, "ytcache").let {
        it.mkdirs(); File(it, "sentences.json")
    }
    private var cache: MutableMap<String, String>? = null

    private fun key(text: String, targetLang: String, model: String): String {
        val norm = text.trim().replace(Regex("\\s+"), " ")
        return "$targetLang|$model|$norm"
    }

    private fun load(ctx: Context): MutableMap<String, String> {
        cache?.let { return it }
        val m = LinkedHashMap<String, String>()
        try {
            val f = file(ctx)
            if (f.exists()) {
                val o = JSONObject(f.readText())
                for (k in o.keys()) m[k] = o.optString(k, "")
            }
        } catch (_: Throwable) { }
        cache = m
        return m
    }

    fun get(ctx: Context, text: String, targetLang: String, model: String): String? {
        val v = load(ctx)[key(text, targetLang, model)]
        return if (v.isNullOrBlank()) null else v
    }

    fun put(ctx: Context, text: String, targetLang: String, model: String, translated: String) {
        if (translated.isBlank()) return
        val m = load(ctx)
        m[key(text, targetLang, model)] = translated
        // trim oldest when over the cap
        while (m.size > MAX_ENTRIES) {
            val it = m.keys.iterator()
            if (!it.hasNext()) break
            it.next(); it.remove()
        }
        try {
            val o = JSONObject()
            for ((k, v) in m) o.put(k, v)
            file(ctx).writeText(o.toString())
        } catch (_: Throwable) { }
    }

    fun clear(ctx: Context) {
        cache = null
        try { file(ctx).delete() } catch (_: Throwable) { }
    }
}

class Translator(private val ctx: Context) {
    private val noReasoning = AtomicBoolean(false)

    private fun isReasoningRejected(code: Int, msg: String): Boolean =
        (code == 400 || code == 422) && Regex("reasoning_effort|unsupported param|not support reasoning|unknown field|extra inputs", RegexOption.IGNORE_CASE).containsMatchIn(msg)

    private fun callOnce(s: SubSettings, system: String, user: String): String {
        val endpoint = CueLogic.buildEndpoint(s.apiUrl)
        if (endpoint.isEmpty()) throw RuntimeException(I18n.t("LLM 서버 주소가 비어 있습니다."))
        val key = s.apiKey.trim().trim('"', '\'').removePrefix("Bearer ").replace("\\s+".toRegex(), "")
        if (key.isEmpty()) throw RuntimeException(I18n.t("API 키가 비어 있습니다."))
        val body = JSONObject().apply {
            put("model", s.model.trim())
            put("temperature", 0.2)
            put("stream", false)
            val msgs = JSONArray()
            msgs.put(JSONObject().put("role", "system").put("content", system))
            msgs.put(JSONObject().put("role", "user").put("content", user))
            put("messages", msgs)
            if (!noReasoning.get()) put("reasoning_effort", "none")
        }.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val rb = Request.Builder().url(endpoint).post(body)
            .header("Authorization", "Bearer $key")
            .header("User-Agent", "AIJaumak-Android/1.0")
        if (CueLogic.isOpencodeEndpoint(endpoint)) {
            rb.header("x-opencode-session", "ses_" + java.lang.Long.toString(System.currentTimeMillis(), 36))
        }
        YoutubeClient.http.newCall(rb.build()).execute().use { res ->
            val text = res.body?.string() ?: ""
            if (!res.isSuccessful) {
                if (isReasoningRejected(res.code, text) && noReasoning.compareAndSet(false, true)) {
                    return callOnce(s, system, user)
                }
                val detail = try { JSONObject(text).optJSONObject("error")?.optString("message", "") ?: "" } catch (_: Throwable) { "" }
                val hint = when (res.code) {
                    401, 403 -> I18n.t("API 키/권한을 확인하세요.")
                    402 -> I18n.t("잔액/크레딧이 부족합니다.")
                    429 -> I18n.t("요청이 많아 제한됐습니다. 잠시 후 다시 시도하세요.")
                    else -> ""
                }
                val base = if (I18n.lang == "ko") "LLM 오류" else "LLM error"
                throw RuntimeException("$base HTTP ${res.code} ${if (detail.isNotBlank()) detail.take(160) else ""} $hint".trim())
            }
            val data = JSONObject(text)
            val content = data.optJSONArray("choices")?.optJSONObject(0)
                ?.optJSONObject("message")?.optString("content", "") ?: ""
            if (content.isBlank()) throw RuntimeException(I18n.t("LLM 응답이 비어 있습니다."))
            return content
        }
    }

    private suspend fun callWithRetry(s: SubSettings, system: String, user: String): String = withContext(Dispatchers.IO) {
        var lastError: Throwable? = null
        var attempt = 0
        while (attempt < 6) {
            try {
                return@withContext callOnce(s, system, user)
            } catch (e: Throwable) {
                lastError = e
                val m = e.message ?: ""
                val code = Regex("HTTP (\\d{3})").find(m)?.groupValues?.get(1)?.toIntOrNull()
                if (code == 429) {
                    // Per-license concurrency limit: the proxy frees a slot when the previous request
                    // finishes, so wait a bit and try again instead of failing the chunk.
                    val wait = listOf(4_000L, 10_000L, 20_000L, 30_000L, 45_000L).getOrElse(attempt) { 60_000L }
                    delay(wait + (0L..3000L).random())
                    attempt++
                    continue
                }
                if (code != null && code in 400..499) throw e
                delay(700L * (attempt + 1))
                attempt++
            }
        }
        throw lastError ?: RuntimeException(I18n.t("LLM 요청 실패"))
    }

    /**
     * Translates [cues] with LLM, resuming from [initial] (partial/cached results).
     * [onProgress] receives (doneLineCount, totalLines, completedChunkCount, totalChunks).
     */
    suspend fun translate(
        s: SubSettings,
        cues: List<Cue>,
        initial: List<String>,
        startIndex: Int,
        sourceLangCode: String,
        onProgress: (doneLines: Int, doneChunks: Int, totalChunks: Int) -> Unit,
        onPartial: (List<String>) -> Unit,
    ): List<String> = coroutineScope {
        val n = cues.size
        val translations = MutableList(n) { i -> initial.getOrElse(i) { "" } }
        // Cross-video sentence cache: fill known lines first (no LLM call).
        val effModel = s.effective().model
        val effTarget = CueLogic.resolveLang(s.targetLang)
        for (i in 0 until n) {
            if (translations[i].isEmpty()) {
                SentenceStore.get(ctx, cues[i].text, effTarget, effModel)?.let { translations[i] = it }
            }
        }
        val pending = (0 until n).filter { translations[it].isEmpty() }
        if (pending.isEmpty()) {
            onProgress(n, 0, 0)
            return@coroutineScope translations
        }
        val pendingSet = pending.toSet()
        // Build plan over the full cue list starting at current playback, keep only pending indices.
        val fullPlan = CueLogic.buildChunkPlan(cues, startIndex)
        val chunks = ArrayList<List<Int>>()
        for (ch in fullPlan) {
            val p = ch.filter { it in pendingSet }
            if (p.isNotEmpty()) chunks.add(p)
        }
        val system = CueLogic.buildSystemPrompt(
            CueLogic.langName(CueLogic.resolveLang(s.targetLang)),
            if (sourceLangCode.isNotBlank()) CueLogic.langName(sourceLangCode) else "",
            CueLogic.stylePrompt(s.style, s.styleCustom)
        )
        val doneLines = AtomicInteger(n - pending.size)
        val doneChunks = AtomicInteger(0)
        onProgress(doneLines.get(), 0, chunks.size)
        val total = chunks.size
        val queue = java.util.concurrent.ConcurrentLinkedQueue<Int>()
        for (i in chunks.indices) queue.add(i)
        val workerCount = minOf(4, chunks.size)
        val errors = java.util.Collections.synchronizedList(ArrayList<String>())
        coroutineScope {
            val workers = (0 until workerCount).map {
                async(Dispatchers.IO) {
                    while (true) {
                        val ci = queue.poll() ?: break
                        val indices = chunks[ci]
                        val texts = indices.associateWith { cues[it].text }
                        val user = CueLogic.buildUserPrompt(indices, texts)
                        val t0 = android.os.SystemClock.elapsedRealtime()
                        try {
                            val reply = callWithRetry(s, system, user)
                            val (map, err) = CueLogic.parseLLMResponse(reply, indices)
                            if (map == null) {
                                // one retry with the error hint appended
                                val reply2 = callWithRetry(s, system, user + "\n\nPrevious answer was invalid: $err")
                                val (map2, err2) = CueLogic.parseLLMResponse(reply2, indices)
                                if (map2 == null) { errors.add(err2 ?: err ?: I18n.t("파싱 실패")); continue }
                                synchronized(translations) { for ((k, v) in map2) translations[k] = v }
                                for ((k, v) in map2) {
                                    SentenceStore.put(ctx, cues[k].text, effTarget, effModel, v)
                                }
                            } else {
                                synchronized(translations) { for ((k, v) in map) translations[k] = v }
                                for ((k, v) in map) {
                                    SentenceStore.put(ctx, cues[k].text, effTarget, effModel, v)
                                }
                            }
                            doneChunks.incrementAndGet()
                            android.util.Log.i("Translator", "chunk ${indices.size} lines in ${android.os.SystemClock.elapsedRealtime() - t0}ms")
                            synchronized(translations) {
                                doneLines.addAndGet(indices.count { translations[it].isNotEmpty() })
                                onProgress(doneLines.get(), doneChunks.get(), total)
                                onPartial(translations.toList())
                            }
                        } catch (e: Throwable) {
                            errors.add(e.message ?: I18n.t("LLM 요청 실패"))
                            android.util.Log.w("Translator", "chunk failed (${indices.size} lines): ${e.message}")
                        }
                    }
                }
            }
            workers.awaitAll()
        }
        if (errors.isNotEmpty() && translations.any { it.isEmpty() }) {
            // partial results are still usable; report via exception only when nothing succeeded
            if (translations.all { it.isEmpty() }) throw RuntimeException(errors.first())
        }
        translations
    }
}
