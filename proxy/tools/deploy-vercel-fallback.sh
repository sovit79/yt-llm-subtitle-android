#!/usr/bin/env bash
# yt-llm-subtitle-proxy — Vercel AI Gateway 폴백 배포 (대표 A 선택, 2026-12-27)
#
# 사용법 (proxy/ 디렉터리 기준):
#   VERCEL_AI_GATEWAY_KEY='<워커 전용 키>' bash tools/deploy-vercel-fallback.sh
#   VERCEL_AI_GATEWAY_KEY_FILE=/path/to/key.txt bash tools/deploy-vercel-fallback.sh
#   bash tools/deploy-vercel-fallback.sh --skip-secret    # 시크릿 등록 없이 코드만 재배포
#
# 순서: 유닛테스트 → 시크릿 등록 → wrangler deploy → 라이브 /health 검증(200·opencodeKeyConfigured·vercelKeyConfigured).
# 키는 echo/로그에 절대 찍지 않는다(파이프로만 전달).
set -euo pipefail
cd "$(dirname "$0")/.."

WORKER_URL="https://yt-llm-subtitle-proxy.sovit79.workers.dev"
SKIP_SECRET=0
[ "${1:-}" = "--skip-secret" ] && SKIP_SECRET=1

echo "[1/4] unit tests"
node --test tests/vercel-fallback.test.mjs >/tmp/ytllm-vercel-test.log 2>&1 || { tail -30 /tmp/ytllm-vercel-test.log; exit 1; }
echo "      PASS"

if [ "$SKIP_SECRET" = "0" ]; then
  echo "[2/4] secret VERCEL_AI_GATEWAY_KEY"
  KEY="${VERCEL_AI_GATEWAY_KEY:-}"
  if [ -z "$KEY" ] && [ -n "${VERCEL_AI_GATEWAY_KEY_FILE:-}" ]; then
    KEY="$(tr -d '\r\n' < "$VERCEL_AI_GATEWAY_KEY_FILE")"
  fi
  if [ -z "$KEY" ]; then
    echo "FAIL: VERCEL_AI_GATEWAY_KEY 또는 VERCEL_AI_GATEWAY_KEY_FILE 필요" >&2
    exit 2
  fi
  printf '%s' "$KEY" | npx wrangler secret put VERCEL_AI_GATEWAY_KEY
else
  echo "[2/4] secret skip (--skip-secret)"
fi

echo "[3/4] deploy"
npx wrangler deploy 2>&1 | tee /tmp/ytllm-wrangler-deploy.log | grep -E "Uploaded|Deployed|Current Version ID" || true
VER="$(grep -o 'Current Version ID: .*' /tmp/ytllm-wrangler-deploy.log | awk '{print $4}' | tail -1)"

echo "[4/4] live health"
# 배포 직후 엣지 전파 전에는 구버전 응답이 오므로 최대 6회(5초 간격) 재시도.
H=""
for i in 1 2 3 4 5 6; do
  H="$(curl -fsS --max-time 20 "$WORKER_URL/health" || true)"
  if echo "$H" | grep -q '"ok":true' && echo "$H" | grep -q '"opencodeKeyConfigured":true' && echo "$H" | grep -q '"vercelKeyConfigured":true'; then break; fi
  sleep 5
done
echo "$H"
for k in ok opencodeKeyConfigured vercelKeyConfigured; do
  echo "$H" | grep -q "\"$k\":true" || { echo "FAIL health: $k != true" >&2; exit 3; }
done
echo "OK version=${VER:-?} url=$WORKER_URL"
