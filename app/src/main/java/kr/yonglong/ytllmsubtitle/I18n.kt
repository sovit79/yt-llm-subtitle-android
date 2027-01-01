package kr.yonglong.ytllmsubtitle

import java.util.Locale

/**
 * Minimal i18n layer. Korean strings in the UI code are the source keys.
 * When the app language resolves to English every literal goes through [t].
 */
object I18n {
    private val langState = androidx.compose.runtime.mutableStateOf("ko")
    private val deviceLangState = androidx.compose.runtime.mutableStateOf("en")

    var lang: String
        get() = langState.value
        set(value) { if (langState.value != value) langState.value = value }

    /** The device locale's language code (e.g. "ko", "ja", "zh-Hans"). */
    var deviceLang: String
        get() = deviceLangState.value
        set(value) { if (deviceLangState.value != value) deviceLangState.value = value }

    fun t(s: String): String {
        val l = lang
        if (l == "ko") return s
        return I18nData.get(l, s) ?: EN[s] ?: s
    }

    /** Normalize a locale language tag to one of LANG_OPTIONS codes (ko, en, ja, zh-Hans, ...). */
    fun normalizeLang(tag: String): String {
        val raw = tag.replace('_', '-')
        val low = raw.lowercase()
        if (low == "ko" || low.startsWith("ko-")) return "ko"
        if (LANG_OPTIONS.any { it.first == raw }) return raw
        val base = low.substringBefore('-')
        if (base == "zh") return if (raw.contains("tw", true) || raw.contains("hk", true) || raw.contains("hant", true)) "zh-Hant" else "zh-Hans"
        if (base == "he" || base == "iw") return "he"
        if (base == "tl" || base == "fil") return "fil"
        if (base == "nb" || base == "nn") return "no"
        return LANG_OPTIONS.firstOrNull { it.first.lowercase() == low }?.first
            ?: LANG_OPTIONS.firstOrNull { it.first.lowercase().substringBefore('-') == base }?.first
            ?: "en"
    }

    /** Resolve the app language: explicit appLang wins, otherwise the device language. */
    fun resolve(appLang: String, locale: Locale = Locale.getDefault()): String = when (appLang) {
        "system", "" -> normalizeLang(locale.toLanguageTag())
        else -> normalizeLang(appLang)
    }

    fun systemLabel(): String = t("기기 언어 (시스템)")
    fun autoTargetLabel(): String = t("기기 언어로 (자동)")
    fun autoSourceLabel(): String = t("자동 감지")

    /** code -> native display name */
    val LANG_OPTIONS: List<Pair<String, String>> = listOf(
        "ko" to "한국어",
        "en" to "English",
        "ja" to "日本語",
        "zh-Hans" to "中文（简体）",
        "zh-Hant" to "中文（繁體）",
        "es" to "Español",
        "fr" to "Français",
        "de" to "Deutsch",
        "pt" to "Português",
        "it" to "Italiano",
        "ru" to "Русский",
        "ar" to "العربية",
        "hi" to "हिन्दी",
        "th" to "ไทย",
        "vi" to "Tiếng Việt",
        "id" to "Bahasa Indonesia",
        "ms" to "Bahasa Melayu",
        "tr" to "Türkçe",
        "nl" to "Nederlands",
        "pl" to "Polski",
        "uk" to "Українська",
        "sv" to "Svenska",
        "da" to "Dansk",
        "fi" to "Suomi",
        "no" to "Norsk",
        "cs" to "Čeština",
        "el" to "Ελληνικά",
        "he" to "עברית",
        "ro" to "Română",
        "hu" to "Magyar",
        "bg" to "Български",
        "sr" to "Српски",
        "hr" to "Hrvatski",
        "sk" to "Slovenčina",
        "fa" to "فارسی",
        "bn" to "বাংলা",
        "ta" to "தமிழ்",
        "te" to "తెలుగు",
        "ur" to "اردو",
        "fil" to "Filipino",
        "my" to "မြန်မာ",
        "km" to "ខ្មែរ",
        "sw" to "Kiswahili",
        "ca" to "Català",
        "et" to "Eesti",
        "lv" to "Latviešu",
        "lt" to "Lietuvių",
    )

    private val EN: Map<String, String> = mapOf(
        // app shell
        "AI 자막 리번역" to "AI Subtitle Translator",
        "유튜브 앱 위에 번역 자막을 띄우는 앱" to "Shows translated subtitles over the YouTube app",
        "홈" to "Home",
        "설정" to "Settings",
        "실행 중" to "Running",
        "꺼짐" to "Off",
        "자막 서비스 켜짐" to "Subtitle service ON",
        "자막 서비스 꺼짐" to "Subtitle service OFF",
        "자막 서비스 끄기" to "Stop subtitle service",
        "유튜브에서 영상을 틀면 자막이 나타납니다" to "Play a video in YouTube and subtitles will appear",
        "시작 버튼을 누르고 유튜브에서 영상을 재생하세요" to "Tap Start, then play a video in YouTube",
        "아래 준비물 {n}가지를 먼저 완료해 주세요" to "Complete the {n} setup steps below first",
        "자막 끄기" to "Stop subtitles",
        "월 구독하고 시작하기" to "Subscribe to start",
        "자막 시작하기" to "Start subtitles",
        "자막 켜고 유튜브 열기" to "Start subtitles & open YouTube",
        "유튜브 열기" to "Open YouTube",
        "월 구독 · 크레딧 키 · 내 LLM 키 중 하나가 있으면 자막이 켜집니다." to "Subtitles work with a monthly subscription, a credit key, or your own LLM key.",
        "무제한 구독" to "Unlimited subscription",
        "OpenCode 최신 모델로 무제한 자막 번역" to "Unlimited subtitle translation with the latest OpenCode model",
        "API 키 발급·관리 필요 없음" to "No API key needed",
        "긴 영상도 이어서 번역 · 영상별 캐시" to "Long videos translated continuously · cached per video",
        "매달 자동 결제 · 언제든지 해지 가능" to "Auto-renews monthly · cancel anytime",
        "가격 확인 중…" to "Checking price…",
        "/ 월" to "/ month",
        "월 구독 시작하기" to "Start monthly subscription",
        "이미 구독했다면 구매 복원" to "Restore purchase",
        "구독이 활성화되어 있습니다" to "Subscription is active",
        "구독 관리" to "Manage subscription",
        "상태 새로고침" to "Refresh status",
        "구독이 비활성 상태입니다. 홈 탭에서 구독을 시작하거나 상태를 새로고침하세요." to "Subscription is not active. Start it in the Home tab or refresh the status.",
        "구독으로 번역합니다" to "Translating via subscription",
        "AI 구독 연결됨" to "AI subscription connected",
        "시작 전 준비물" to "Setup checklist",
        "접근성 서비스" to "Accessibility service",
        "유튜브 앱이 화면에 있는지 감지" to "Detects when the YouTube app is on screen",
        "알림 접근" to "Notification access",
        "재생 위치와 영상 제목을 읽어 자막을 맞춤" to "Reads the video title and playback position to sync subtitles",
        "다른 앱 위에 표시" to "Display over other apps",
        "유튜브 화면 위에 자막을 그리기 위해 필요" to "Needed to draw subtitles over the YouTube screen",
        "설정하기" to "Set up",
        "완료" to "Done",
        "사용 팁" to "Tips",
        "유튜브에서 영상을 재생하면 자동으로 자막을 찾아요." to "Subtitles are found automatically when you play a video in YouTube.",
        "제목이 번역돼 자동 인식이 안 되면, 유튜브 공유 버튼 → 'AI 자막 리번역'을 누르세요. 그 영상은 기억됩니다." to "If a translated title isn't recognized automatically, tap Share in YouTube → 'AI Subtitle Translator'. The video will be remembered.",
        "자막 박스와 오른쪽 '자막' 버튼은 손가락으로 끌어서 옮길 수 있어요." to "Drag the subtitle box or the pill button on the right to move them.",
        "'자막' 버튼을 화면 아래로 끌어 내리면 자막이 꺼져요." to "Drag the pill down to the bottom edge to turn subtitles off.",
        "전체 화면(가로)에서는 자막이 화면 폭에 맞게 길게 펼쳐집니다." to "In fullscreen (landscape), subtitles stretch across the screen width.",
        "번역" to "Translation",
        "번역할 언어" to "Translate to",
        "원본 자막 언어" to "Source subtitle language",
        "말투" to "Tone / style",
        "기본" to "Default",
        "귀여운 말투" to "Cute",
        "상남자/쌍남자" to "Tough guy",
        "반말/친근하게" to "Casual",
        "존댓말/격식체" to "Polite / formal",
        "위트있게" to "Witty",
        "초간결" to "Ultra concise",
        "직접 입력" to "Custom",
        "직접 입력 말투 지시" to "Custom style instruction",
        "표시 방식" to "Display mode",
        "번역만" to "Translation only",
        "원본 + 번역" to "Original + translation",
        "원본만" to "Original only",
        "기기 언어 (시스템)" to "System language (device)",
        "시스템 언어" to "System language",
        "자동 감지" to "Auto detect",
        "한국어" to "Korean",
        "영어" to "English",
        "일본어" to "Japanese",
        "중국어(간체)" to "Chinese (Simplified)",
        "중국어(번체)" to "Chinese (Traditional)",
        "자막 표시" to "Subtitle display",
        "글자 크기" to "Font size",
        "싱크 조절" to "Sync offset",
        "싱크 0으로" to "Reset sync",
        "자막 위치 초기화" to "Reset subtitle position",
        "문장 단위로 잘게 쪼개 싱크 맞추기" to "Fine-grained sentence sync",
        "자막 위치는 유튜브 화면에서 자막 박스를 손가락으로 끌어 옮길 수 있어요." to "Drag the subtitle box in YouTube to move it.",
        "번역 엔진" to "Translation engine",
        "내 LLM 키" to "My LLM key",
        "내 키는 이 휴대폰에만 저장되며, 번역 요청은 입력한 서버로만 전송됩니다." to "Your key is stored only on this phone and requests go only to the server you enter.",
        "개발 빌드: 설정 탭에서 '내 LLM 키'로도 번역할 수 있어요." to "Dev build: you can also translate with 'My LLM key' in Settings.",
        "서버 주소 (OpenAI 호환 base URL)" to "Server URL (OpenAI-compatible base URL)",
        "API 키" to "API key",
        "모델" to "Model",
        "안내" to "About",
        "버전" to "Version",
        "만든 사람" to "Developer",
        "문의/버그" to "Contact / bug report",
        "이용 중" to "Active",
        "오류" to "Error",
        "오류:" to "Error:",
        "실패" to "Failed",
        "앱 언어" to "App language",
        "Play 스토어에 구독 상품 정보가 아직 없습니다. 잠시 후 다시 시도해 주세요." to "The subscription product isn't available in Play Store yet. Please try again shortly.",
        "먼저 홈 탭에서 월 구독을 시작해 주세요." to "Please start the monthly subscription in the Home tab first.",
        "테스트 구독" to "Test subscription",
        "다음 갱신/만료:" to "Next renewal/expiry:",
        // billing
        "결제 승인 대기 중입니다…" to "Waiting for payment approval…",
        "구독 확인 중…" to "Checking subscription…",
        "구독이 활성화되었습니다" to "Subscription is active",
        "구독 정보를 찾을 수 없습니다" to "Subscription not found",
        "결제 실패 (코드 {c})" to "Payment failed (code {c})",
        "서버 확인 실패: {e}" to "Server verification failed: {e}",
        "구독이 만료되었거나 비활성 상태입니다 ({s})" to "Subscription expired or inactive ({s})",
        "서버 연결 실패: {e}" to "Server connection failed: {e}",
        // service / status
        "유튜브를 열고 영상을 재생하세요" to "Open YouTube and play a video",
        "유튜브 앱 위에 번역 자막을 표시합니다" to "Shows translated subtitles over the YouTube app",
        "중지" to "Stop",
        "알림 접근 권한이 필요합니다 (앱에서 권한 켜기)" to "Notification access permission is required (enable it in the app)",
        "영상 분석 중…" to "Analyzing video…",
        "영상 자동 인식 실패 · 유튜브 공유 → AI 자막 리번역 선택" to "Couldn't detect the video automatically · In YouTube tap Share → AI Subtitle Translator",
        "공유된 영상 페이지를 불러오지 못했습니다" to "Couldn't load the shared video page",
        "구독이 필요합니다 · 홈 탭에서 월 구독을 시작해 주세요" to "Subscription required · Start the monthly subscription in the Home tab",
        "자막 트랙이 있는 영상이 아닙니다" to "This video has no subtitle track",
        "자막 가져오는 중…" to "Fetching subtitles…",
        "자막을 가져오지 못했습니다 (이 영상에 자막 없음)" to "Couldn't fetch subtitles (this video has no subtitles)",
        "번역 불필요 (이미 같은 언어) · 자막 {n}줄" to "No translation needed (same language) · {n} lines",
        "저장된 번역 불러옴 · 자막 {n}줄" to "Loaded saved translation · {n} lines",
        "번역 완료 · 자막 {n}줄" to "Translation complete · {n} lines",
        "번역 일부 완료 {a}/{n} · 다시 연결되면 이어집니다" to "Partially translated {a}/{n} · resumes when reconnected",
        "문제 해결" to "Troubleshooting",
        "자막이 안 나오거나 영상 인식이 안 되면 캐시를 지우고 처음부터 다시 시작하세요." to "If subtitles don't show or the video isn't recognized, clear the cache and restart from scratch.",
        "현재 영상 다시 분석" to "Re-analyze current video",
        "캐시 삭제 후 재시작" to "Clear cache & restart",
        "유튜브에서 영상을 재생한 뒤 다시 시도해 주세요" to "Play a video on YouTube and try again",
        "배경 불투명도" to "Background opacity",
        "글자 색" to "Text color",
        "흰색" to "White",
        "노랑" to "Yellow",
        "초록" to "Green",
        "하늘" to "Sky blue",
        "분홍" to "Pink",
        "번역 중" to "Translating",
        "공유된 영상 로딩 중…" to "Loading shared video…",
        "자막" to "Subtitles",
        "끄기" to "Off",
        "여기로 끌어서 끄기" to "Drag here to turn off",
        "놓으면 꺼짐" to "Release to turn off",
        // LLM errors
        "LLM 응답이 비어 있습니다." to "LLM response is empty.",
        "LLM 응답을 JSON으로 해석하지 못했습니다." to "Couldn't parse the LLM response as JSON.",
        "번역 응답에 빠진 줄이 있습니다: {l}" to "The translation response is missing lines: {l}",
        "LLM 서버 주소가 비어 있습니다." to "LLM server URL is empty.",
        "API 키가 비어 있습니다." to "API key is empty.",
        "API 키/권한을 확인하세요." to "Check your API key/permissions.",
        "잔액/크레딧이 부족합니다." to "Insufficient balance/credits.",
        "요청이 많아 제한됐습니다. 잠시 후 다시 시도하세요." to "Rate limited. Please try again later.",
        "LLM 요청 실패" to "LLM request failed",
        "파싱 실패" to "Parse failed",
        // credit key section / layout labels (missing EN fallbacks)
        "{credits}/3 완료" to "{credits}/3 done",
        "구독·크레딧 키·내 API 키 중 하나가 필요합니다 · 설정에서 확인해 주세요" to "Needs a subscription, a credit key, or your own API key · Check Settings",
        "구매 사이트에서 크레딧을 사면 이메일로 ytk_ 키가 옵니다. 그 키를 여기 넣으세요." to "When you buy credits on the purchase site, a ytk_ key is emailed to you. Paste it here.",
        "내 API 키" to "My API key",
        "무한사용 키" to "Unlimited key",
        "사용 크레딧" to "Credits used",
        "사용 토큰" to "Tokens used",
        "사용량 새로고침" to "Refresh usage",
        "사용량 조회 중…" to "Checking usage…",
        "자기 API 키를 직접 연결합니다. 구매 사이트 크레딧 키(ytk_)는 위 '크레딧 키' 탭에 넣으세요." to "Connect your own API key. For a purchase-site credit key (ytk_), use the 'Credit key' tab above.",
        "자막 최대 너비" to "Max subtitle width",
        "잔액" to "Balance",
        "조회 실패" to "Lookup failed",
        "크레딧" to "Credits",
        "크레딧 구매 사이트 열기" to "Open credit purchase site",
        "크레딧 키" to "Credit key",
        "크레딧 키 (ytk_…)" to "Credit key (ytk_…)",
        "키를 넣으면 잔액·사용량이 표시됩니다." to "Enter a key to see your balance and usage.",
        "한 줄 최대 글자 수" to "Max chars per line",
        // billing retry (T2919)
        "가격을 불러오지 못했습니다" to "Couldn't load the price",
        "다시 시도" to "Retry",
        // rating flow
        "AI 자막 리번역 어떠셨나요?" to "How is AI Subtitle Translator working for you?",
        "★ 별점 주기" to "★ Rate this app",
        "별점 보내기" to "Send rating",
        "나중에" to "Later",
        "고쳐줬으면 하는 점을 알려주세요" to "Tell us what to fix",
        "{n}★로 평가해 주셨네요. 아쉬운 점을 알려주세요. 메일 앱에서 작성 화면이 열리고, 거기서 보내기 전까지 전송되지 않습니다." to "You rated {n}★. What should we improve? Your note opens in your mail app — nothing is sent until you tap Send there.",
        "예: 자막이 늦게 나와요 / 번역이 어색해요…" to "e.g. Subtitles are late / translation sounds awkward…",
        "메일 앱으로 쓰기" to "Write in mail app",
        "취소" to "Cancel",
    )
}
