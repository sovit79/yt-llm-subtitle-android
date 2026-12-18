# yt-llm-subtitle-proxy — 구독 검증 + OpenCode 중계 Worker

AI 자막 리번역 Android 앱이 쓰는 Cloudflare Worker입니다. 앱은 OpenCode 키를 갖지 않고, 이 Worker만 호출합니다.

## 환경 변수 / 시크릿

| 이름 | 종류 | 설명 |
|---|---|---|
| `OPENCODE_API_KEY` | secret | OpenCode 추론 API 키 (서버에만 있음) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | secret | Play Developer API 서비스 계정 JSON (구독 검증용) |
| `DEV_TEST_TOKEN` | secret | (선택) 개발용 테스트 토큰. `ENABLE_DEV_TOKEN=0` 이면 무시 |
| `PACKAGE_NAME` | var | `com.sovit.ytllmsubtitle` |
| `OPENCODE_BASE` | var | `https://opencode.ai/inference/go/openai/v1/chat/completions` |
| `DEFAULT_MODEL` / `ALLOWED_MODELS` | var | `deepseek-v4.1-flash` |
| `ENABLE_DEV_TOKEN` | var | `1`이면 DEV_TEST_TOKEN 허용 (배포 빌드에선 `0`) |
| `DAILY_REQUESTS` / `DAILY_CHARS` / `MAX_CONCURRENT` | var | 요금 폭주 방지 한도 |

## 엔드포인트

- `GET /health` → `{ok, opencodeKeyConfigured, playConfigured, devTokenEnabled}`
- `POST /api/license/activate` `{token}` → `{active, state, productId, expiresAt}` — Play `purchases.subscriptionsv2` 검증
- `POST /v1/chat/completions` — `Authorization: Bearer <purchaseToken>`, 구독이 활성이면 OpenCode로 중계

## 배포

```bash
cd proxy
npx wrangler deploy
npx wrangler secret put OPENCODE_API_KEY
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
```

Play Console 사용자 및 권한에서 서비스 계정에 "재무 데이터 보기 / 주문 및 구독 관리" 권한을 주고, Google Cloud에서 `androidpublisher.googleapis.com`을 사용 설정해야 합니다.
