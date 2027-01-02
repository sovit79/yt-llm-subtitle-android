# yt-llm-subtitle-proxy — 구독 검증 + OpenCode 중계 Worker

AI 자막 리번역 Android 앱이 쓰는 Cloudflare Worker입니다. 앱은 OpenCode 키를 갖지 않고, 이 Worker만 호출합니다.

## 환경 변수 / 시크릿

| 이름 | 종류 | 설명 |
|---|---|---|
| `OPENCODE_API_KEY` | secret | OpenCode 추론 API 키 (서버에만 있음) |
| `VERCEL_AI_GATEWAY_KEY` | secret | Vercel AI Gateway 폴백 키 (워커 전용, Hermes용 키와 별도). OpenCode가 429/402(한도 소진)일 때 `deepseek/deepseek-v4.1-flash` @ `https://ai-gateway.vercel.sh/v1/chat/completions`로 자동 폴백. 없으면 폴백 비활성(기존 동작). 선택 var: `VERCEL_AI_GATEWAY_BASE`, `VERCEL_FALLBACK_MODEL` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | secret | Play Developer API 서비스 계정 JSON (구독 검증용) |
| `DEV_TEST_TOKEN` | secret | (선택) 개발용 테스트 토큰. `ENABLE_DEV_TOKEN=0` 이면 무시 |
| `PACKAGE_NAME` | var | `kr.yonglong.ytllmsubtitle` |
| `OPENCODE_BASE` | var | `https://opencode.ai/inference/go/openai/v1/chat/completions` |
| `DEFAULT_MODEL` / `ALLOWED_MODELS` | var | `deepseek-v4.1-flash` |
| `ENABLE_DEV_TOKEN` | var | `1`이면 DEV_TEST_TOKEN 허용 (배포 빌드에선 `0`) |
| `DAILY_REQUESTS` / `DAILY_CHARS` / `MAX_CONCURRENT` | var | 요금 폭주 방지 한도 |

## 엔드포인트

- `GET /health` → `{ok, opencodeKeyConfigured, vercelKeyConfigured, playConfigured, devTokenEnabled, ...}`
- `POST /api/license/activate` `{token}` → `{active, state, productId, expiresAt}` — Play `purchases.subscriptionsv2` 검증
- `POST /v1/chat/completions` — `Authorization: Bearer <purchaseToken>`, 구독이 활성이면 OpenCode로 중계

## 배포

```bash
cd proxy
npx wrangler deploy
npx wrangler secret put OPENCODE_API_KEY
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
# Vercel AI Gateway 폴백(선택): 키 받으면 아래 1회 실행
npx wrangler secret put VERCEL_AI_GATEWAY_KEY
# 또는 테스트→시크릿→배포→/health 검증을 한 번에:
#   VERCEL_AI_GATEWAY_KEY_FILE=/path/key.txt bash tools/deploy-vercel-fallback.sh
```

Play Console 사용자 및 권한에서 서비스 계정에 "재무 데이터 보기 / 주문 및 구독 관리" 권한을 주고, Google Cloud에서 `androidpublisher.googleapis.com`을 사용 설정해야 합니다.

## Chrome 확장용 선불 크레딧 (v1.9.0)

같은 Worker가 Chrome 확장의 크레딧 결제·라이선스 중계도 담당합니다.

| 이름 | 종류 | 설명 |
|---|---|---|
| `STORE` | Durable Object | 라이선스(해시)·주문·크레딧 원장·멱등 키·레이트리밋 |
| `LICENSE_ENC_KEY` | secret | 주문에 임시 보관하는 라이선스 키 AES-GCM 암호화 키 (32B hex) |
| `ADMIN_TOKEN` | secret | 관리자 API(`/api/admin/grant|revoke|license|order|orders`) Bearer 토큰 |
| `PAYAPP_USERID` / `PAYAPP_LINKKEY` / `PAYAPP_LINKVAL` | var/secret/secret | PayApp 가맹점 인증. `PAYAPP_REQUESTKEY`(secret, 선택) 설정 시 웹훅 hash(`sha256(userid+responsedate+requestkey)`)까지 검증 |
| `PAYPAL_EMAIL` | var | PayPal 표준결제 수취 이메일. `_xclick` + IPN(`ipnpb.paypal.com` 역검증) |
| `PUBLIC_BASE` | var | 공개 URL (`https://yt-llm-subtitle-proxy.sovit79.workers.dev`) |
| `CREDITS_PER_1K_TOKENS` | var | 1,000 토큰당 차감 크레딧 (코드 기본 5, 현재 0.2, 1크레딧≈1원) |
| `LICENSE_DAILY_REQUESTS` / `LICENSE_DAILY_CHARS` / `LICENSE_MAX_CONCURRENT` | var | 라이선스 키 일일·동시 한도 (확장은 6병렬) |
| `SALE_TG_TOKEN` / `SALE_TG_CHAT` | secret/secret (선택) | 결제 완료(페이앱 `pay_state=4`·PayPal `Completed`, 중복 웹훅 제외) 시 텔레그램 매출 알림. 둘 중 하나라도 없으면 알림 생략(웹훅은 정상) |

| 엔드포인트 | 설명 |
|---|---|
| `GET /buy` (+`/buy.css`, `/buy.js`) | 충전 페이지 (PayApp 원화 · PayPal USD). `?lang=<locale>`로 47개 언어(ko + 확장 46개 로케일) 지원, `Accept-Language` 폴백, `?lang=` 사용 시 `ytlang` 쿠키 저장 |
| `POST /api/checkout` `{plan, provider?, phone?, lang?}` | 주문 생성 → `{orderId, payurl}`. PayApp은 서버에서 `payrequest` 호출. `lang`/`Accept-Language` 기준으로 오류 메시지 다국어 |
| `GET /api/order?id=&lang=` | 주문 상태. 결제 완료 시 라이선스 키(복호화) 반환. 오류 메시지 다국어 |
| `POST /webhook/payapp` | feedbackurl. `pay_state=4` 완료, `9/64` 취소·환불(크레딧 회수), `70/71` 부분취소, `8/32` 요청취소 |
| `POST /webhook/paypal` | IPN. `payment_status=Completed` → 크레딧 지급, `Refunded/Reversed` → 회수 |
| `GET /api/me` | Bearer `ytk_…` → `{credits, tokens, totalSpent}`. 오류 메시지 다국어(`lang`) |
| `POST /v1/chat/completions` | Bearer `ytk_…`(확장) 또는 Play purchaseToken(앱). 확장은 UA 검사 없이 키로만 인증 |

플랜(크레딧): `k1000`=1,000 / `k3000`=3,200 / `k5000`=5,500 / `k10000`=12,000 / `k30000`=39,000 · `u5`=6,000 / `u10`=13,000 / `u20`=28,000.

다국어: `src/i18n.js` + `src/i18n-data.js`(47개 로케일). 확장 `i18n-data.js`의 기존 번역(앱명·서버명·문의/환불·복사 등)을 재사용하고 나머지 UI 문구는 `tools/gen-i18n.py`로 생성. `html lang`/`dir`(ar·he·fa·ur=RTL) 반영.

보안 메모: 라이선스 키는 `ytk_`+160비트 랜덤, DB에는 SHA-256 해시만 저장. 주문 ID는 144비트 랜덤. 웹훅은 상수시간 비교 + 금액·통화·주문 대조 + 제공자 ref 멱등. PayPal IPN은 원문 역전송 검증 없이는 거부. 페이로드 크기 제한(체크아웃 2KB, 웹훅 32KB), 주문 생성 IP 레이트리밋, 충전 페이지 CSP `default-src 'none'`.

2027-01(T2977) 보안 보강:
- `POST /v1/chat/completions`는 업스트림 호출 **전에** `license_hold`로 1크레딧을 예약한다(DO 직렬화). 응답 후 `license_charge(hold:true)`로 정산, 실패·오류 시 `license_unhold`로 반환 → 1크레딧 라이선스 동시 요청 초과 서빙 차단.
- 관리자 인증은 실패 카운터(`admdeny:<ip>`, 30회/10분)를 토큰 비교 **전에** `rl_peek`로 검사해 초과 시 429.
- `POST /api/key/resend`는 가입 여부와 무관하게 동일한 응답(같은 문구·상태)을 반환한다. 이메일 열거 불가(메일 발송만 실제 내역에 대해 수행).

## 배포 정본

2027-01-01(T2838): Worker 배포 정본은 이 저장소 `proxy/`입니다(wrangler.toml·tests·README). 소스 최신본은 모노레포 `yt-llm-subtitle/proxy/src`에서 포트했으며, 이후 수정은 이쪽에 반영합니다. `npx wrangler deploy`는 대표 승인 후 집행.

2027-01-02(T2998): 모노레포의 Gemini 계보(`chore/t2838-proxy-wrangler-canonical` → `fix/t2995-proxy-t2977-gemini-lineage`)를 이 리포 `main`으로 머지했다. 이 머지로 `src/index.js`·`src/store.js`·`src/admin.js`·`test-local.mjs`·`package.json`이 Gemini 계보 기준이 되었고, 관리자 AI 설정은 2슬롯(`saved.servers{amr,gemini}` + `saved.active`)이다. Gemini 업스트림 시크릿 `GEMINI_PROXY_TOKEN`(값은 Worker에만) 사용. `i18n-data.js`는 이 리포의 최신본(T2735 토큰 과금 문구)을 유지했다. 이후 배포는 이 리포 `main`에서 한다.
