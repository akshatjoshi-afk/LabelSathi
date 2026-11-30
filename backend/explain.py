"""Lambda handler for POST /explain and GET /stats.

POST /explain: Uses Amazon Bedrock to reword findings already produced by the
deterministic rules engine. Bedrock NEVER decides a verdict.
Cost guards: max_tokens=300, temperature=0, no retries, cached in DynamoDB.
GET /stats: Reads anonymous scan counters from DynamoDB ScanStats.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from decimal import Decimal
from typing import Any

import boto3
from botocore.config import Config

BEDROCK_REGION = os.environ.get("BEDROCK_REGION", "ap-south-1")
BEDROCK_MODEL_ID = os.environ.get(
    "BEDROCK_MODEL_ID", "anthropic.claude-3-haiku-20240307-v1:0"
)
STATS_TABLE = os.environ.get("STATS_TABLE", "ScanStats")

bedrock_client = boto3.client(
    "bedrock-runtime",
    region_name=BEDROCK_REGION,
    config=Config(retries={"max_attempts": 1, "mode": "standard"}),
)
dynamodb = boto3.resource("dynamodb")


def _cors_headers() -> dict[str, str]:
    return {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*"),
        "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Amz-Date,X-Api-Key",
        "Access-Control-Allow-Methods": "OPTIONS,POST,GET",
    }


def _json_default(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    raise TypeError(f"Object of type {type(obj)} is not JSON serializable")


def _response(status_code: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": _cors_headers(),
        "body": json.dumps(body, default=_json_default),
    }


def _is_options_request(event: dict[str, Any]) -> bool:
    method = event.get("requestContext", {}).get("http", {}).get("method", "")
    if not method:
        method = event.get("httpMethod", "")
    route_key = str(event.get("routeKey", ""))
    return method.upper() == "OPTIONS" or route_key.startswith("OPTIONS")


def _handle_get_stats() -> dict[str, Any]:
    table = dynamodb.Table(STATS_TABLE)
    resp = table.get_item(Key={"pk": "STATS", "sk": "GLOBAL"})
    item = resp.get("Item", {})
    return _response(200, {"total_scans": item.get("total_scans", 0)})


def _handle_post_explain(event: dict[str, Any]) -> dict[str, Any]:
    try:
        payload = json.loads(event.get("body") or "{}")
    except Exception:
        return _response(400, {"error": "Invalid JSON request body."})

    findings = payload.get("findings")
    language = payload.get("language", "hi")

    if not isinstance(findings, list) or not findings:
        return _response(400, {"error": "Missing findings list."})

    cache_key_raw = json.dumps(
        {"findings": findings, "language": language},
        sort_keys=True,
    )
    cache_hash = hashlib.sha256(cache_key_raw.encode("utf-8")).hexdigest()[:24]
    table = dynamodb.Table(STATS_TABLE)

    try:
        cached = table.get_item(Key={"pk": "EXPLAIN_CACHE", "sk": cache_hash})
        if "Item" in cached and "explanation" in cached["Item"]:
            return _response(
                200, {"explanation": cached["Item"]["explanation"], "cached": True}
            )
    except Exception:
        pass

    prompt = (
        "You are a helpful consumer-rights assistant explaining Indian Legal Metrology "
        "(Packaged Commodities) Rules, 2011 findings. "
        "Reword the deterministic findings below clearly and concisely. "
        "STRICT RULES: Never change or decide a verdict. Use phrases like "
        "'possible violation' and 'needs human check'. Never use words like "
        "'illegal', 'fraud', or 'guilty', and never name or accuse any shop or brand. "
        f"Language: {language}.\n\n"
        f"Findings: {json.dumps(findings)}"
    )

    try:
        bedrock_body = json.dumps(
            {
                "anthropic_version": "bedrock-2023-05-31",
                "max_tokens": 300,
                "temperature": 0,
                "messages": [{"role": "user", "content": prompt}],
            }
        )
        resp = bedrock_client.invoke_model(
            modelId=BEDROCK_MODEL_ID,
            body=bedrock_body,
            contentType="application/json",
            accept="application/json",
        )
        resp_json = json.loads(resp["body"].read().decode("utf-8"))
        explanation = resp_json["content"][0]["text"]
    except Exception as exc:
        return _response(502, {"error": f"Explanation generation failed: {exc}"})

    try:
        table.put_item(
            Item={
                "pk": "EXPLAIN_CACHE",
                "sk": cache_hash,
                "explanation": explanation,
                "ttl": int(time.time()) + 7 * 24 * 60 * 60,
            }
        )
    except Exception:
        pass

    return _response(200, {"explanation": explanation, "cached": False})


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entrypoint for POST /explain and GET /stats."""
    try:
        if _is_options_request(event):
            return _response(200, {"ok": True})

        route_key = event.get("routeKey", "")
        http_method = (
            event.get("requestContext", {}).get("http", {}).get("method", "")
        )

        if route_key == "GET /stats" or http_method == "GET":
            return _handle_get_stats()
        return _handle_post_explain(event)
    except Exception as e:
        return _response(
            500, {"error": str(e), "message": "Backend processing failed"}
        )
