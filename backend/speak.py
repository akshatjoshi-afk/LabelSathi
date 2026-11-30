"""Lambda handler for POST /speak.

Synthesizes explanation text into MP3 audio using Amazon Polly.
"""

from __future__ import annotations

import base64
import json
import os
from typing import Any

import boto3

HINDI_VOICE_ID = os.environ.get("HINDI_VOICE_ID", "Aditi")
POLLY_ENGINE = os.environ.get("POLLY_ENGINE", "standard")

polly_client = boto3.client("polly")


def _cors_headers() -> dict[str, str]:
    return {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*"),
        "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Amz-Date,X-Api-Key",
        "Access-Control-Allow-Methods": "OPTIONS,POST,GET",
    }


def _response(status_code: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": _cors_headers(),
        "body": json.dumps(body),
    }


def _is_options_request(event: dict[str, Any]) -> bool:
    method = event.get("requestContext", {}).get("http", {}).get("method", "")
    if not method:
        method = event.get("httpMethod", "")
    route_key = str(event.get("routeKey", ""))
    return method.upper() == "OPTIONS" or route_key.startswith("OPTIONS")


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entrypoint for POST /speak."""
    try:
        if _is_options_request(event):
            return _response(200, {"ok": True})

        try:
            payload = json.loads(event.get("body") or "{}")
        except Exception:
            return _response(400, {"error": "Invalid JSON request body."})

        text = (payload.get("text") or "").strip()
        if not text:
            return _response(400, {"error": "Missing text field."})

        language = payload.get("language", "hi")
        voice_id = HINDI_VOICE_ID if language == "hi" else "Kajal"

        try:
            polly_resp = polly_client.synthesize_speech(
                Text=text[:2500],
                OutputFormat="mp3",
                VoiceId=voice_id,
                Engine=POLLY_ENGINE,
            )
            audio_bytes = polly_resp["AudioStream"].read()
            audio_b64 = base64.b64encode(audio_bytes).decode("utf-8")
        except Exception as exc:
            return _response(502, {"error": f"Speech synthesis failed: {exc}"})

        return _response(
            200,
            {
                "audio_base64": audio_b64,
                "content_type": "audio/mpeg",
            },
        )
    except Exception as e:
        return _response(
            500, {"error": str(e), "message": "Backend processing failed"}
        )
