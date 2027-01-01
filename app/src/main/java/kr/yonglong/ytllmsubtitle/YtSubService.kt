package kr.yonglong.ytllmsubtitle

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicLong

class YtSubService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var overlay: SubtitleOverlay
    private lateinit var translator: Translator
    @Volatile private var settings: SubSettings = SubSettings()

    // media session snapshot
    @Volatile private var sessionPlaying = false
    @Volatile private var sessionPosMs = 0L
    @Volatile private var sessionPosUpdated = 0L
    @Volatile private var sessionSpeed = 1f
    @Volatile private var sessionExists = false
    @Volatile private var sessionTitle = ""

    // current video state
    @Volatile private var videoId: String = ""
    @Volatile private var cues: List<Cue> = emptyList()
    @Volatile private var translations: List<String> = emptyList()
    @Volatile private var analysisJob: Job? = null
    @Volatile private var lastStatusText = ""
    @Volatile private var sessionDurationMs: Long = 0L
    @Volatile private var sessionArtist: String = ""
    @Volatile private var sessionHintId: String? = null
    @Volatile private var analysisForTitle: String = ""
    @Volatile private var pendingTicks: Int = 0
    @Volatile private var lastOverlayEnabled: Boolean = true
    /** Length (ms) of the video we resolved last — used to ignore title-only changes for the same video. */
    @Volatile private var resolvedDurMs: Long = 0L
    /** True while a shared video is being loaded; pollLoop must not cancel it with its own analysis. */
    @Volatile private var manualShareActive: Boolean = false
    @Volatile private var shareGen: Int = 0
    private var lastDebugLog = 0L
    private var lastPlayerCheck = 0L
    @Volatile private var playerOnCached = true
    private val lastOverlayKey = AtomicLong(0)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        settings = SettingsStore.load(this)
        I18n.lang = I18n.resolve(settings.appLang)
        translator = Translator(this)
        overlay = SubtitleOverlay(this, { toggleSubtitles() }, { x, yLand, yPort ->
            settings = settings.copy(ovXFrac = x, ovYFrac = yLand, ovYFracP = yPort)
            SettingsStore.save(this, settings)
        }, onDismiss = { stopSubtitles() })
        overlay.xFrac = settings.ovXFrac
        overlay.yFrac = settings.ovYFrac
        overlay.yFracP = settings.ovYFracP
        overlay.enabled = settings.overlayOn
        overlay.setFontSize(settings.fontSize)
        overlay.setAppearance(settings.bgOpacity, settings.textColor)
        overlay.setSubtitleLayout(settings.subtitleWidthPct, settings.maxCharsPerLine)
        createChannel()
        startForeground(NOTIF_ID, buildNotification(I18n.t("유튜브를 열고 영상을 재생하세요")))
        overlay.attach()
        registerPrefsListener()
        lastHandledShare = getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).getString("handled_share", "") ?: ""
        checkPendingShare()
        pollLoop()
        clockLoop()
    }

    private val prefsListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == "settings_json") applySettings()
        if (key == "pending_video") checkPendingShare()
    }

    private fun registerPrefsListener() {
        getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).registerOnSharedPreferenceChangeListener(prefsListener)
    }

    private var lastHandledShare: String = ""

    private fun checkPendingShare() {
        val raw = getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).getString("pending_video", null) ?: return
        if (raw == lastHandledShare) return
        val id = raw.substringBefore("|")
        if (!Regex("^[A-Za-z0-9_-]{11}$").matches(id)) return
        lastHandledShare = raw
        getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).edit().putString("handled_share", raw).apply()
        startManualShare(id)
    }

    private fun applySettings() {
        val old = settings
        settings = SettingsStore.load(this)
        I18n.lang = I18n.resolve(settings.appLang)
        overlay.enabled = settings.overlayOn
        overlay.setFontSize(settings.fontSize)
        overlay.setAppearance(settings.bgOpacity, settings.textColor)
        overlay.setSubtitleLayout(settings.subtitleWidthPct, settings.maxCharsPerLine)
        overlay.setPosition(settings.ovXFrac, settings.ovYFrac, settings.ovYFracP)
        lastOverlayKey.set(0)
        // Sync offset / display mode must take effect on the current cue
        // immediately, even while the settings screen is in front (YouTube
        // not "visible"), so re-render now instead of waiting for clockLoop.
        if (old.syncMs != settings.syncMs || old.displayMode != settings.displayMode) {
            renderCurrentCue()
        }
        // cache key relevant settings changed → re-analyze current video.
        // Also re-analyze when the subscription just became active (purchase finished while a video was open).
        // Pass the already-resolved video id as the hint so a localized title doesn't force a title search.
        val cacheChanged = old.cacheKey(videoId) != settings.cacheKey(videoId)
        val subJustActivated = !old.subActive && settings.subActive
        if ((cacheChanged || subJustActivated) && sessionTitle.isNotEmpty()) {
            startAnalysis(sessionTitle, videoId.ifBlank { sessionHintId }, sessionDurationMs, sessionArtist)
        }
    }

    private fun toggleSubtitles() {
        settings.overlayOn = !settings.overlayOn
        SettingsStore.save(this, settings)
        overlay.enabled = settings.overlayOn
    }

    /** Dragging the floating '자막' pill down to the bottom edge turns the subtitle service off. */
    private fun stopSubtitles() {
        stopSelf()
    }

    /** Settings → '현재 영상 다시 분석': drop the current result and run the analysis again. */
    fun reanalyze() {
        if (sessionTitle.isBlank()) {
            val msg = I18n.t("유튜브에서 영상을 재생한 뒤 다시 시도해 주세요")
            notifyStatus(msg); SettingsStore.setStatus(this, msg, "", "")
            return
        }
        manualShareActive = false
        pendingTicks = 0
        analysisForTitle = sessionTitle
        startAnalysis(sessionTitle, videoId.ifBlank { sessionHintId }, sessionDurationMs, sessionArtist)
    }

    private fun createChannel() {
        val ch = NotificationChannel(CHANNEL_ID, I18n.t("AI 자막 리번역"), NotificationManager.IMPORTANCE_LOW)
        ch.description = I18n.t("유튜브 앱 위에 번역 자막을 표시합니다")
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, YtSubService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val openYt = PendingIntent.getActivity(
            this, 2, youtubeLaunchIntent(this),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(I18n.t("AI 자막 리번역"))
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, I18n.t("유튜브 열기"), openYt).build())
            .addAction(Notification.Action.Builder(null, I18n.t("중지"), stop).build())
            .build()
    }

    private fun notifyStatus(text: String) {
        if (text == lastStatusText) return
        lastStatusText = text
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification(text))
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        overlay.onDisplayChanged()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        checkPendingShare()
        return START_STICKY
    }

    override fun onDestroy() {
        instance = null
        try {
            getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).unregisterOnSharedPreferenceChangeListener(prefsListener)
        } catch (_: Throwable) {}
        analysisJob?.cancel()
        overlay.detach()
        scope.cancel()
        super.onDestroy()
    }

    private fun sessionManager(): MediaSessionManager = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager

    private fun ytController(): MediaController? {
        return try {
            val cn = ComponentName(this, YtSubNotificationListener::class.java)
            val list = sessionManager().getActiveSessions(cn)
            list.firstOrNull { it.packageName == YT_PACKAGE }
        } catch (e: SecurityException) {
            notifyStatus(I18n.t("알림 접근 권한이 필요합니다 (앱에서 권한 켜기)"))
            null
        } catch (_: Throwable) { null }
    }

    private fun pollLoop() {
        scope.launch {
            while (isActive) {
                try {
                    val ctrl = ytController()
                    if (ctrl == null) {
                        sessionExists = false
                        sessionTitle = ""
                        sessionPlaying = false
                        analysisForTitle = ""
                    } else {
                        sessionExists = true
                        val ps = ctrl.playbackState
                        if (ps != null) {
                            val playing = ps.state == PlaybackState.STATE_PLAYING
                            val speed = (if (ps.playbackSpeed > 0f) ps.playbackSpeed else 1f)
                            val newPos = maxOf(0L, ps.position)
                            val newUpd = ps.lastPositionUpdateTime
                            // Re-anchor on EVERY poll (up to 700ms freshness): YouTube's
                            // MediaSession position/update-time can go stale for tens of
                            // seconds while playback continues (fold7 measured +112s age,
                            // position frozen). Extrapolating from a stale snapshot then
                            // runs ahead of the spoken line — the 1s-late symptom.
                            // Extrapolation stays correct between polls, and periodic
                            // re-anchoring keeps the error bounded to the poll interval.
                            sessionPlaying = playing
                            sessionPosMs = newPos
                            sessionPosUpdated = newUpd
                            sessionSpeed = speed
                            if (playing) {
                                val now = SystemClock.elapsedRealtime()
                                if (now - newUpd > 5000L) {
                                    // Snapshot is old but playback claims PLAYING: treat the
                                    // snapshot as taken NOW (bounded jitter <= poll interval).
                                    sessionPosUpdated = now
                                    Log.i(TAG, "stale media pos reanchored: pos=$newPos age=${now - newUpd}ms")
                                }
                            }
                        }
                        val md = ctrl.metadata
                        val t = md?.getString(MediaMetadata.METADATA_KEY_TITLE)
                            ?: md?.description?.title?.toString() ?: ""
                        if (t.isNotBlank() && t != sessionTitle) {
                            val prevTitle = sessionTitle
                            val durNow = md?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
                            val artistNow = md?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
                                ?: md?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: ""
                            // YouTube swaps the MediaSession title between the original title and its localized
                            // translation for the SAME video (after returning from another app, after an ad, ...).
                            // Same duration + playback still running = title-only change: keep the cues we have and
                            // remember the new title so later sessions resolve it instantly instead of failing the search.
                            val artistSame = artistNow.isBlank() || sessionArtist.isBlank() ||
                                CueLogic.normalizeTitle(artistNow) == CueLogic.normalizeTitle(sessionArtist)
                            val sameVideo = videoId.isNotBlank() && resolvedDurMs > 0 && durNow > 0 &&
                                kotlin.math.abs(durNow - resolvedDurMs) <= 2000 && currentTimeMs() > 2500 && artistSame
                            sessionTitle = t
                            sessionDurationMs = durNow
                            sessionArtist = artistNow
                            pendingTicks = 0
                            if (sameVideo) {
                                analysisForTitle = t
                                saveTitleMap(t, videoId)
                                Log.i(TAG, "title flip for same video vid=$videoId dur=$durNow: '$prevTitle' -> '$t'")
                            } else {
                                val mediaId = md?.getString(MediaMetadata.METADATA_KEY_MEDIA_ID)
                                var hintId = if (mediaId != null && ID_RE.matches(mediaId)) mediaId else null
                                if (hintId == null && md != null) {
                                    for (k in md.keySet()) {
                                        if (k.startsWith("android.media.metadata.") && k != MediaMetadata.METADATA_KEY_MEDIA_ID) continue
                                        val v = md.getString(k) ?: continue
                                        if (ID_RE.matches(v)) { hintId = v; break }
                                        val m = ID_RE.find(v)?.value
                                        if (m != null) { hintId = m; break }
                                    }
                                }
                                sessionHintId = hintId
                                Log.i(TAG, "media session title=$t mediaId=$mediaId dur=$sessionDurationMs artist=$sessionArtist hint=$hintId")
                            }
                        }
                        if (t.isNotBlank() && t == sessionTitle && analysisForTitle != t && !manualShareActive) {
                            pendingTicks++
                            if (pendingTicks >= 2) {
                                val dm = resources.displayMetrics
                                val visible = if (YtSubAccessibilityService.connected) {
                                    YtSubAccessibilityService.isPlayerVisible(dm.widthPixels, dm.heightPixels)
                                } else true
                                if (visible) {
                                    analysisForTitle = t
                                    Log.i(TAG, "player visible → start analysis for: $t")
                                    startAnalysis(t, sessionHintId, sessionDurationMs, sessionArtist)
                                }
                            }
                        }
                    }
                } catch (e: Throwable) {
                    Log.w(TAG, "poll error", e)
                }
                delay(700)
            }
        }
    }

    private fun youtubeVisible(): Boolean {
        return if (YtSubAccessibilityService.connected) {
            YtSubAccessibilityService.activePackage() == YT_PACKAGE ||
                YtSubAccessibilityService.foregroundPackage == YT_PACKAGE
        } else sessionExists
    }

    private fun currentTimeMs(): Long {
        if (!sessionPlaying) return sessionPosMs
        val elapsed = SystemClock.elapsedRealtime() - sessionPosUpdated
        return sessionPosMs + (elapsed * sessionSpeed).toLong()
    }

    /** Recompute the cue at (playback position + sync offset) and show it now. */
    private fun renderCurrentCue() {
        val t = currentTimeMs() + settings.syncMs
        val cs = cues
        val cue = CueLogic.findCueAt(cs, maxOf(0L, t))
        if (cue == null) {
            overlay.setText("", "", settings.displayMode)
        } else {
            val idx = cs.indexOf(cue)
            val tr = translations.getOrElse(idx) { "" }
            overlay.setText(cue.text, tr, settings.displayMode)
        }
    }

    private fun clockLoop() {
        scope.launch {
            while (isActive) {
                try {
                    val nowT = SystemClock.elapsedRealtime()
                    if (nowT - lastPlayerCheck > 450) {
                        lastPlayerCheck = nowT
                        overlay.updateIfScreenChanged()
                        playerOnCached = if (YtSubAccessibilityService.connected) {
                            val (swp, shp) = overlay.screenSize()
                            YtSubAccessibilityService.isPlayerVisible(swp, shp)
                        } else true
                    }
                    val playerOn = playerOnCached
                    val visible = sessionExists && youtubeVisible() && playerOn
                    val want = visible && settings.overlayOn
                    if (want != lastOverlayEnabled) {
                        lastOverlayEnabled = want
                        overlay.enabled = want
                    }
                    val nowDbg = SystemClock.elapsedRealtime()
                    if (nowDbg - lastDebugLog > 4000) {
                        lastDebugLog = nowDbg
                        Log.i(TAG, "clock sess=$sessionExists vis=${youtubeVisible()} player=$playerOn want=$want t=${currentTimeMs()} active=${YtSubAccessibilityService.activePackage()} cues=${cues.size} pdbg=${YtSubAccessibilityService.lastDebug}")
                    }
                    // Render whenever a session exists, not only when YouTube
                    // is foreground: overlay.enabled already gates visibility,
                    // and gating the text update made sync-offset changes
                    // appear dead while adjusting them in settings/split view.
                    if (sessionExists) renderCurrentCue()
                } catch (_: Throwable) {}
                delay(80)
            }
        }
    }

    private fun startAnalysis(title: String, hintId: String?, durationMs: Long = 0L, artist: String = "") {
        analysisJob?.cancel()
        cues = emptyList()
        translations = emptyList()
        finalTranslationsRef.set(null)
        videoId = ""
        resolvedDurMs = 0L
        notifyStatus(I18n.t("영상 분석 중…"))
        SettingsStore.setStatus(this, I18n.t("영상 분석 중…"), title, "")
        analysisJob = scope.launch {
            try {
                analyze(title, hintId, durationMs, artist)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Throwable) {
                val msg = I18n.t("오류:") + " " + (e.message ?: e.javaClass.simpleName)
                notifyStatus(msg)
                SettingsStore.setStatus(this@YtSubService, msg, title, "")
                Log.w(TAG, "analysis error", e)
            }
        }
    }

    private suspend fun analyze(title: String, hintId: String?, durationMs: Long, artist: String) {
        var vid = ""
        var info: WatchInfo? = null
        fun durOk(w: WatchInfo): Boolean {
            if (durationMs <= 0 || w.lengthSeconds <= 0) return false
            val tol = maxOf(4000L, (durationMs * 0.004).toLong())
            return kotlin.math.abs(w.lengthSeconds * 1000 - durationMs) <= tol
        }
        fun authorOk(w: WatchInfo): Boolean {
            val a = CueLogic.normalizeTitle(artist)
            val b = CueLogic.normalizeTitle(w.author)
            if (a.isEmpty() || b.isEmpty()) return false
            return a == b || a.contains(b) || b.contains(a)
        }
        fun titleOk(w: WatchInfo): Boolean = CueLogic.normalizeTitle(w.title) == CueLogic.normalizeTitle(title)

        // 1) video id hint from media metadata
        if (hintId != null) {
            val wi = YoutubeClient.fetchWatchInfo(hintId)
            if (wi != null && (titleOk(wi) || durOk(wi) || authorOk(wi))) { vid = hintId; info = wi }
        }
        // 2) remembered mapping (localized title -> video id) from earlier manual shares
        if (vid.isEmpty()) {
            val remembered = loadTitleMap()[CueLogic.normalizeTitle(title)]
            if (remembered != null) {
                val wi = YoutubeClient.fetchWatchInfo(remembered)
                if (wi != null && (titleOk(wi) || durOk(wi) || authorOk(wi))) { vid = remembered; info = wi }
            }
        }
        // 2b) localized MediaSession titles are not searchable — match a previously resolved video by
        // exact duration + channel name instead. MediaSession DURATION on some videos is wrong
        // (T227: 1672s vs real 8532s); when it mismatches nothing, keep the last resolved video
        // whose channel matches (hint/title_map above already covered exact mappings).
        if (vid.isEmpty() && durationMs > 0) {
            val byDur = findVidByDuration(durationMs, artist)
            if (byDur != null) {
                val wi = YoutubeClient.fetchWatchInfo(byDur)
                if (wi != null && durOk(wi)) {
                    vid = byDur; info = wi
                    Log.i(TAG, "duration+channel pick=$vid dur=${durOk(wi)}")
                }
            }
        }
        // 2c) T255: if nothing matched yet, fall back to the session-hint / title_map
        // id with only a sanity check (must fetch a WatchInfo). A title_map entry was
        // resolved earlier (e.g. by manual share); trusting it recovers QUICK_START
        // re-analysis without requiring the unreliable MediaSession duration/title.
        if (vid.isEmpty()) {
            val fallbackId = sessionHintId ?: hintId ?: loadTitleMap()[CueLogic.normalizeTitle(title)]
            if (fallbackId != null) {
                val wi = YoutubeClient.fetchWatchInfo(fallbackId)
                if (wi != null) {
                    vid = fallbackId; info = wi
                    Log.i(TAG, "hint/title_map fallback pick=$vid (durOk=${durOk(wi)} titleOk=${titleOk(wi)} authorOk=${authorOk(wi)})")
                }
            }
        }
        // 3) search by (possibly localized) title and match by exact title or duration
        if (vid.isEmpty()) {
            val hits = YoutubeClient.searchVideos(title, 5)
            Log.i(TAG, "search '$title' hits=${hits.map { it.videoId }}")
            val fetched = ArrayList<Pair<SearchHit, WatchInfo>>()
            for (h in hits) {
                val wi = YoutubeClient.fetchWatchInfo(h.videoId)
                if (wi != null) fetched.add(h to wi)
                if (fetched.size >= 5) break
            }
            val chosen = fetched.firstOrNull { (_, w) -> titleOk(w) && durOk(w) }
                ?: fetched.firstOrNull { (_, w) -> titleOk(w) }
                ?: fetched.firstOrNull { (_, w) -> durOk(w) }
            chosen?.let { (_, w) -> Log.i(TAG, "search candidates=" + fetched.map { "${it.first.videoId}:len=${it.second.lengthSeconds}:sameDur=${durOk(it.second)}:sameTitle=${titleOk(it.second)}" }) }
            if (chosen != null) {
                vid = chosen.first.videoId
                info = chosen.second
                Log.i(TAG, "resolution pick=$vid dur=${info?.let { durOk(it) }} author=${info?.let { authorOk(it) }} title=${info?.let { titleOk(it) }}")
            } else {
                Log.i(TAG, "resolution failed: no candidate matched title/duration for '$title'")
            }
        }
        // 4) fallback: the localized title is often not searchable — search the channel name and match by duration
        if (vid.isEmpty() && artist.isNotBlank()) {
            val hits2 = YoutubeClient.searchVideos(artist, 5)
            Log.i(TAG, "artist search '$artist' hits=${hits2.map { it.videoId }}")
            val fetched2 = ArrayList<Pair<SearchHit, WatchInfo>>()
            for (h in hits2) {
                val wi = YoutubeClient.fetchWatchInfo(h.videoId)
                if (wi != null) fetched2.add(h to wi)
                if (fetched2.size >= 5) break
            }
            val pick2 = fetched2.firstOrNull { (_, w) -> durOk(w) && titleOk(w) }
                ?: fetched2.firstOrNull { (_, w) -> durOk(w) }
            if (pick2 != null) {
                vid = pick2.first.videoId
                info = pick2.second
                Log.i(TAG, "artist pick=$vid dur=${durOk(pick2.second)} title=${titleOk(pick2.second)}")
            }
        }
        if (vid.isEmpty() || info == null) {
            val msg = I18n.t("영상 자동 인식 실패 · 유튜브 공유 → AI 자막 리번역 선택")
            notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
            return
        }
        // Remember this localized title → vid so later re-analyses (language change, replay) skip the search.
        saveTitleMap(title, vid)
        sessionHintId = vid
        processVideo(vid, info, title)
    }

    private suspend fun analyzeManual(vid: String, gen: Int) {
        val title = sessionTitle
        try {
            val info = YoutubeClient.fetchWatchInfo(vid)
            if (info == null) {
                val msg = I18n.t("공유된 영상 페이지를 불러오지 못했습니다")
                notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
                return
            }
            if (title.isNotBlank()) saveTitleMap(title, vid)
            // The share solved the video id: keep it as the hint so a later re-analysis (e.g. after a
            // language change) can't fall back to the unreliable localized-title search.
            sessionHintId = vid
            processVideo(vid, info, title.ifBlank { info.title })
            analysisForTitle = sessionTitle
        } finally {
            if (shareGen == gen) manualShareActive = false
        }
    }

    private suspend fun processVideo(vid: String, info: WatchInfo, title: String) {
        videoId = vid
        resolvedDurMs = info.lengthSeconds * 1000L
        rememberVid(vid, info.lengthSeconds, info.author)
        if (!settings.canStart()) {
            val msg = I18n.t("구독·크레딧 키·내 API 키 중 하나가 필요합니다 · 설정에서 확인해 주세요")
            notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
            return
        }
        val srcLang = settings.sourceLang
        Log.i(TAG, "resolved video=$vid title=${info.title} tracks=${info.tracks.map { it.languageCode + "/" + it.kind }}")
        val track = CueLogic.pickTrack(info.tracks, srcLang, info.defaultAudioLanguage, info.title)
        Log.i(TAG, "picked track=${track?.languageCode} kind=${track?.kind}")
        if (track == null) {
            val msg = I18n.t("자막 트랙이 있는 영상이 아닙니다")
            notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
            return
        }
        val eff = settings.effective()
        val key = eff.cacheKey(vid)
        var cached = TranslationStore.load(this, key)
        var useCues: List<Cue>
        if (cached != null && cached.cues.isNotEmpty()) {
            useCues = cached.cues
        } else {
            val langName = CueLogic.langName(track.languageCode)
            notifyStatus(I18n.t("자막 가져오는 중…") + " (${langName})")
            SettingsStore.setStatus(this, I18n.t("자막 가져오는 중…"), title, "")
            val raw = YoutubeClient.fetchPanelCues(vid, track.languageCode, info.clientVersion)
            if (raw.isEmpty()) {
                val msg = I18n.t("자막을 가져오지 못했습니다 (이 영상에 자막 없음)")
                notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
                return
            }
            useCues = if (settings.preciseSync) CueLogic.refineCuesForSync(raw) else raw
        }
        val targetCode = CueLogic.resolveLang(settings.targetLang)
        val same = isSameLanguage(track.languageCode, targetCode)
        cues = useCues
        translations = if (cached != null) cached.translations.toMutableList() else MutableList(useCues.size) { "" }
        if (same) {
            translations = useCues.map { it.text }
            // Store cues only (completed=false) so a same-language run never looks like a finished translation.
            TranslationStore.save(this, key, useCues, emptyList(), settings.targetLang, track.languageCode, false)
            val msg = I18n.t("번역 불필요 (이미 같은 언어) · 자막 {n}줄").replace("{n}", useCues.size.toString())
            notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
            return
        }
        // Older builds saved the source text as "completed" translations for same-language runs; drop such a cache.
        if (cached != null && cached.completed && looksLikeSourceCopy(cached)) {
            Log.i(TAG, "discarding same-language cache for $vid")
            cached = null
            translations = MutableList(useCues.size) { "" }
        }
        if (cached?.completed == true && translations.count { it.isNotEmpty() } >= useCues.size) {
            val msg = I18n.t("저장된 번역 불러옴 · 자막 {n}줄").replace("{n}", useCues.size.toString())
            notifyStatus(msg); SettingsStore.setStatus(this, msg, title, "")
            return
        }
        // resume from current playback position
        val curIdx = useCues.indexOfFirst { it.end > currentTimeMs() }.coerceAtLeast(0)
        var lastPartialSave = 0L
        val finalTr = translator.translate(
            s = eff,
            cues = useCues,
            initial = translations,
            startIndex = curIdx,
            sourceLangCode = track.languageCode,
            onProgress = { doneLines, doneChunks, totalChunks ->
                val p = I18n.t("번역 중") + " $doneLines/${useCues.size} · $doneChunks/$totalChunks"
                notifyStatus(p)
                SettingsStore.setStatus(this, p, title, p)
                lastStatusProgress = p
            },
            onPartial = { list ->
                finalTranslationsRef.set(list)
                translations = list
                val now = SystemClock.elapsedRealtime()
                if (now - lastPartialSave > 2500) {
                    lastPartialSave = now
                    TranslationStore.save(this, key, useCues, list, settings.targetLang, track.languageCode, false)
                }
            },
        )
        translations = finalTr
        val filled = finalTr.count { it.isNotEmpty() }
        val complete = useCues.isNotEmpty() && filled >= useCues.size
        // Only mark the cache completed when every line is translated; otherwise the next attempt resumes.
        TranslationStore.save(this, key, useCues, finalTr, settings.targetLang, track.languageCode, complete)
        val msg = if (complete) I18n.t("번역 완료 · 자막 {n}줄").replace("{n}", useCues.size.toString())
        else I18n.t("번역 일부 완료 {a}/{n} · 다시 연결되면 이어집니다").replace("{a}", filled.toString()).replace("{n}", useCues.size.toString())
        notifyStatus(msg)
        SettingsStore.setStatus(this, msg, title, "$filled/${useCues.size}")
    }

    /** True when stored "translations" are just the source cues copied verbatim (same-language run). */
    private fun looksLikeSourceCopy(c: CachedSub): Boolean {
        if (c.translations.size < c.cues.size || c.cues.size < 3) return false
        var nonEmpty = 0
        var identical = 0
        for (i in c.cues.indices) {
            val t = c.translations[i].trim()
            if (t.isEmpty()) continue
            nonEmpty++
            if (t == c.cues[i].text.trim()) identical++
        }
        return nonEmpty == 0 || (nonEmpty >= 3 && identical >= nonEmpty * 0.9)
    }

    private fun loadTitleMap(): Map<String, String> {
        val raw = getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).getString("title_map", null) ?: return emptyMap()
        return try {
            val o = org.json.JSONObject(raw)
            o.keys().asSequence().associateWith { o.optString(it, "") }
        } catch (_: Throwable) { emptyMap() }
    }

    private fun saveTitleMap(localizedTitle: String, vid: String) {
        val key = CueLogic.normalizeTitle(localizedTitle)
        if (key.isEmpty()) return
        val map = loadTitleMap().toMutableMap()
        if (map[key] == vid) return
        map[key] = vid
        val o = org.json.JSONObject()
        for ((k, v) in map.entries.toList().takeLast(200)) o.put(k, v)
        getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).edit().putString("title_map", o.toString()).apply()
    }

    // --- duration index -------------------------------------------------------
    // The MediaSession title is sometimes the localized (translated) title, which YouTube search
    // cannot match. Remember every video we resolved (id + length + channel) to recognise it again.
    private fun loadVidIndex(): org.json.JSONArray {
        val raw = getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).getString("vid_index", null)
        if (raw.isNullOrBlank()) return org.json.JSONArray()
        return try { org.json.JSONArray(raw) } catch (_: Throwable) { org.json.JSONArray() }
    }

    private fun rememberVid(vid: String, durSec: Long, author: String) {
        if (vid.isBlank() || durSec <= 0) return
        try {
            val arr = loadVidIndex()
            val out = org.json.JSONArray()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                if (o.optString("id") == vid) continue
                out.put(o)
            }
            out.put(org.json.JSONObject().put("id", vid).put("dur", durSec).put("author", author))
            val trimmed = org.json.JSONArray()
            for (i in maxOf(0, out.length() - 200) until out.length()) trimmed.put(out.get(i))
            getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).edit().putString("vid_index", trimmed.toString()).apply()
        } catch (_: Throwable) {}
    }

    private fun findVidByDuration(durationMs: Long, artist: String): String? {
        if (durationMs <= 0) return null
        val a = CueLogic.normalizeTitle(artist)
        return try {
            val arr = loadVidIndex()
            for (i in arr.length() - 1 downTo 0) {
                val o = arr.optJSONObject(i) ?: continue
                val dur = o.optLong("dur", 0L)
                if (dur <= 0 || kotlin.math.abs(dur * 1000 - durationMs) > 2000) continue
                val au = CueLogic.normalizeTitle(o.optString("author", ""))
                if (a.isEmpty() != au.isEmpty()) continue
                if (a.isNotEmpty() && a != au && !a.contains(au) && !au.contains(a)) continue
                val id = o.optString("id", "")
                if (id.isNotBlank()) return id
            }
            null
        } catch (_: Throwable) { null }
    }

    private fun startManualShare(vid: String) {
        Log.i(TAG, "manual share id=$vid")
        analysisJob?.cancel()
        val gen = ++shareGen
        manualShareActive = true
        pendingTicks = 0
        analysisForTitle = sessionTitle
        notifyStatus(I18n.t("공유된 영상 로딩 중…"))
        SettingsStore.setStatus(this, I18n.t("공유된 영상 로딩 중…"), sessionTitle, "")
        analysisJob = scope.launch {
            try {
                analyzeManual(vid, gen)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Throwable) {
                val msg = I18n.t("오류:") + " " + (e.message ?: e.javaClass.simpleName)
                notifyStatus(msg)
                SettingsStore.setStatus(this@YtSubService, msg, sessionTitle, "")
                Log.w(TAG, "manual analysis error", e)
            }
        }
    }

    private var lastStatusProgress = ""
    private val finalTranslationsRef = java.util.concurrent.atomic.AtomicReference<List<String>?>(null)

    private fun isSameLanguage(trackCode: String, target: String): Boolean {
        val tc = trackCode.trim().lowercase()
        var tg = target.trim().lowercase()
        if (tg == "auto" || tg == "user") {
            tg = java.util.Locale.getDefault().language.lowercase()
        }
        if (tc.isEmpty() || tg.isEmpty()) return false
        if (tc == tg) return true
        // Only compare zh script variants when BOTH sides are Chinese. Otherwise a Chinese
        // source with any non-Chinese target (ko/en/…) wrongly returned true and skipped translation.
        if (tc.startsWith("zh") || tg.startsWith("zh")) {
            if (!tc.startsWith("zh") || !tg.startsWith("zh")) return false
            val trackTrad = Regex("hant|tw|hk|mo").containsMatchIn(tc)
            val targetTrad = Regex("hant|tw|hk|mo").containsMatchIn(tg)
            return trackTrad == targetTrad
        }
        return CueLogic.normalizeLang(tc) == CueLogic.normalizeLang(tg)
    }

    companion object {
        const val TAG = "YtSubService"
        const val CHANNEL_ID = "ytsub"
        const val NOTIF_ID = 1001
        const val ACTION_STOP = "kr.yonglong.ytllmsubtitle.STOP"
        const val YT_PACKAGE = "com.google.android.youtube"
        private val ID_RE = Regex("^[A-Za-z0-9_-]{11}$")

        @Volatile var instance: YtSubService? = null

        fun onForegroundPackage(pkg: String) {
            // pollLoop reads the accessibility service's static field directly
        }

        fun start(ctx: Context) {
            val i = Intent(ctx, YtSubService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i) else ctx.startService(i)
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, YtSubService::class.java))
        }

        /** Settings → '캐시 삭제 후 재시작': wipe cached subtitles/translations + remembered video ids, then restart. */
        fun resetAndRestart(ctx: Context) {
            val removed = TranslationStore.clearAll(ctx)
            SentenceStore.clear(ctx)
            ctx.getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE).edit()
                .remove("title_map").remove("pending_video").remove("handled_share").apply()
            Log.i(TAG, "reset requested: cleared $removed cache files")
            ctx.stopService(Intent(ctx, YtSubService::class.java))
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ start(ctx) }, 600)
        }

        /** Settings → '현재 영상 다시 분석' (starts the service if it isn't running). */
        fun reanalyzeNow(ctx: Context) {
            val svc = instance
            if (svc == null) { start(ctx); return }
            android.os.Handler(android.os.Looper.getMainLooper()).post { svc.reanalyze() }
        }
    }
}
