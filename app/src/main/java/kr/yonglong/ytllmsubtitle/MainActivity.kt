package kr.yonglong.ytllmsubtitle

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

// palette
val Bg = Color(0xFF0B0D12)
val CardBg = Color(0xFF141821)
val CardBgHi = Color(0xFF1B2130)
val Accent = Color(0xFFFF4D4F)
val AccentDim = Color(0x33FF4D4F)
val Green = Color(0xFF2ECC71)
val GreenDim = Color(0x262ECC71)
val Amber = Color(0xFFFFC46B)
val Ink = Color(0xFFF3F6FA)
val Muted = Color(0xFF94A0B4)
val Line = Color(0xFF242B38)

class MainActivity : ComponentActivity() {
    private val notifPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    companion object {
        /** Launcher-icon shortcut / quick action: start the subtitle service and jump to YouTube. */
        const val ACTION_QUICK_START = "kr.yonglong.ytllmsubtitle.QUICK_START"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (handleQuickStart(intent) || handleShareIntent(intent)) {
            finish()
            overridePendingTransition(0, 0)
            return
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        RatingState.onLaunch(applicationContext)
        Billing.activeHolder = applicationContext
        setContent { AppTheme { MainScreen() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (handleQuickStart(intent) || handleShareIntent(intent)) finish()
    }

    /**
     * Launcher icon shortcut ("자막 켜고 유튜브"): when a subscription is active and the overlay
     * permission is granted, start the subtitle service and open YouTube in one tap, then close.
     * Otherwise return false so the normal home screen opens (subscription / permissions flow).
     */
    private fun handleQuickStart(intent: Intent?): Boolean {
        if (intent?.action != ACTION_QUICK_START) return false
        val s = SettingsStore.load(this)
        if (!s.canStart() || !isOverlayGranted(this)) return false
        if (YtSubService.instance == null) YtSubService.start(this)
        launchYouTubeApp(this)
        return true
    }

    /** Handles a shared/opened YouTube link: remembers the video id and pokes the overlay service. */
    private fun handleShareIntent(intent: Intent?): Boolean {
        if (intent == null) return false
        val action = intent.action
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_VIEW) return false
        val raw = when (action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT) ?: ""
            else -> intent.dataString ?: ""
        }
        val id = extractVideoId(raw) ?: return false
        getSharedPreferences("ytsub_prefs", MODE_PRIVATE).edit()
            .putString("pending_video", "$id|${System.currentTimeMillis()}")
            .apply()
        if (YtSubService.instance == null) YtSubService.start(this)
        return true
    }
}

fun extractVideoId(text: String): String? {
    val m = Regex("(?:youtu\\.be/|youtube\\.com/(?:watch\\?[^\\s]*v=|shorts/|live/|embed/))([A-Za-z0-9_-]{11})").find(text)
    return m?.groupValues?.get(1)
}

fun isOverlayGranted(ctx: Context): Boolean = Settings.canDrawOverlays(ctx)

fun isAccessibilityEnabled(ctx: Context): Boolean {
    val expected = ComponentName(ctx, YtSubAccessibilityService::class.java).flattenToString()
    val short = ComponentName(ctx, YtSubAccessibilityService::class.java).flattenToShortString()
    val cur = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
    return cur.split(':').any { it.equals(expected, true) || it.equals(short, true) || it.contains("${ctx.packageName}/.YtSubAccessibilityService") }
}

fun isNotificationListenerEnabled(ctx: Context): Boolean {
    val expected = ComponentName(ctx, YtSubNotificationListener::class.java).flattenToString()
    val short = ComponentName(ctx, YtSubNotificationListener::class.java).flattenToShortString()
    val cur = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: ""
    return cur.split(':').any { it.equals(expected, true) || it.equals(short, true) || it.contains("${ctx.packageName}/.YtSubNotificationListener") }
}

/** Intent that opens the YouTube app (falls back to the mobile site). */
fun youtubeLaunchIntent(ctx: Context): Intent {
    val pkgMgr = ctx.packageManager
    pkgMgr.getLaunchIntentForPackage(YtSubService.YT_PACKAGE)?.let {
        return it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
    }
    val deep = Intent(Intent.ACTION_VIEW, Uri.parse("vnd.youtube://")).setPackage(YtSubService.YT_PACKAGE)
    if (deep.resolveActivity(pkgMgr) != null) return deep.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Opens the YouTube app; returns false if nothing can handle it. */
fun launchYouTubeApp(ctx: Context): Boolean {
    return try { ctx.startActivity(youtubeLaunchIntent(ctx)); true } catch (_: Throwable) { false }
}

@Composable
fun AppTheme(content: @Composable () -> Unit) {
    val colors = darkColorScheme(
        primary = Accent, onPrimary = Color.White,
        secondary = Amber, onSecondary = Color.Black,
        background = Bg, surface = CardBg, onSurface = Ink,
        surfaceVariant = CardBgHi, onSurfaceVariant = Muted,
        outline = Line,
    )
    MaterialTheme(colorScheme = colors, content = content)
}

@Composable
fun MainScreen() {
    val ctx = LocalContext.current
    val activity = ctx as? ComponentActivity
    var settings by remember { mutableStateOf(SettingsStore.load(ctx)) }
    var tick by remember { mutableIntStateOf(0) }
    var billingTick by remember { mutableIntStateOf(0) }
    var tab by remember { mutableIntStateOf(0) }
    var running by remember { mutableStateOf(YtSubService.instance != null) }
    var status by remember { mutableStateOf(SettingsStore.getStatus(ctx)) }
    // 별점 흐름: 자동 팝업(실행 3회+) 또는 설정 탭 수동 버튼으로 연다.
    var rateDialog by remember { mutableStateOf(RatingState.shouldPrompt(ctx)) }
    var feedbackStars by remember { mutableStateOf<Int?>(null) }
    fun onRateStars(stars: Int) {
        RatingState.markRated(ctx, stars)
        RatingState.markAsked(ctx)
        rateDialog = false
        if (stars >= 4) activity?.let { requestPlayReview(it) } else feedbackStars = stars
    }

    LaunchedEffect(Unit) {
        while (true) {
            tick++
            running = YtSubService.instance != null
            status = SettingsStore.getStatus(ctx)
            if (!rateDialog && RatingState.shouldPrompt(ctx)) rateDialog = true
            delay(1200)
        }
    }
    DisposableEffect(Unit) {
        Billing.onStateChanged = { billingTick++ }
        activity?.let { Billing.connect(it) }
        // re-verify stored subscription on start
        val s0 = SettingsStore.load(ctx)
        if (s0.subToken.isNotBlank()) Billing.verifyWithServer(s0.subToken)
        onDispose { Billing.onStateChanged = null }
    }
    // 결제·검증 결과는 SettingsStore(디스크)에만 쓰이므로, 변경 알림(billingTick)마다 UI 상태를 다시 읽는다.
    LaunchedEffect(billingTick) {
        settings = SettingsStore.load(ctx)
    }
    // 앱으로 돌아올 때(ON_RESUME)마다 구독 권한을 다시 확인한다 — 재시작 없이도 상태·토큰이 갱신된다.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        var firstResume = true
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                val s = SettingsStore.load(ctx)
                settings = s
                // 최초 구독은 DisposableEffect(Unit)가 이미 검증하므로 중복 호출을 피한다.
                if (!firstResume && s.subToken.isNotBlank()) Billing.verifyWithServer(s.subToken)
                firstResume = false
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    // observe billing tick
    val bTick = billingTick
    I18n.deviceLang = I18n.normalizeLang(java.util.Locale.getDefault().toLanguageTag())
    I18n.lang = I18n.resolve(settings.appLang)
    // 한국어는 파일을 읽지 않으므로 즉시 준비 완료. 다른 언어는 46개 자산(약 600KB)을 IO 스레드에서 읽는다 (ANR 방지).
    var i18nReady by remember { mutableStateOf(I18nData.isLoaded() || I18n.lang == "ko") }
    LaunchedEffect(I18n.lang) {
        if (I18n.lang != "ko" && !I18nData.isLoaded()) {
            i18nReady = false
            withContext(Dispatchers.IO) { I18nData.init(ctx.applicationContext) }
            i18nReady = true
        }
    }

    fun save(s: SubSettings) { settings = s; SettingsStore.save(ctx, s) }

    val overlayOk = remember(tick) { isOverlayGranted(ctx) }
    val a11yOk = remember(tick) { isAccessibilityEnabled(ctx) }
    val listenerOk = remember(tick) { isNotificationListenerEnabled(ctx) }
    val subActive = settings.isSubActive()
    val canStart = settings.canStart()
    val credits = listOf(overlayOk, a11yOk, listenerOk).count { it }

    BackHandler(enabled = tab != 0) { tab = 0 }

    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        containerColor = Bg,
        bottomBar = {
            NavigationBar(containerColor = CardBg, tonalElevation = 0.dp) {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { tab = 0 },
                    icon = { Icon(Icons.Filled.Home, contentDescription = null) },
                    label = { Text(I18n.t("홈")) },
                    colors = NavigationBarItemDefaults.colors(selectedIconColor = Accent, selectedTextColor = Accent, indicatorColor = AccentDim, unselectedIconColor = Muted, unselectedTextColor = Muted),
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { tab = 1 },
                    icon = { Icon(Icons.Filled.Settings, contentDescription = null) },
                    label = { Text(I18n.t("설정")) },
                    colors = NavigationBarItemDefaults.colors(selectedIconColor = Accent, selectedTextColor = Accent, indicatorColor = AccentDim, unselectedIconColor = Muted, unselectedTextColor = Muted),
                )
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            // I18n.lang 은 컴포지션 안에서 갱신되므로, key 로 묶어 언어 변경 시 문구를 전부 다시 그린다(일부만 바뀌던 문제).
            key(I18n.lang) {
            if (!i18nReady) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Accent) }
            } else if (tab == 0) {
                HomeTab(
                    ctx = ctx, settings = settings, running = running, status = status,
                    overlayOk = overlayOk, a11yOk = a11yOk, listenerOk = listenerOk,
                    subActive = subActive, canStart = canStart, credits = credits, bTick = bTick,
                    onStart = {
                        if (!overlayOk) {
                            ctx.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")))
                        } else YtSubService.start(ctx)
                    },
                    onNeedSub = {
                        val started = activity?.let { Billing.buy(it) } ?: false
                        if (!started) Billing.lastMessage = I18n.t("Play 스토어에 구독 상품 정보가 아직 없습니다. 잠시 후 다시 시도해 주세요.")
                        billingTick++
                    },
                    onStop = { YtSubService.stop(ctx) },
                    onBuy = {
                        val started = activity?.let { Billing.buy(it) } ?: false
                        if (!started) Billing.lastMessage = I18n.t("Play 스토어에 구독 상품 정보가 아직 없습니다. 잠시 후 다시 시도해 주세요.")
                        billingTick++
                    },
                    onRestore = { activity?.let { Billing.restorePurchases(ctx.applicationContext) } },
                    onSetMode = { mode -> save(settings.copy(useMode = mode)) },
                    onTestSub = { Billing.verifyWithServer(BuildConfig.DEV_TEST_TOKEN) },
                    openSettings = { tab = 1 },
                )
            } else {
                SettingsTab(ctx = ctx, settings = settings, save = { save(it) }, running = running, onStop = { YtSubService.stop(ctx) }, onRate = { rateDialog = true })
            }
            }
        }
    }
    if (rateDialog) {
        RatingStarsDialog(
            onDismiss = { RatingState.markAsked(ctx); rateDialog = false },
            onSubmit = { onRateStars(it) },
        )
    }
    feedbackStars?.let { stars ->
        RatingFeedbackDialog(
            stars = stars,
            onDismiss = { feedbackStars = null },
            onSend = { text ->
                RatingState.saveFeedback(ctx, stars, text)
                sendFeedbackMail(ctx, stars, text)
                feedbackStars = null
            },
        )
    }
}

@Composable
private fun HomeTab(
    ctx: Context,
    settings: SubSettings,
    running: Boolean,
    status: Triple<String, String, String>,
    overlayOk: Boolean,
    a11yOk: Boolean,
    listenerOk: Boolean,
    subActive: Boolean,
    canStart: Boolean,
    credits: Int,
    bTick: Int,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onNeedSub: () -> Unit,
    onBuy: () -> Unit,
    onRestore: () -> Unit,
    onSetMode: (String) -> Unit,
    onTestSub: () -> Unit,
    openSettings: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp)
    ) {
        Spacer(Modifier.height(10.dp))
        // Header
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f)) {
                Text(I18n.t("AI 자막 리번역"), fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = Ink)
                Text(I18n.t("유튜브 앱 위에 번역 자막을 띄우는 앱"), fontSize = 13.sp, color = Muted)
            }
            StatusPill(running)
        }
        Spacer(Modifier.height(16.dp))

        // Status hero card
        Card(
            shape = RoundedCornerShape(22.dp),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.fillMaxWidth().padding(18.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(46.dp).clip(CircleShape)
                            .background(if (running) GreenDim else AccentDim),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            if (running) Icons.Filled.PlayArrow else Icons.Filled.PlayArrow,
                            contentDescription = null,
                            tint = if (running) Green else Accent,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(if (running) I18n.t("자막 서비스 켜짐") else I18n.t("자막 서비스 꺼짐"), fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Ink)
                        Text(
                            if (running) I18n.t("유튜브에서 영상을 틀면 자막이 나타납니다")
                            else if (credits < 3) I18n.t("아래 준비물 {n}가지를 먼저 완료해 주세요").replace("{n}", "${3 - credits}")
                            else I18n.t("시작 버튼을 누르고 유튜브에서 영상을 재생하세요"),
                            fontSize = 12.5.sp, color = Muted,
                        )
                    }
                }
                if (status.first.isNotBlank() || status.second.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(CardBgHi).padding(12.dp)
                    ) {
                        if (status.second.isNotBlank()) {
                            Text(status.second, fontSize = 13.sp, color = Ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(4.dp))
                        }
                        if (status.first.isNotBlank()) Text(status.first, fontSize = 12.5.sp, color = if (status.first.contains(I18n.t("오류")) || status.first.contains(I18n.t("실패"))) Color(0xFFFF7A7A) else Amber)
                        val p = parseProgress(status.third)
                        if (p != null) {
                            Spacer(Modifier.height(8.dp))
                            ProgressBar(p.first, p.second)
                        }
                    }
                }
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = { if (running) onStop() else if (!canStart) onNeedSub() else onStart() },
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (running) CardBgHi else if (!canStart) Amber else Accent,
                        contentColor = if (!running && !canStart) Color(0xFF1A1A1A) else Ink,
                    ),
                    modifier = Modifier.fillMaxWidth().height(54.dp),
                ) {
                    Text(
                        if (running) I18n.t("자막 끄기") else if (!canStart) I18n.t("월 구독하고 시작하기") else I18n.t("자막 시작하기"),
                        fontSize = 16.sp, fontWeight = FontWeight.Bold,
                    )
                }
                if (canStart) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = {
                            if (!running) {
                                onStart()
                                if (overlayOk) launchYouTubeApp(ctx)
                            } else launchYouTubeApp(ctx)
                        },
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Accent, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            if (running) I18n.t("유튜브 열기") else I18n.t("자막 켜고 유튜브 열기"),
                            fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
                if (!running && !canStart) {
                    Spacer(Modifier.height(6.dp))
                    Text(I18n.t("월 구독 · 크레딧 키 · 내 LLM 키 중 하나가 있으면 자막이 켜집니다."), fontSize = 11.5.sp, color = Muted)
                }
            }
        }

        Spacer(Modifier.height(22.dp))

        // Subscription
        Card(
            shape = RoundedCornerShape(22.dp),
            colors = CardDefaults.cardColors(containerColor = CardBg),
            modifier = Modifier.fillMaxWidth().border(1.dp, if (subActive) Green.copy(alpha = 0.5f) else Accent.copy(alpha = 0.45f), RoundedCornerShape(22.dp)),
        ) {
            Column(Modifier.fillMaxWidth().padding(18.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Star, contentDescription = null, tint = Amber, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(I18n.t("무제한 구독"), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink)
                    Spacer(Modifier.weight(1f))
                    if (subActive) PillText(I18n.t("이용 중"), Green, GreenDim)
                }
                Spacer(Modifier.height(8.dp))
                if (subActive) {
                    Text(I18n.t("구독이 활성화되어 있습니다"), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Green)
                    if (settings.subExpiresAt.isNotBlank()) {
                        Text(I18n.t("다음 갱신/만료:") + " " + settings.subExpiresAt.substring(0, 10), fontSize = 12.5.sp, color = Muted)
                    }
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = {
                            try {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/account/subscriptions?sku=${Billing.SUB_PRODUCT}&package=${ctx.packageName}")))
                            } catch (_: Throwable) {}
                        }, shape = RoundedCornerShape(12.dp)) { Text(I18n.t("구독 관리")) }
                        OutlinedButton(onClick = onRestore, shape = RoundedCornerShape(12.dp)) { Text(I18n.t("상태 새로고침")) }
                    }
                } else {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            if (Billing.priceText.isNotBlank()) Billing.priceText
                            else if (Billing.priceError) I18n.t("가격을 불러오지 못했습니다")
                            else I18n.t("가격 확인 중…"),
                            fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = Ink
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(I18n.t("/ 월"), fontSize = 13.sp, color = Muted, modifier = Modifier.padding(bottom = 4.dp))
                        if (Billing.priceError && Billing.priceText.isBlank()) {
                            TextButton(onClick = { (ctx as? ComponentActivity)?.let { Billing.retry(it) } }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) {
                                Text(I18n.t("다시 시도"), fontSize = 13.sp)
                            }
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(I18n.t("매달 자동 결제 · 언제든지 해지 가능"), fontSize = 12.5.sp, color = Muted)
                    Spacer(Modifier.height(10.dp))
                    BenefitLine(I18n.t("OpenCode 최신 모델로 무제한 자막 번역"))
                    BenefitLine(I18n.t("API 키 발급·관리 필요 없음"))
                    BenefitLine(I18n.t("긴 영상도 이어서 번역 · 영상별 캐시"))
                    Spacer(Modifier.height(12.dp))
                    Button(
                        onClick = onBuy,
                        enabled = !Billing.busy,
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1A1A)),
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text(I18n.t("월 구독 시작하기"), fontSize = 15.5.sp, fontWeight = FontWeight.Bold) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = onRestore) { Text(I18n.t("이미 구독했다면 구매 복원"), fontSize = 12.5.sp, color = Muted) }
                        if (BuildConfig.DEBUG && BuildConfig.DEV_TEST_TOKEN.isNotBlank()) {
                            TextButton(onClick = onTestSub) { Text(I18n.t("테스트 구독"), fontSize = 12.sp, color = Accent) }
                        }
                    }
                    if (Billing.lastMessage.isNotBlank()) {
                        Text(Billing.lastMessage, fontSize = 12.sp, color = Amber)
                    }
                }
                Spacer(Modifier.height(4.dp))
                if (BuildConfig.DEBUG) {
                    Text(
                        I18n.t("개발 빌드: 설정 탭에서 '내 LLM 키'로도 번역할 수 있어요."),
                        fontSize = 11.5.sp, color = Muted,
                    )
                }
            }
        }

        Spacer(Modifier.height(22.dp))

        // Chrome extension promo + share
        ChromeShareCard(ctx)

        Spacer(Modifier.height(22.dp))

        // Setup checklist
        SectionTitle(I18n.t("시작 전 준비물"), I18n.t("{credits}/3 완료").replace("{credits}", "$credits"))
        Spacer(Modifier.height(8.dp))
        Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = CardBg), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                SetupRow(
                    1, I18n.t("다른 앱 위에 표시"), I18n.t("유튜브 화면 위에 자막을 그리기 위해 필요"), overlayOk,
                ) {
                    ctx.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")))
                }
                SetupRow(
                    2, I18n.t("접근성 서비스"), I18n.t("유튜브 앱이 화면에 있는지 감지"), a11yOk,
                ) {
                    ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                }
                SetupRow(
                    3, I18n.t("알림 접근"), I18n.t("재생 위치와 영상 제목을 읽어 자막을 맞춤"), listenerOk,
                ) {
                    ctx.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                }
            }
        }

        Spacer(Modifier.height(22.dp))

        // Tips
        Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = CardBg), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text(I18n.t("사용 팁"), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Ink)
                Spacer(Modifier.height(6.dp))
                TipLine(I18n.t("유튜브에서 영상을 재생하면 자동으로 자막을 찾아요."))
                TipLine(I18n.t("제목이 번역돼 자동 인식이 안 되면, 유튜브 공유 버튼 → 'AI 자막 리번역'을 누르세요. 그 영상은 기억됩니다."))
                TipLine(I18n.t("자막 박스와 오른쪽 '자막' 버튼은 손가락으로 끌어서 옮길 수 있어요."))
                TipLine(I18n.t("'자막' 버튼을 화면 아래로 끌어 내리면 자막이 꺼져요."))
                TipLine(I18n.t("전체 화면(가로)에서는 자막이 화면 폭에 맞게 길게 펼쳐집니다."))
            }
        }
        Spacer(Modifier.height(28.dp))
    }
}

fun parseProgress(text: String): Pair<Float, String>? {
    if (text.isBlank()) return null
    val m = Regex("(\\d+)\\s*/\\s*(\\d+)").find(text) ?: return null
    val a = m.groupValues[1].toIntOrNull() ?: return null
    val b = m.groupValues[2].toIntOrNull() ?: return null
    if (b <= 0) return null
    return (a.toFloat() / b) to text
}

@Composable
private fun ProgressBar(fraction: Float, label: String) {
    Column {
        Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Line)) {
            Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).height(6.dp).clip(RoundedCornerShape(3.dp)).background(Amber))
        }
        Spacer(Modifier.height(4.dp))
        Text(label, fontSize = 11.sp, color = Muted)
    }
}

@Composable
private fun StatusPill(running: Boolean) {
    Row(
        Modifier.clip(RoundedCornerShape(20.dp)).background(if (running) GreenDim else CardBgHi).padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(if (running) Green else Muted))
        Spacer(Modifier.width(6.dp))
        Text(if (running) I18n.t("실행 중") else I18n.t("꺼짐"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (running) Green else Muted)
    }
}

@Composable
private fun PillText(text: String, fg: Color, bg: Color) {
    Text(
        text, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = fg,
        modifier = Modifier.clip(RoundedCornerShape(20.dp)).background(bg).padding(horizontal = 10.dp, vertical = 5.dp),
    )
}

@Composable
private fun BenefitLine(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 2.dp)) {
        Icon(Icons.Filled.Check, contentDescription = null, tint = Amber, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, fontSize = 12.5.sp, color = Ink)
    }
}

@Composable
private fun TipLine(text: String) {
    Row(modifier = Modifier.padding(vertical = 4.dp)) {
        Text("·", fontSize = 13.sp, color = Accent, fontWeight = FontWeight.Bold)
        Spacer(Modifier.width(6.dp))
        Text(text, fontSize = 12.5.sp, color = Muted)
    }
}

@Composable
private fun SectionTitle(title: String, trailing: String = "") {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Ink)
        Spacer(Modifier.weight(1f))
        if (trailing.isNotBlank()) Text(trailing, fontSize = 12.sp, color = Muted)
    }
}

@Composable
private fun SetupRow(num: Int, title: String, desc: String, ok: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(30.dp).clip(CircleShape).background(if (ok) GreenDim else CardBgHi),
            contentAlignment = Alignment.Center,
        ) {
            if (ok) Icon(Icons.Filled.Check, contentDescription = null, tint = Green, modifier = Modifier.size(17.dp))
            else Text("$num", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Muted)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            Text(desc, fontSize = 11.5.sp, color = Muted)
        }
        if (ok) {
            Text(I18n.t("완료"), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Green)
        } else {
            Text(
                I18n.t("설정하기"), fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Color.White,
                modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Accent).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 7.dp),
            )
        }
    }
}

@Composable
private fun SettingsTab(ctx: Context, settings: SubSettings, save: (SubSettings) -> Unit, running: Boolean, onStop: () -> Unit, onRate: () -> Unit = {}) {
    val activity = ctx as? ComponentActivity
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp)) {
        Spacer(Modifier.height(10.dp))
        Text(I18n.t("설정"), fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = Ink)
        Spacer(Modifier.height(14.dp))

        SettingCard(I18n.t("앱 언어")) {
            DropdownField(I18n.t("앱 언어"), settings.appLang,
                listOf("system" to I18n.systemLabel()) + I18n.LANG_OPTIONS
            ) { save(settings.copy(appLang = it)) }
            Spacer(Modifier.height(6.dp))
        }

        Spacer(Modifier.height(14.dp))
        SettingCard(I18n.t("번역")) {
            DropdownField(I18n.t("번역할 언어"), settings.targetLang,
                listOf("auto" to I18n.autoTargetLabel()) + I18n.LANG_OPTIONS
            ) { save(settings.copy(targetLang = it)) }
            Spacer(Modifier.height(6.dp))
            DropdownField(I18n.t("원본 자막 언어"), settings.sourceLang,
                listOf("auto" to I18n.autoSourceLabel()) + I18n.LANG_OPTIONS
            ) { save(settings.copy(sourceLang = it)) }
            Spacer(Modifier.height(6.dp))
            DropdownField(I18n.t("말투"), settings.style,
                listOf("default" to I18n.t("기본"), "cute" to I18n.t("귀여운 말투"), "ssangnamja" to I18n.t("상남자/쌍남자"), "casual" to I18n.t("반말/친근하게"), "polite" to I18n.t("존댓말/격식체"), "witty" to I18n.t("위트있게"), "concise" to I18n.t("초간결"), "custom" to I18n.t("직접 입력"))
            ) { save(settings.copy(style = it)) }
            if (settings.style == "custom") {
                OutlinedTextField(
                    value = settings.styleCustom,
                    onValueChange = { save(settings.copy(styleCustom = it)) },
                    label = { Text(I18n.t("직접 입력 말투 지시")) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                )
            }
            Spacer(Modifier.height(6.dp))
            DropdownField(I18n.t("표시 방식"), settings.displayMode,
                listOf("translated" to I18n.t("번역만"), "both" to I18n.t("원본 + 번역"), "original" to I18n.t("원본만"))
            ) { save(settings.copy(displayMode = it)) }
        }

        Spacer(Modifier.height(14.dp))
        SettingCard(I18n.t("자막 표시")) {
            ValueSlider(I18n.t("글자 크기"), "${settings.fontSize}sp", settings.fontSize.toFloat(), 14f..40f) {
                save(settings.copy(fontSize = it.toInt()))
            }
            ValueSlider(I18n.t("배경 불투명도"), "${settings.bgOpacity}%", settings.bgOpacity.toFloat(), 0f..100f) {
                save(settings.copy(bgOpacity = it.toInt()))
            }
            Text(I18n.t("글자 색"), fontSize = 14.sp, color = Ink)
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                listOf("FFFFFF" to I18n.t("흰색"), "FFE45C" to I18n.t("노랑"), "7CFF8A" to I18n.t("초록"), "6FE3FF" to I18n.t("하늘"), "FF8AC8" to I18n.t("분홍")).forEach { (hex, name) ->
                    val sel = settings.textColor.equals(hex, true)
                    val swatch = Color(android.graphics.Color.parseColor("#$hex"))
                    OutlinedButton(
                        onClick = { save(settings.copy(textColor = hex)) },
                        shape = RoundedCornerShape(12.dp),
                        border = androidx.compose.foundation.BorderStroke(if (sel) 2.dp else 1.dp, if (sel) swatch else Line),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                    ) { Text(name, fontSize = 12.sp, color = swatch) }
                }
            }
            Spacer(Modifier.height(6.dp))
            ValueSlider(I18n.t("자막 최대 너비"), "${settings.subtitleWidthPct}%", settings.subtitleWidthPct.toFloat(), 50f..100f) {
                save(settings.copy(subtitleWidthPct = it.toInt()))
            }
            ValueSlider(I18n.t("한 줄 최대 글자 수"), "${settings.maxCharsPerLine}자", settings.maxCharsPerLine.toFloat(), 20f..120f) {
                save(settings.copy(maxCharsPerLine = it.toInt()))
            }
            ValueSlider(I18n.t("싱크 조절"), "${settings.syncMs}ms", settings.syncMs.toFloat(), -5000f..5000f) {
                save(settings.copy(syncMs = (it / 100).toLong() * 100))
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { save(settings.copy(syncMs = 0)) }) { Text(I18n.t("싱크 0으로"), fontSize = 12.sp) }
                TextButton(onClick = { save(settings.copy(ovXFrac = 0f, ovYFrac = 0.12f, ovYFracP = 0.72f)) }) { Text(I18n.t("자막 위치 초기화"), fontSize = 12.sp) }
            }
            SwitchRow(I18n.t("문장 단위로 잘게 쪼개 싱크 맞추기"), settings.preciseSync) { save(settings.copy(preciseSync = it)) }
            SwitchRow(I18n.t("자막 표시"), settings.overlayOn) { save(settings.copy(overlayOn = it)) }
            Text(I18n.t("자막 위치는 유튜브 화면에서 자막 박스를 손가락으로 끌어 옮길 수 있어요."), fontSize = 11.5.sp, color = Muted)
        }

        Spacer(Modifier.height(14.dp))
        SettingCard(I18n.t("문제 해결")) {
            Text(I18n.t("자막이 안 나오거나 영상 인식이 안 되면 캐시를 지우고 처음부터 다시 시작하세요."), fontSize = 11.5.sp, color = Muted)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { YtSubService.reanalyzeNow(ctx) },
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                ) { Text(I18n.t("현재 영상 다시 분석"), fontSize = 12.5.sp) }
                OutlinedButton(
                    onClick = { YtSubService.resetAndRestart(ctx) },
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                ) { Text(I18n.t("캐시 삭제 후 재시작"), fontSize = 12.5.sp) }
            }
        }

        Spacer(Modifier.height(14.dp))
        SettingCard(I18n.t("번역 엔진")) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                EngineChip(I18n.t("무제한 구독"), settings.useMode == "sub", Modifier.weight(1f)) {
                    if (settings.subActive) save(settings.copy(useMode = "sub"))
                    else Billing.lastMessage = I18n.t("먼저 홈 탭에서 월 구독을 시작해 주세요.")
                }
                Spacer(Modifier.width(10.dp))
                Spacer(Modifier.width(10.dp))
                EngineChip(I18n.t("크레딧 키"), settings.useMode == "credit", Modifier.weight(1f)) {
                    save(settings.copy(useMode = "credit"))
                }
                Spacer(Modifier.width(10.dp))
                EngineChip(I18n.t("내 API 키"), settings.useMode == "own", Modifier.weight(1f)) {
                    save(settings.copy(useMode = "own"))
                }
            }
            Spacer(Modifier.height(4.dp))
            if (settings.useMode == "sub") {
                Text(
                    if (settings.subActive) I18n.t("AI 구독 연결됨") else I18n.t("구독이 비활성 상태입니다. 홈 탭에서 구독을 시작하거나 상태를 새로고침하세요."),
                    fontSize = 12.5.sp, color = if (settings.subActive) Green else Amber,
                )
            } else if (settings.useMode == "credit") {
                CreditKeySection(settings) { save(it) }
            } else {
                Text(I18n.t("자기 API 키를 직접 연결합니다. 구매 사이트 크레딧 키(ytk_)는 위 '크레딧 키' 탭에 넣으세요."), fontSize = 12.sp, color = Muted)
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PresetChip("OpenCode Go") { save(settings.copy(apiUrl = "https://opencode.ai/inference/go/openai/v1", model = "deepseek-v4.1-flash")) }
                    PresetChip("OpenAI") { save(settings.copy(apiUrl = "https://api.openai.com/v1", model = "gpt-4o-mini")) }
                    PresetChip("DeepSeek") { save(settings.copy(apiUrl = "https://api.deepseek.com/v1", model = "deepseek-chat")) }
                }
                Spacer(Modifier.height(4.dp))
                OutlinedTextField(
                    value = settings.apiUrl, onValueChange = { save(settings.copy(apiUrl = it)) },
                    label = { Text(I18n.t("서버 주소 (OpenAI 호환 base URL)")) }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = settings.apiKey, onValueChange = { save(settings.copy(apiKey = it, useMode = if (it.isBlank()) settings.useMode else if (it.trim().startsWith("ytk_")) "credit" else "own")) },
                    label = { Text(I18n.t("내 API 키")) }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = settings.model, onValueChange = { save(settings.copy(model = it)) },
                    label = { Text(I18n.t("모델")) }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                )
                Text(I18n.t("내 키는 이 휴대폰에만 저장되며, 번역 요청은 입력한 서버로만 전송됩니다."), fontSize = 11.5.sp, color = Muted)
            }
        }

        Spacer(Modifier.height(14.dp))
        SettingCard(I18n.t("안내")) {
            InfoLine(I18n.t("버전"), BuildConfig.VERSION_NAME)
            InfoLine(I18n.t("만든 사람"), "sovit79 · sovit79@gmail.com")
            InfoLine(I18n.t("문의/버그"), "sovit79@gmail.com")
            Spacer(Modifier.height(6.dp))
            OutlinedButton(onClick = onRate, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) { Text(I18n.t("★ 별점 주기")) }
            Spacer(Modifier.height(6.dp))
            if (running) {
                OutlinedButton(onClick = onStop, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) { Text(I18n.t("자막 서비스 끄기")) }
            }
        }
        Spacer(Modifier.height(28.dp))
    }
}


@Composable
private fun CreditKeySection(settings: SubSettings, save: (SubSettings) -> Unit) {
    val ctx = LocalContext.current
    var usage by remember { mutableStateOf("") }
    var checking by remember { mutableStateOf(false) }
    val key = settings.creditKey.trim()
    fun checkUsage() {
        if (key.isBlank() || checking) return
        checking = true
        usage = I18n.t("사용량 조회 중…")
        Thread {
            val msg = try {
                val conn = java.net.URL(SubSettings.PROXY_BASE + "/api/me").openConnection() as java.net.HttpURLConnection
                conn.connectTimeout = 10000; conn.readTimeout = 10000
                conn.setRequestProperty("Authorization", "Bearer $key")
                val code = conn.responseCode
                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader()?.readText() ?: ""
                val o = org.json.JSONObject(body)
                if (code !in 200..299) {
                    o.optJSONObject("error")?.optString("message")?.takeIf { it.isNotBlank() }
                        ?: (I18n.t("조회 실패") + " (HTTP $code)")
                } else if (o.optBoolean("unlimited")) {
                    I18n.t("무한사용 키") + " · " + I18n.t("사용 토큰") + " " +
                        String.format("%,d", o.optLong("tokens"))
                } else {
                    I18n.t("잔액") + " " + String.format("%,d", o.optLong("credits")) + " " + I18n.t("크레딧") +
                        " · " + I18n.t("사용 토큰") + " " + String.format("%,d", o.optLong("tokens")) +
                        " · " + I18n.t("사용 크레딧") + " " + String.format("%,d", o.optLong("totalSpent"))
                }
            } catch (e: Throwable) { I18n.t("조회 실패") + ": " + (e.message ?: "") }
            android.os.Handler(android.os.Looper.getMainLooper()).post { usage = msg; checking = false }
        }.start()
    }
    LaunchedEffect(key) { if (key.startsWith("ytk_")) checkUsage() }
    Text(I18n.t("구매 사이트에서 크레딧을 사면 이메일로 ytk_ 키가 옵니다. 그 키를 여기 넣으세요."), fontSize = 12.sp, color = Muted)
    Spacer(Modifier.height(6.dp))
    OutlinedButton(
        onClick = { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(SubSettings.PROXY_BASE + "/buy"))) },
        shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth(),
    ) { Text(I18n.t("크레딧 구매 사이트 열기")) }
    Spacer(Modifier.height(6.dp))
    OutlinedTextField(
        value = settings.creditKey, onValueChange = { save(settings.copy(creditKey = it, useMode = if (it.isBlank()) settings.useMode else "credit")) },
        label = { Text(I18n.t("크레딧 키 (ytk_…)")) }, singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
    )
    Spacer(Modifier.height(6.dp))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(usage.ifBlank { I18n.t("키를 넣으면 잔액·사용량이 표시됩니다.") },
            fontSize = 12.5.sp, color = Muted, modifier = Modifier.weight(1f))
        TextButton(onClick = { checkUsage() }, enabled = key.isNotBlank() && !checking) {
            Text(I18n.t("사용량 새로고침"), fontSize = 12.5.sp)
        }
    }
}

@Composable
private fun SettingCard(title: String, content: @Composable () -> Unit) {
    Column {
        Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Muted, modifier = Modifier.padding(start = 4.dp, bottom = 8.dp))
        Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = CardBg), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(14.dp)) {
                content()
            }
        }
    }
}

@Composable
private fun InfoLine(k: String, v: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Text(k, fontSize = 13.sp, color = Muted, modifier = Modifier.width(88.dp))
        Text(v, fontSize = 13.sp, color = Ink)
    }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 14.sp, color = Ink, modifier = Modifier.weight(1f))
        Switch(
            checked = checked, onCheckedChange = onChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Accent, uncheckedThumbColor = Muted, uncheckedTrackColor = CardBgHi),
        )
    }
}

@Composable
private fun ValueSlider(label: String, valueText: String, value: Float, range: ClosedFloatingPointRange<Float>, onChange: (Float) -> Unit) {
    Column {
        Row(Modifier.fillMaxWidth()) {
            Text(label, fontSize = 14.sp, color = Ink, modifier = Modifier.weight(1f))
            Text(valueText, fontSize = 13.sp, color = Amber, fontWeight = FontWeight.SemiBold)
        }
        Slider(
            value = value, onValueChange = onChange, valueRange = range,
            colors = SliderDefaults.colors(thumbColor = Accent, activeTrackColor = Accent, inactiveTrackColor = Line),
        )
    }
}

@Composable
private fun EngineChip(label: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier.clip(RoundedCornerShape(14.dp))
            .background(if (selected) AccentDim else CardBgHi)
            .border(1.dp, if (selected) Accent else Line, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, fontSize = 13.5.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal, color = if (selected) Accent else Ink)
    }
}

@Composable
private fun PresetChip(label: String, onClick: () -> Unit) {
    OutlinedButton(onClick = onClick, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 2.dp)) {
        Text(label, fontSize = 12.sp)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DropdownField(label: String, value: String, options: List<Pair<String, String>>, onPick: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    val current = options.firstOrNull { it.first == value }?.second ?: value
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = !expanded }) {
        OutlinedTextField(
            value = current, onValueChange = {}, readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth().menuAnchor(),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (code, name) ->
                DropdownMenuItem(text = { Text(name) }, onClick = { expanded = false; onPick(code) })
            }
        }
    }
}


/** Chrome extension promo + share button. Strings follow the app language (ShareI18n). */
@Composable
private fun ChromeShareCard(ctx: Context) {
    val lang = I18n.lang
    fun tx(key: String): String = ShareI18n.tr(lang, key)
    val shareTitle = tx("이 앱을 친구에게 공유")
    val shareText = tx("유튜브 자막을 내 LLM으로 번역하는 앱 (Android) · 같은 기능의 Chrome 확장도 있어요") + "\n" +
        ShareI18n.PLAY_STORE_URL + "\n" + ShareI18n.CHROME_STORE_URL
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = CardBg),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.fillMaxWidth().padding(18.dp)) {
            Text(tx("PC에서도 쓰기"), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink)
            Spacer(Modifier.height(6.dp))
            Text(tx("Chrome 확장 프로그램도 있어요 — 같은 계정 없이 브라우저에서 유튜브 자막을 번역합니다."), fontSize = 12.5.sp, color = Muted)
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    try {
                        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(ShareI18n.CHROME_STORE_URL)))
                    } catch (_: Throwable) {}
                },
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1A1A)),
                modifier = Modifier.fillMaxWidth().height(50.dp),
            ) { Text(tx("Chrome 웹 스토어에서 설치 →"), fontSize = 15.sp, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.height(10.dp))
            OutlinedButton(
                onClick = {
                    try {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, shareTitle)
                            putExtra(Intent.EXTRA_TEXT, shareText)
                        }
                        ctx.startActivity(Intent.createChooser(send, shareTitle))
                    } catch (_: Throwable) {}
                },
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(tx("공유하기"), fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}
