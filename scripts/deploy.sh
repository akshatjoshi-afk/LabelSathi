#!/usr/bin/env bash
set -euo pipefail

# Label Saathi — Full-stack deployment script
#
# SAM Parameters (configured during `sam deploy --guided`):
#   - AllowedOrigin:       CORS allowed origin for API Gateway (default: "*")
#   - RekognitionRegion:   AWS region for Amazon Rekognition (default: "ap-south-1")
#   - BedrockRegion:       AWS region for Amazon Bedrock (default: "ap-south-1")
#   - BedrockModelId:      Bedrock model ID (default: "anthropic.claude-3-haiku-20240307-v1:0")

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK_NAME="${STACK_NAME:-label-saathi}"

echo "==> 1. Running backend unit tests..."
pytest "${ROOT_DIR}/tests" -v

echo "==> 2. Building & deploying SAM stack..."
pushd "${ROOT_DIR}/infra" >/dev/null
sam build
sam deploy --guided --stack-name "${STACK_NAME}"
popd >/dev/null

echo "==> 3. Fetching stack outputs..."
API_URL="$(aws cloudformation describe-stacks \
  --stack-name "${STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
  --output text)"

CLOUDFRONT_URL="$(aws cloudformation describe-stacks \
  --stack-name "${STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontUrl'].OutputValue" \
  --output text)"

FRONTEND_BUCKET="$(aws cloudformation describe-stack-resources \
  --stack-name "${STACK_NAME}" \
  --logical-resource-id FrontendBucket \
  --query "StackResources[0].PhysicalResourceId" \
  --output text)"

DISTRIBUTION_ID="$(aws cloudformation describe-stack-resources \
  --stack-name "${STACK_NAME}" \
  --logical-resource-id FrontendDistribution \
  --query "StackResources[0].PhysicalResourceId" \
  --output text)"

echo "==> 4. Building frontend with VITE_API_URL=${API_URL}..."
pushd "${ROOT_DIR}/frontend" >/dev/null
npm ci
VITE_API_URL="${API_URL}" npm run build
popd >/dev/null

echo "==> 5. Syncing frontend/dist to private S3 bucket (${FRONTEND_BUCKET})..."
aws s3 sync "${ROOT_DIR}/frontend/dist" "s3://${FRONTEND_BUCKET}" --delete

echo "==> 6. Invalidating CloudFront cache (${DISTRIBUTION_ID})..."
aws cloudfront create-invalidation \
  --distribution-id "${DISTRIBUTION_ID}" \
  --paths "/*" >/dev/null

echo ""
echo "Deployment complete!"
echo "Public CloudFront URL: ${CLOUDFRONT_URL}"
