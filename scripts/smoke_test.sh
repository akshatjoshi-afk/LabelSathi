#!/usr/bin/env bash
set -euo pipefail

# Label Saathi — Live API Gateway smoke test
# Usage: API_URL=https://<id>.execute-api.<region>.amazonaws.com ./scripts/smoke_test.sh

API_URL="${API_URL:-${1:-}}"
if [[ -z "${API_URL}" ]]; then
  echo "Usage: API_URL=https://... $0"
  exit 1
fi
API_URL="${API_URL%/}"

PASS_COUNT=0
FAIL_COUNT=0

check_status() {
  local name="$1"
  local expected="$2"
  local actual="$3"
  if [[ "${actual}" == "${expected}" ]]; then
    echo "[PASS] ${name} (HTTP ${actual})"
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "[FAIL] ${name} (expected HTTP ${expected}, got HTTP ${actual})"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

# Minimal 1x1 valid JPEG base64
SAMPLE_JPEG_B64="/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="

echo "Running smoke tests against ${API_URL}..."

STATUS_ANALYZE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/analyze" \
  -H "Content-Type: application/json" \
  -d "{\"image_base64\":\"${SAMPLE_JPEG_B64}\",\"content_type\":\"image/jpeg\",\"metadata\":{\"product_type\":\"General\",\"is_imported\":false,\"large_or_industrial\":false}}")
check_status "POST /analyze" "200" "${STATUS_ANALYZE}"

STATUS_EXPLAIN=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/explain" \
  -H "Content-Type: application/json" \
  -d '{"findings":[{"declaration":"MRP","verdict":"PASS"}],"language":"hi"}')
check_status "POST /explain" "200" "${STATUS_EXPLAIN}"

STATUS_SPEAK=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/speak" \
  -H "Content-Type: application/json" \
  -d '{"text":"पैक पर मुख्य घोषणाएँ सही पाई गई हैं।","language":"hi"}')
check_status "POST /speak" "200" "${STATUS_SPEAK}"

STATUS_STATS=$(curl -s -o /dev/null -w "%{http_code}" -X GET "${API_URL}/stats")
check_status "GET /stats" "200" "${STATUS_STATS}"

echo ""
echo "Summary: ${PASS_COUNT} passed, ${FAIL_COUNT} failed."
[[ "${FAIL_COUNT}" -eq 0 ]]
