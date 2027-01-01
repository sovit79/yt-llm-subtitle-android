# AI 자막 리번역 (Android)

![AI 자막 리번역 Android 배너](docs/images/banner.png)

유튜브 **앱**으로 영상을 보면서, 번역한 자막을 **화면 위에 오버레이**로 띄워 주는 안드로이드 앱입니다.
크롬 확장 [`yt-llm-subtitle`](https://github.com/sovit79/yt-llm-subtitle)의 안드로이드 버전입니다.

## 설치

[**Google Play 내부 테스트로 설치하기 →**](https://play.google.com/apps/testing/kr.yonglong.ytllmsubtitle?utm_source=github&utm_medium=readme&utm_campaign=yt-llm-subtitle-android&utm_content=readme_install_play) — **정식 출시 전이라 지금은 테스트 참여 후 설치**합니다(참여 페이지에서 같은 Google 계정으로 등록 → Play에서 설치).
테스터가 아니면 [**v1.0.7 APK 직접 설치**](https://github.com/sovit79/yt-llm-subtitle-android/releases/download/v1.0.7/app-release.apk) — GitHub 릴리스 자산(약 22MB).
⚠️ **월 구독(₩2,900)이 활성 상태여야 번역이 열립니다.** 원본 자막(자동 자막 포함)이 없는 영상과 라이브는 번역할 수 없습니다 → [알려진 제한](#알려진-제한)

- **오버레이 자막** — 유튜브 앱 위에 번역 자막을 띄우고, 손가락으로 끌어서 위치를 옮길 수 있습니다(세로/가로 위치 따로 저장). 화면 오른쪽의 `자막` 버튼도 끌어서 옮길 수 있고, 화면 아래로 끌어 내리면 자막이 꺼집니다
- **47개 언어** — 번역 대상 언어를 고르거나 "기기 언어로 자동"으로 두면 폰 언어로 번역합니다. **앱 UI는 46개 언어**(설정 → 앱 언어에서 선택, 기기 언어 자동)
- **월 구독 무제한** — Google Play 월 구독(₩2,900) 하나로 OpenCode 최신 모델을 무제한 사용. API 키 발급·관리 불필요
- **구독 없으면 동작 안 함** — 서버가 Google Play 구독을 확인해야만 번역이 열립니다
- **키는 앱에 없다** — OpenCode 키는 Cloudflare Worker 시크릿에만 있고, 앱은 Worker만 호출합니다
- **데모 영상**: [youtu.be/GeLw6RCnd0k](https://www.youtube.com/watch?v=GeLw6RCnd0k) — 앱 권한 사용 모습(접근성 서비스 + 포그라운드 서비스 알림 + 번역 자막 오버레이)
- **소개 글**: [유튜브 앱 자막, 내 LLM으로 번역해 화면 위에 띄우는 안드로이드 앱 만들었다 (티스토리)](https://sovit79.tistory.com/247)
- **업데이트 글 (1.0.2)**: [유튜브 자막 번역 앱 1.0.2 업데이트 — 플로팅 '자막' 버튼, 끌어서 끄기 (티스토리)](https://sovit79.tistory.com/249)
- **업데이트 글 (1.0.4)**: [유튜브 자막 번역 앱 1.0.4 업데이트 — 중국 드라마 자막이 중국어로 나오던 버그 4개를 잡았다 (티스토리)](https://sovit79.tistory.com/255)
- **업데이트 글 (1.0.6)**: [유튜브 자막 번역 앱 1.0.6 업데이트 — 다른 앱 갔다 오면 자막이 사라지던 진짜 이유 (티스토리)](https://sovit79.tistory.com/264)
- **업데이트 글 (1.0.7)**: [유튜브 자막 번역 앱 1.0.7 업데이트 — 문장별 표시시간 스냅과 싱크 재앵커 (티스토리)](https://sovit79.tistory.com/266)
- **Chrome 확장 홍보 카드·공유 버튼 (1.0.5)** — 홈 화면에서 Chrome 웹 스토어 설치 링크와 공유 버튼(앱 소개 + Play/Chrome 링크)을 사용자 언어로 표시
- **자막 유지 수정 (1.0.6)** — 다른 앱에 갔다 돌아오거나 광고 뒤에도 자막이 유지됩니다. 유튜브가 같은 영상의 제목을 번역 제목/원제목으로 번갈아 알려줄 때 길이·채널·재생 위치로 같은 영상임을 판별하고, 번역 제목은 길이+채널로 다시 찾습니다
- **문장별 표시시간 스냅 (1.0.7)** — Chrome 확장 v1.9.6 규칙을 이식했습니다. 구두점이 없는 중국어 원문(공백으로 붙여진 표현)도 구절 단위로 쪼개고, 원문 글자수 가중치로 표시 시간을 나눠 말하는 속도에 맞춰 문장이 바뀝니다. 자막 최대 너비·한 줄 최대 글자 수(기본 48) 슬라이더도 추가했습니다
- **싱크 재앵커 (1.0.7)** — 유튜브가 알려주는 재생 위치가 오래 멈춰 있어도 자막이 앞서 나가지 않도록, 위치를 주기적으로 다시 고정합니다
- **릴리스**: [v1.0.7](https://github.com/sovit79/yt-llm-subtitle-android/releases/tag/v1.0.7) (이전 [v1.0.6](https://github.com/sovit79/yt-llm-subtitle-android/releases/tag/v1.0.6))

## 스크린샷

| 홈 | 설정 |
|---|---|
| ![홈 화면](docs/images/shot_rel_home1.png) | ![설정 화면](docs/images/shot_rel_set1.png) |

## 동작 방식

1. `NotificationListenerService`로 유튜브 앱의 **MediaSession**(제목·재생 위치·길이·채널)을 읽습니다.
2. `AccessibilityService`로 유튜브 앱이 앞에 있고 플레이어가 화면에 있는지 확인합니다.
3. 영상 ID를 정합니다 — 제목 검색(YouTube InnerTube search)으로 길이·제목이 맞는 영상을 고르거나, 유튜브 앱에서 **공유 → AI 자막 리번역**을 쓰면 그 영상으로 바로 이동합니다(한 번 공유한 영상은 제목으로 기억).
4. `youtube.com/youtubei/v1/get_panel`에서 원본 자막을 받아 문장 단위로 쪼개고, 청크 단위로 **병렬 번역**합니다.
5. `TYPE_APPLICATION_OVERLAY` 창으로 자막을 표시합니다. 재생 위치는 MediaSession 위치를 따라가고, 화면의 작은 `자막` 버튼으로 켜고 끕니다.
6. 번역 요청은 앱에 입력된 API 주소(기본: 구독용 Worker)로 OpenAI Chat Completions 형식으로 보냅니다. 결과는 영상별 캐시(`files/ytcache`)에 저장되어 다시 볼 때 LLM을 다시 부르지 않습니다.

## 구독 구조 (왜 서버가 있나)

```
[앱] --(Purchase token)--> [Cloudflare Worker: yt-llm-subtitle-proxy] --(Bearer OPENCODE_API_KEY)--> [OpenCode]
 └ 번역 요청 ───────────────┤ Play Developer API로 구독 확인 (subscriptionsv2)   ├─ 일일/동시 요청 한도 (Durable Object)
```

- 앱에는 **API 키가 없습니다**. 키는 Worker 시크릿 `OPENCODE_API_KEY`에만 있습니다 → APK를 뜯어도 키가 나오지 않습니다.
- 앱이 Play 결제의 `purchaseToken`을 Worker로 보내면, Worker가 Play Developer API(`purchases.subscriptionsv2`)로 구독이 활성인지 확인하고 통과시키면 번역을 중계합니다.
- Worker 소스는 [`proxy/`](proxy/)에 있습니다. 직접 쓰려면 본인 Worker를 만들고 `OPENCODE_API_KEY`·`GOOGLE_SERVICE_ACCOUNT_JSON`(Play 서비스 계정) 시크릿을 넣으면 됩니다.

## 개발자용 설치·빌드

스토어/APK 설치가 아닌 직접 빌드로 쓸 때만:

요구: Android Studio(또는 Android SDK 36 + JDK 17). `minSdk 29`, `targetSdk 36`.

```bash
git clone https://github.com/sovit79/yt-llm-subtitle-android.git
cd yt-llm-subtitle-android
./gradlew :app:assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:bundleRelease        # 서명 설정이 있으면 AAB도 만듭니다
```

- 릴리스 서명: 프로젝트 루트에 `keystore.properties`(gitignore됨: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`)를 두면 release 빌드에 자동 적용됩니다.
- 디버그 전용 테스트 토큰: `YTLLM_DEV_TOKEN` 환경변수(또는 `-PytllmDevTestToken=`)로 넣으면 "테스트 구독" 버튼이 동작합니다. 비워 두면 일반 빌드에서 비활성입니다.
- 서버: `cd proxy && npx wrangler deploy` (아래 `proxy/README.md` 참고)

## 사용 방법

1. 앱을 열고 **월 구독 시작하기** → Google Play 결제.
2. 준비물 3개를 켭니다: 알림 권한 / 다른 앱 위에 표시 / **유튜브 앱 감지** 접근성 서비스.
3. **자막 시작** 을 누르면 상태 알림이 생기고 서비스가 실행됩니다.
4. 유튜브 앱에서 아무 영상이나 재생합니다. 자막을 받아 번역이 끝나면 영상 위에 번역 자막이 뜹니다.
5. 자막 박스를 **끌어서** 원하는 위치로 옮깁니다. `자막` 버튼으로 표시를 켜고 끕니다.
6. 자동 인식이 안 되면(제목이 번역돼 보이는 영상 등) 유튜브 앱에서 **공유 → AI 자막 리번역** 을 누릅니다.

### 설정

| 항목 | 설명 |
|---|---|
| 번역 대상 언어 | 47개 언어 + "기기 언어로 자동" (기본) |
| 원본 자막 언어 | 자동 감지 또는 지정 |
| 말투 | 기본 / 귀여운 / 상남자 / 반말 / 존댓말 / 위트 / 초간결 / 직접 입력 |
| 표시 방식 | 번역만 / 원본+번역 / 원본만 |
| 글자 크기·싱크 조정 | ms 단위, 문장 단위 분할 싱크 |
| 배경 불투명도 | 0%(투명)~100%, 자막 박스 검은 배경 농도 |
| 글자 색 | 흰색 / 노랑 / 초록 / 하늘 / 분홍 |
| 문제 해결 | "현재 영상 다시 분석" · "캐시 삭제 후 재시작" (캐시·영상 기억 초기화) |
| 앱 언어 | 기기 언어 / 한국어 / English |
| 번역 엔진(직접 키) | 본인 OpenAI 호환 API 주소·키·모델로도 쓸 수 있음 |

## 개인정보

이 앱은 계정을 만들지 않습니다. 설정·번역 캐시·(직접 입력한 경우) API 키는 기기 내부에만 저장됩니다. 구독 확인을 위해 Google Play 구매 토큰을 Worker로 보내고, 번역할 자막 텍스트를 구독 Worker(또는 사용자가 지정한 LLM API)로 보냅니다. 자세한 내용은 [PRIVACY.md](PRIVACY.md)를 확인하세요.

## 알려진 제한

- 유튜브에 원본 자막(자동 자막 포함)이 없는 영상과 라이브 스트림은 번역할 수 없습니다.
- 유튜브 앱 업데이트로 화면 구조(리소스 ID)가 바뀌면 영상 감지가 깨질 수 있습니다.
- 구독은 Google Play 결제 기준이며, 해지·환불은 Play 스토어 구독 화면에서 합니다.
- 이 앱은 YouTube·Google과 제휴하거나 승인을 받은 제품이 아닙니다.

## 검증 — 성공 판정은 결과물로만

| 주장 | 판정 기준 | 관찰 (2026-12-18) |
|---|---|---|
| 릴리스 빌드 성공 | `:app:bundleRelease` BUILD SUCCESSFUL | `app-release.aab` 7,658,289 B (versionName 1.0.2 / versionCode 3; 1.0.1은 7,657,103 B) |
| 실기기 설치·버전 | `adb shell dumpsys package` versionName | Galaxy Z Fold7(SM-F966N), versionName `1.0.1`, versionCode `2` |
| 구독 경로 번역 | Worker 경유로 자막 번역 완료 | 13시간 영상 `DU7LN966SlE` 5,365줄 전체 번역 · `jNQXAC9IVRw` 5줄 번역 |
| 구독 검증 API | 서버가 Play Developer API로 토큰 확인 | 잘못된 토큰 → `{"active":false,"state":"NOT_FOUND"}` · 시크릿 키 미설정 아님(`/health` ok) |
| 오버레이 드래그 | 자막 박스 위치 변화 + 저장 | 가로 방향 실기기에서 `lp y 136 → 484`, `ovYFrac 0.448` 저장 후 재진입 시 복원 |
| 포그라운드 서비스 | 알림 상시 표시 | 알림창에 "AI 자막 리번역" 진행 알림 확인(데모 영상 0:04) |
| Play 내부 테스트 | Play Console 트랙 상태 | 1.0.2(버전 코드 3) 배포(12월 19일 14:22, "내부 테스터에게 제공됨"). 이전 1.0.1은 12월 18일 16:31 |
| 드래그로 끄기 | 필을 아래로 끌어 놓으면 서비스 종료 | 드래그 중 타깃 `여기로 끌어서 끄기` 표시, 아래 14%에서 `놓으면 꺼짐`/`끄기`로 전환, 손 떼면 오버레이 윈도우 0개(실기기 캡처: `docs/images/blog102-*.png`) |
| 1.0.4 내부 테스트 | Play Console 트랙 요약 | `최신 출시 버전: 5 (1.0.4)` · `내부 테스터에게 제공됨` (12월 20일 11:22) |
| zh→ko 번역 | 오버레이 캡처 | 중국 드라마 `qOTk9VH7l1Y` 자막 6537줄 전부 한국어 번역, 오버레이 캡처 `docs/images/blog104-overlay.png` |
| 공유 냉시작 | 로그 `manual share`→`resolved` | 서비스 꺼진 상태에서 공유 → 약 0.9초만에 영상 해석, 캐시 번역 로드 |
| 캐시 초기화 | 로그 `reset requested` + 캐시 폴더 | `cleared 3 cache files` · `ytcache` 비어 있음 · 설정은 유지 |
| 1.0.6 내부 테스트 | Play Console 트랙 요약 | `최신 출시 버전: 7 (1.0.6)` · `내부 테스터에게 제공됨` (12월 23일 11:55) |
| 번역 제목 전환 대응 | logcat `title flip for same video` | 다른 앱 복귀 시 제목이 번역 제목으로 바뀌어도 `cues=3914` 유지·재분석 없음(이전엔 `resolution failed` → 자막 0) |
| 길이+채널 폴백 | logcat `duration+channel pick` | `title_map`에서 원제목 키를 지우고 열어도 `duration+channel pick=glybbiy1whA dur=true` → 캐시 3914줄 로드 |

## 함정 (직접 겪은 것)

1. **가로 전체화면에서 플레이어를 못 찾음** — 접근성 서비스 XML에 `flagRetrieveInteractiveWindows`를 넣고, 유튜브의 모든 윈도우를 돌며 `next_gen_watch_container_layout` 노드를 찾아야 잡힙니다.
2. **세로 자막이 영상 밖에 뜸** — 세로/가로 위치를 따로 저장(`ovYFrac` / `ovYFracP`)하고 `currentWindowMetrics`로 회전을 감지해야 합니다.
3. **`subExpiresAt`이 문자열 `"null"`로 저장됨** — `JSONObject.isNull()`을 먼저 확인하지 않으면 만료일 파싱에서 터집니다.
4. **transcript 패널 base64** — 디코딩 버퍼를 `inner.size + 3`으로 잡아야 합니다(패딩 포함).
5. **Worker 429 "동시 번역 요청이 많습니다"** — 동시 요청 5개 제한. 슬롯은 요청이 끝나면 즉시 반납하도록 `/release`를 추가했고(이전에는 90초 고정 만료라 5개/90초로 묶였음), 앱은 429를 받으면 대기 후 재시도합니다.
6. **중국어 원본 → 한국어인데 "번역 불필요"로 건너뜀** — `isSameLanguage`의 간체/번체 비교가 한쪽만 중국어여도 `true`를 반환하던 버그. 양쪽이 모두 `zh`일 때만 비교해야 합니다.
7. **공유로 연 영상이 곧바로 "영상 자동 인식 실패"로 덮임** — 공유 분석(`analyzeManual`)이 도는 동안 `pollLoop`이 제목 변경을 보고 `startAnalysis`를 불러 작업을 취소했습니다. 공유 처리 중에는 폴링 분석을 보류합니다.
8. **언어 설정을 바꾸면 인식 실패** — 설정 변경 시 재분석이 `hintId=null`로 제목 검색에 의존했습니다. 이미 푼 영상 ID(`videoId`/`sessionHintId`)를 힌트로 넘기고, 성공한 해석은 `title_map`에 저장하며, 제목 검색이 실패하면 채널명(artist) 검색 + 길이 매칭으로 재시도합니다.
9. **부분 번역을 "번역 완료"로 저장** — 청크가 실패해도 `completed=true`로 캐시해서 나머지가 빈 채였습니다. 모든 줄이 채워졌을 때만 완료로 저장하고, 완료가 아니면 다음 분석에서 이어서 번역합니다.
10. **삼성 One UI의 접근성 설정** — `settings put secure enabled_accessibility_services`로 넣어도 시스템이 되돌립니다. 설정 화면에서 직접 토글해야 하고, 앱을 `force-stop`하면 권한이 풀립니다. 재설치 직후에는 설정이 "사용 중"으로 보여도 실제로 바인딩되지 않을 수 있습니다(`dumpsys accessibility`의 `Bound services`가 비어 있음) — 설정 화면에서 껐다 켜거나 재부팅해야 붙습니다.
11. **Play Console 접근성/FGS 선언** — 둘 다 권한 사용 모습을 보여주는 **동영상 링크**가 필수입니다(데모 영상이 그것).
12. **화면 전환·광고 뒤 자막이 사라짐(1.0.6 수정)** — 유튜브는 같은 영상의 MediaSession 제목을 원제목 ↔ 번역 제목으로 번갈아 주고, 광고 중에는 번역 제목 + 광고 길이(예: 53000ms)를 줍니다. 앱이 제목 변경을 새 영상으로 보고 `cues`를 비운 뒤 번역 제목을 검색하지만 검색이 못 찾아(`resolution failed`) 실패가 박혔습니다. 길이·채널·재생 위치로 같은 영상을 판별해 `cues`를 유지하고, 해석한 영상을 `vid_index`(id·길이·채널)에 남겨 번역 제목도 길이+채널로 다시 찾도록 고쳤습니다.

## 파일 구조

```
app/src/main/java/com/sovit/ytllmsubtitle/
  MainActivity.kt              Compose UI (홈/설정 탭, 구독 카드, 준비물 체크리스트)
  YtSubService.kt              포그라운드 서비스 — MediaSession 추적·번역 파이프라인
  YtSubNotificationListener.kt YouTube MediaSession 읽기
  YtSubAccessibilityService.kt 유튜브 플레이어 감지
  YoutubeClient.kt             InnerTube 검색·자막 패널
  CueLogic.kt                  자막 분할·언어 해석
  Translator.kt                OpenAI 호환 번역 (청크 병렬)
  SubtitleOverlay.kt           오버레이 창 · 드래그 이동
  Billing.kt                   Play 구독 구매·복원·서버 검증
  Settings.kt                  SharedPreferences 설정
  I18n.kt                      한국어/English 문자열·47개 언어 목록
proxy/                         Cloudflare Worker (구독 검증 + OpenCode 중계)
docs/images/                   README·스토어용 이미지
```

## 관련 저장소

- [yt-llm-subtitle](https://github.com/sovit79/yt-llm-subtitle) — 같은 기능의 Chrome 확장 (내 LLM 키로 직접 번역)

## 라이선스

© 2026 sovit79. All rights reserved. 소스는 열람·참고용으로만 공개하며, 복사·수정·재배포·재판매는 서면 허가 없이 금지한다.

## ☕ 후원 (Solana)

SOL·USDC·USDT 모두 아래 하나의 주소(SPL 전용)로 보낼 수 있습니다. 다른 네트워크로 보내면 복구할 수 없으며, 다른 주소를 요구하는 메시지는 사기입니다.

```
7ezFFRe8fvEPPFySXcgUZoh9sHWN7De7gDCEVceVgDGm
```

가장 좋은 후원은 스토어 구매이고, 그다음이 코인입니다. 문의·수정 요청은 [sovit79@gmail.com](mailto:sovit79@gmail.com)으로 보내주세요. 이 앱은 YouTube와 제휴하거나 Google의 승인을 받은 제품이 아닙니다.
