# 개인정보처리방침 — AI 자막 리번역 (YouTube 자막 번역)

최종 수정: 2027-01-01

이 앱(패키지명 `kr.yonglong.ytllmsubtitle`, 이하 "앱")은 계정을 만들지 않습니다. 번역은 ① Google Play 구독을 확인한 뒤 자체 번역 서버(Cloudflare Worker)를 거치는 방식, ② 구매 사이트에서 산 크레딧 키(`ytk_`)로 같은 Worker를 거치는 방식, ③ 사용자가 직접 입력한 LLM API를 호출하는 방식이 있으며, 각 방식의 데이터 흐름이 다릅니다.

## 1. 기기 안에서만 처리되는 정보
- 설정값(번역 언어·말투·자막 표시 방식·오버레이 크기와 색 등)은 앱 내부 저장소에만 저장됩니다.
- 번역 캐시(영상별 자막 원문·번역문, 문장 재사용 캐시)는 앱 내부 저장소(`ytcache`)에만 저장됩니다. 앱의 캐시 삭제 기능이나 앱 삭제로 지울 수 있습니다.
- 구독 구매 토큰, 직접 입력한 LLM API 주소·모델·API 키는 기기 내부 저장소에만 저장됩니다.

## 2. 서버로 전송되는 정보

### 구독 방식 (기본)
- 구독 결제는 Google Play Billing이 처리하며, 앱과 자체 서버는 카드 정보를 받거나 저장하지 않습니다.
- 앱은 Google Play가 발급한 구독 구매 토큰을 자체 번역 서버(Cloudflare Worker, `https://yt-llm-subtitle-proxy.sovit79.workers.dev`)의 `/api/license/activate`로 보내 구독 활성 여부를 확인합니다. 번역 요청 때는 같은 구매 토큰을 `Authorization` 헤더에 담아 `/v1/chat/completions`로 보냅니다.
- Worker는 구매 토큰을 Google Play Developer API(`androidpublisher.googleapis.com`)로 전달해 구독 상태를 확인합니다.
- 번역할 자막 텍스트와 모델 이름(기본 `deepseek-v4.1-flash`)이 Worker로 전송되고, Worker는 이를 OpenCode Inference(Anomaly Innovations, Inc., 미국, `https://opencode.ai/inference/go/openai/v1/chat/completions`)로 전달합니다. OpenCode는 요청을 선택된 모델 제공자로 넘깁니다.
- OpenCode가 HTTP 402 또는 429를 반환하면 같은 번역 요청이 Vercel AI Gateway(Vercel Inc., 미국, `https://ai-gateway.vercel.sh/v1/chat/completions`, 모델 `deepseek/deepseek-v4.1-flash`)로 다시 전송됩니다. 이 대체 경로는 운영 서버에 설정되어 있습니다(2027-01-01 확인).
- 요청에는 앱을 식별하는 문자열(`User-Agent: AIJaumak-Android/1.0`)이 함께 전송됩니다.

### 직접 입력한 API 키 방식
- 번역 요청은 사용자가 설정한 LLM API 주소로만 전송되며 자체 Worker를 거치지 않습니다. API 키는 그 주소의 `Authorization` 헤더에만 포함됩니다.
- 선택한 LLM 제공자는 요청을 처리하기 위해 자막 텍스트와 API 키를 받을 수 있으며, 보유·이용 방식은 해당 제공자의 약관·개인정보 처리방침을 따릅니다.

### YouTube
- 앱은 `youtube.com`에서 영상의 자막 데이터를 요청합니다. 재생 중인 영상의 ID를 확인하기 위해 영상 제목으로 YouTube 검색(`youtubei/v1/search`)을 호출할 수 있습니다. YouTube/Google의 개인정보 처리방침이 적용됩니다.

## 3. 서버가 저장하는 정보와 보관기간
- **자막 본문**: Worker는 자막 텍스트를 저장소(Durable Object)에 저장하지 않습니다. 다만 요청은 중계·추론 제공자(OpenCode, Vercel AI Gateway, 모델 제공자)로 전달되며 각 제공자의 처리 조건이 적용됩니다. OpenCode는 자체 문서에서 프롬프트를 상위 모델 제공자로 전달하고 자체적으로 저장하지 않는다고 밝히고 있으며, 모델 제공자별 보유기간은 모델마다 다릅니다.
- **구독 구매 토큰**: Worker는 토큰 원문을 저장소에 저장하지 않습니다. 구독 확인 결과를 Cloudflare 캐시에 토큰의 SHA-256 해시를 키로 저장하며 보관 시간은 활성 10분·비활성 1분입니다. 요청 한도 카운터(일일 요청 수·문자 수·동시 요청 슬롯)가 토큰 해시를 기준으로 Durable Object에 당일 동안 저장됩니다.
- **운영 로그**: Worker는 요청마다 이벤트 종류(`chat`·`chat_fail`·`chat_fallback`), 구독 상태 구분, 모델, 응답 상태, 토큰 수를 기록합니다. 자막 텍스트와 구매 토큰은 로그에 기록하지 않습니다. 로그는 Cloudflare Workers Logs(`observability.enabled = true`)에 수집되며, Cloudflare 문서상 보존 기간은 최대 7일입니다.
- **크레딧 키(선불 라이선스 키 `ytk_`)**: 설정 > 번역 엔진의 '크레딧 키' 탭에 `ytk_` 키를 넣으면, 앱은 이 키를 `Authorization: Bearer` 헤더에 담아 Worker의 `/api/me`(잔액·사용 토큰·사용 크레딧 조회)와 `/v1/chat/completions`(자막 번역)로 보냅니다. 앱의 '크레딧 구매 사이트 열기' 버튼은 브라우저로 Worker의 `/buy` 페이지를 열고, 결제(PayApp·PayPal)와 라이선스 키 이메일 발송(Resend)은 그 페이지에서 처리됩니다. Worker는 라이선스 기록을 크레딧 키의 SHA-256 해시를 키로 저장하며(남은 크레딧·사용 토큰·사용 크레딧·구매 이메일·사용 시각), 주문 기록에는 구매 이메일과 암호화된 라이선스 키를 키 재발송용으로 보관합니다. 크레딧 사용 로그(키 해시·이메일·모델·토큰 수·차감 크레딧·문자 수·접속 IP·국가·User-Agent)도 저장되고, 번역 요청마다 사용 토큰에 따라 크레딧이 차감됩니다. 앱은 카드 정보를 받거나 저장하지 않습니다. 이미 번역이 끝나 기기에 저장된 캐시가 있는 영상은 번역 서버를 호출하지 않고 캐시를 그대로 표시합니다.

## 4. 권한 사용 목적 (기기 안에서 처리)
- **접근성 서비스**: 유튜브 앱이 화면에 있고 플레이어가 보이는지 확인하는 데만 사용합니다. 이때 읽는 값은 포그라운드 앱의 패키지명, 유튜브 플레이어 영역(뷰)의 뷰 ID, 그 영역의 화면 좌표뿐입니다. 자막·댓글·검색어 등 화면의 텍스트는 읽지 않으며 다른 앱의 내용도 읽지 않습니다. 사용자를 대신해 화면을 클릭하거나 입력하지 않습니다.
- **알림 접근(NotificationListenerService)**: 유튜브 앱의 재생 제목·길이·재생 위치·재생 상태를 읽어 자막 표시 시점을 맞추는 데만 사용합니다. 이 권한은 `MediaSessionManager.getActiveSessions()` 접근을 위해 켜며, 알림 내용은 읽거나 저장하지 않습니다.
- **다른 앱 위에 표시**: 번역 자막 오버레이를 그리는 데 사용합니다.
- **알림 표시·포그라운드 서비스**: 자막 서비스가 실행 중임을 알리는 알림을 표시합니다.
- **인터넷**: 위 번역·구독 확인·YouTube 요청에 사용합니다.
- 위 접근으로 읽은 화면 상태·재생 정보는 기기 밖으로 전송하거나 별도로 저장하지 않습니다.

## 5. 수집하지 않는 정보
- 이름, 이메일, 주소, 연락처, 위치, 사진 등 개인 식별 정보를 수집하지 않습니다.
- 광고 식별자를 사용하지 않으며, 분석·광고 SDK를 포함하지 않습니다.
- 번역 기록을 계정과 연결해 보관하지 않습니다.

## 6. 제3자 제공 및 국외 처리

| 수령자 | 국가/지역 | 목적 | 전달 항목 | 보유기간 |
|---|---|---|---|---|
| Google LLC (Google Play Billing, Google Play Developer API) | 미국 | 구독 결제·구독 상태 확인 | 구매 토큰(구독 상태 확인 요청) | Google 정책 |
| Google LLC (YouTube) | 미국 | 자막·영상 정보 조회 | 영상 ID, 재생 중인 영상 제목(검색 시) | Google 정책 |
| Cloudflare, Inc. | 미국, 전 세계 네트워크 | Worker 실행, 구독 확인 캐시·요청 카운터, 운영 로그 | 구매 토큰(해시 키), 자막 텍스트(전달 후 저장 안 함), 요청 로그 | 캐시 최대 10분, 요청 카운터 당일, 로그 최대 7일 |
| Anomaly Innovations, Inc. (OpenCode Inference) | 미국 | 번역 추론 중계 | 자막 텍스트, 모델 요청 | 프롬프트 미저장(상위 모델 제공자로 전달) |
| Vercel Inc. (Vercel AI Gateway) | 미국 | 대체 번역 추론(OpenCode 402/429 시) | 자막 텍스트, 모델 요청 | 게이트웨이 메타데이터 로그 30일(Vercel 문서) |
| 모델 제공자(모델별 상이) | 모델별 상이 | 실제 번역 추론 | 자막 텍스트 | 모델별 상이 |

- 위 처리는 대한민국 밖(미국 등)에서 이루어질 수 있습니다. Worker 설정에는 처리를 특정 국가로 제한하는 설정이 없습니다.
- 사용자가 직접 입력한 API 키 방식에서는 사용자가 선택한 LLM 제공자가 수령자가 됩니다.

## 7. 문의
개인정보 처리에 대한 문의·삭제 요청은 sovit79@gmail.com 으로 연락해 주세요.

---

## English summary

This app (package `kr.yonglong.ytllmsubtitle`) has no account. Translation has three data paths.

**Subscription mode (default).** Payment is handled by Google Play Billing; the app and its server never receive or store card data. The app sends the Google Play purchase token to the developer's Cloudflare Worker (`yt-llm-subtitle-proxy.sovit79.workers.dev/api/license/activate`) and to `/v1/chat/completions` as a Bearer token. The Worker verifies the token with the Google Play Developer API (`androidpublisher.googleapis.com`). Caption text and the model name (default `deepseek-v4.1-flash`) are forwarded to OpenCode Inference (Anomaly Innovations, Inc., United States), which passes prompts to the selected model provider. If OpenCode returns HTTP 402 or 429, the same request is re-sent to Vercel AI Gateway (Vercel Inc., United States, model `deepseek/deepseek-v4.1-flash`); this fallback is configured in production (checked 2027-01-01). Requests carry the `User-Agent: AIJaumak-Android/1.0`.

**Own-key mode.** Requests go only to the LLM endpoint the user configures, never through the developer's Worker; the API key is sent only in that endpoint's Authorization header.

**YouTube.** The app requests caption data from youtube.com and may call YouTube search (`youtubei/v1/search`) with the currently playing video title to resolve the video ID.

**What the server stores.** The Worker does not store caption text in its Durable Object. It does not store the raw purchase token; the subscription check result is cached at the edge keyed by the token's SHA-256 hash (10 minutes active, 1 minute inactive), and daily rate-limit counters (requests, characters, concurrency slots) are stored per token hash in a Durable Object for the current day. Operational logs record event type, subscription state, model, status and token counts — not caption text or the purchase token — and Cloudflare Workers Logs are retained for up to 7 days per Cloudflare documentation. **Credit-key mode.** A `ytk_` prepaid licence key entered under Settings > Translation engine > 'Credit key' is sent as a Bearer token to the Worker's `/api/me` (balance, tokens used, credits spent) and `/v1/chat/completions` (caption translation). The app's 'Open credit purchase page' button opens the Worker's `/buy` page in the browser; payment (PayApp/PayPal) and licence-key email (Resend) are handled on that page. The Worker stores a licence record keyed by the key's SHA-256 hash (remaining credits, tokens used, credits spent, purchase email, timestamps) and order records with the purchase email and an encrypted copy of the key for key resend; a usage log (key hash, email, model, tokens, credits charged, characters, IP/country, User-Agent) is stored and credits are deducted per translation request based on tokens used. The app never receives or stores card data. Completed translations are loaded from the on-device cache without calling the translation server.

**Permissions (on-device only).** Accessibility service: used only to check that YouTube is in the foreground and its player view is visible; it reads the foreground package name, the player view ID and its on-screen bounds — not caption/comment/search text, and it never clicks or types. Notification access (NotificationListenerService): enabled only for `MediaSessionManager.getActiveSessions()`, reading YouTube's media-session title, duration, playback position and state to time subtitles; notification content is not read or stored. Display over other apps: draws the subtitle overlay. Notifications/foreground service: shows the running-service notification. None of this screen or playback information is sent off the device.

**Not collected.** No name, email, address, contacts, location or photos; no advertising ID; no analytics or ads SDK; translation history is not linked to any account. Data may be processed outside Korea (including the United States). Contact: sovit79@gmail.com.
