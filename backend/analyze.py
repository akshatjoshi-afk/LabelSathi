"""Lambda handler for POST /analyze.

Validates JPEG/PNG image strips (<= 3 strips, <= 2 MB each, <= 5 MB total, magic bytes),
calls Amazon Rekognition DetectText in-memory for each strip, maps coordinates from
strip to full-photo, de-duplicates overlapping lines, evaluates deterministic rules via
shared.rules_engine.evaluate(), and increments anonymous counters in ScanStats.
Never stores photos or OCR text.
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
from typing import Any

import boto3

from shared.rules_engine import evaluate, load_rules

MAX_STRIP_BYTES = 2 * 1024 * 1024  # 2 MB per strip
MAX_TOTAL_BYTES = 5 * 1024 * 1024  # 5 MB total across all strips
MAX_STRIPS = 3
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png"}
JPEG_MAGIC = b"\xff\xd8\xff"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

REKOGNITION_REGION = os.environ.get("REKOGNITION_REGION")
STATS_TABLE = os.environ.get("STATS_TABLE", "ScanStats")

if REKOGNITION_REGION:
    rekognition_client = boto3.client("rekognition", region_name=REKOGNITION_REGION)
else:
    rekognition_client = boto3.client("rekognition")

dynamodb = boto3.resource("dynamodb")


def _cors_headers() -> dict[str, str]:
    return {
        "Content-Type": "application/json",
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


def _validate_image_bytes(image_b64: Any, content_type: Any) -> tuple[bytes | None, str | None]:
    if content_type not in ALLOWED_CONTENT_TYPES:
        return None, "Unsupported content_type. Only image/jpeg and image/png are allowed."

    if not image_b64 or not isinstance(image_b64, str):
        return None, "Missing image_base64 field."

    if "," in image_b64:
        image_b64 = image_b64.split(",", 1)[1]

    try:
        image_bytes = base64.b64decode(image_b64, validate=True)
    except Exception:
        return None, "Invalid base64 image payload."

    if len(image_bytes) > MAX_STRIP_BYTES:
        return None, "Image exceeds maximum allowed size of 2 MB."

    if content_type == "image/jpeg" and not image_bytes.startswith(JPEG_MAGIC):
        return None, "Image magic bytes do not match image/jpeg."
    if content_type == "image/png" and not image_bytes.startswith(PNG_MAGIC):
        return None, "Image magic bytes do not match image/png."

    return image_bytes, None


def _normalize_text(text: str) -> str:
    """Normalize text for overlap comparison."""
    return re.sub(r"\s+", " ", text).strip().lower()


def _rekognition_detections_to_ocr_lines(
    text_detections: list[dict[str, Any]], y0: float, y1: float
) -> list[dict[str, Any]]:
    """Convert Rekognition Type=='LINE' detections to full-photo coordinate OCR lines.

    top_full = y0 + top * (y1 - y0)
    height_full = height * (y1 - y0)
    left and width unchanged.
    Confidence converted from 0-100 to 0-1.
    """
    ocr_lines: list[dict[str, Any]] = []
    y_range = y1 - y0

    for det in text_detections:
        if det.get("Type") != "LINE" or not det.get("DetectedText"):
            continue

        bbox = det.get("Geometry", {}).get("BoundingBox", {})
        top_local = float(bbox.get("Top", 0.0))
        height_local = float(bbox.get("Height", 0.0))
        left = float(bbox.get("Left", 0.0))
        width = float(bbox.get("Width", 0.0))

        top_full = y0 + top_local * y_range
        height_full = height_local * y_range

        ocr_lines.append(
            {
                "text": det["DetectedText"],
                "confidence": float(det.get("Confidence", 0.0)) / 100.0,
                "bounding_box": {
                    "left": left,
                    "top": top_full,
                    "width": width,
                    "height": height_full,
                },
            }
        )
    return ocr_lines


def merge_and_deduplicate_strips(all_lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge lines from all strips, dropping duplicates from overlap zones.

    Duplicate condition: same normalised text and top positions within 0.02.
    Sort by top, then left.
    """
    unique_lines: list[dict[str, Any]] = []

    for line in all_lines:
        norm = _normalize_text(line["text"])
        top = line["bounding_box"]["top"]

        is_dup = False
        for existing in unique_lines:
            if _normalize_text(existing["text"]) == norm and abs(existing["bounding_box"]["top"] - top) <= 0.02:
                is_dup = True
                # Keep the one with higher confidence
                if line["confidence"] > existing["confidence"]:
                    existing["confidence"] = line["confidence"]
                    existing["bounding_box"] = line["bounding_box"]
                break

        if not is_dup:
            unique_lines.append(line)

    unique_lines.sort(
        key=lambda item: (item["bounding_box"]["top"], item["bounding_box"]["left"])
    )
    return unique_lines


def _record_anonymous_stats(findings: list[dict[str, Any]]) -> None:
    """Increment anonymous counters in DynamoDB without storing photos or OCR text."""
    table = dynamodb.Table(STATS_TABLE)
    ttl_epoch = int(time.time()) + 90 * 24 * 60 * 60

    table.update_item(
        Key={"pk": "STATS", "sk": "GLOBAL"},
        UpdateExpression="ADD total_scans :one SET #ttl = :ttl",
        ExpressionAttributeNames={"#ttl": "ttl"},
        ExpressionAttributeValues={":one": 1, ":ttl": ttl_epoch},
    )

    for finding in findings:
        decl = finding["declaration"]
        verdict = finding["verdict"]
        table.update_item(
            Key={"pk": f"DECL#{decl}", "sk": "GLOBAL"},
            UpdateExpression="ADD #v :one SET #ttl = :ttl",
            ExpressionAttributeNames={"#v": f"verdict_{verdict}", "#ttl": "ttl"},
            ExpressionAttributeValues={":one": 1, ":ttl": ttl_epoch},
        )


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entrypoint for POST /analyze."""
    try:
        if _is_options_request(event):
            return _response(200, {"ok": True})

        try:
            raw_body = event.get("body") or "{}"
            if event.get("isBase64Encoded"):
                raw_body = base64.b64decode(raw_body).decode("utf-8")
            payload = json.loads(raw_body)
        except Exception:
            return _response(400, {"error": "Invalid JSON request body."})

        # Normalize images input: support both {images: [{image_base64, content_type, y0, y1}]}
        # and old single-image format {image_base64, content_type, metadata}
        strip_inputs: list[dict[str, Any]] = []
        if "images" in payload and isinstance(payload["images"], list):
            strip_inputs = payload["images"]
        elif "image_base64" in payload:
            strip_inputs = [
                {
                    "image_base64": payload.get("image_base64"),
                    "content_type": payload.get("content_type"),
                    "y0": 0.0,
                    "y1": 1.0,
                }
            ]
        else:
            return _response(400, {"error": "Missing image or images in payload."})

        if not strip_inputs:
            return _response(400, {"error": "Empty images list."})

        if len(strip_inputs) > MAX_STRIPS:
            return _response(
                400,
                {"error": f"Too many strips. Maximum allowed is {MAX_STRIPS} strips."},
            )

        validated_strips: list[tuple[bytes, float, float]] = []
        total_bytes = 0

        for idx, strip in enumerate(strip_inputs):
            if not isinstance(strip, dict):
                return _response(400, {"error": f"Strip at index {idx} must be an object."})

            y0 = float(strip.get("y0", 0.0))
            y1 = float(strip.get("y1", 1.0))
            if y0 < 0.0 or y1 > 1.0 or y0 >= y1:
                return _response(
                    400,
                    {"error": f"Invalid strip vertical coordinates: y0={y0}, y1={y1}."},
                )

            image_bytes, err = _validate_image_bytes(
                strip.get("image_base64"), strip.get("content_type")
            )
            if err or image_bytes is None:
                return _response(400, {"error": f"Strip {idx}: {err or 'Invalid image'}"})

            total_bytes += len(image_bytes)
            if total_bytes > MAX_TOTAL_BYTES:
                return _response(
                    400,
                    {"error": f"Total images size exceeds {MAX_TOTAL_BYTES // (1024 * 1024)} MB."},
                )

            validated_strips.append((image_bytes, y0, y1))

        metadata = payload.get("metadata") or {}
        if not isinstance(metadata, dict):
            metadata = {}

        # Check for optional fixture OCR mode via environment variable
        use_fixture = os.environ.get("USE_FIXTURE_OCR") == "1"
        ocr_source = "fixture" if use_fixture else "rekognition"

        raw_ocr_lines: list[dict[str, Any]] = []

        if not use_fixture:
            for image_bytes, y0, y1 in validated_strips:
                try:
                    rekog_resp = rekognition_client.detect_text(
                        Image={"Bytes": image_bytes}
                    )
                    lines = _rekognition_detections_to_ocr_lines(
                        rekog_resp.get("TextDetections", []), y0, y1
                    )
                    raw_ocr_lines.extend(lines)
                except Exception as exc:
                    return _response(502, {"error": f"OCR processing failed: {exc}"})
        else:
            # Simple fallback fixture for testing/mocking
            raw_ocr_lines = [
                {
                    "text": "MRP Rs. 120.00 (Incl. of all taxes)",
                    "confidence": 0.96,
                    "bounding_box": {"left": 0.1, "top": 0.2, "width": 0.6, "height": 0.08},
                },
                {
                    "text": "Net Qty: 500 g",
                    "confidence": 0.95,
                    "bounding_box": {"left": 0.1, "top": 0.35, "width": 0.4, "height": 0.07},
                },
            ]

        ocr_lines = merge_and_deduplicate_strips(raw_ocr_lines)

        ruleset = load_rules()
        findings = evaluate(ocr_lines=ocr_lines, metadata=metadata, ruleset=ruleset)

        passed = sum(1 for f in findings if f["verdict"] == "PASS")
        possible_violations = sum(
            1 for f in findings if f["verdict"] == "POSSIBLE_VIOLATION"
        )
        needs_human_check = sum(
            1 for f in findings if f["verdict"] == "NEEDS_HUMAN_CHECK"
        )
        not_applicable = sum(1 for f in findings if f["verdict"] == "NOT_APPLICABLE")

        mean_conf = (
            sum(line["confidence"] for line in ocr_lines) / len(ocr_lines)
            if ocr_lines
            else 0.0
        )
        image_quality = "ok" if mean_conf >= 0.70 else "low"

        text_pack = ruleset.get("text_pack", {})
        summary_text_en = text_pack.get("summary_en", "").format(
            p=passed, v=possible_violations, h=needs_human_check
        )
        summary_text_hi = text_pack.get("summary_hi", "").format(
            p=passed, v=possible_violations, h=needs_human_check
        )

        try:
            _record_anonymous_stats(findings)
        except Exception:
            pass

        return _response(
            200,
            {
                "findings": findings,
                "summary": {
                    "passed": passed,
                    "possible_violations": possible_violations,
                    "needs_human_check": needs_human_check,
                    "not_applicable": not_applicable,
                },
                "ruleset_version": ruleset.get("ruleset_version", ""),
                "as_amended_to": ruleset.get("as_amended_to", ""),
                "last_verified": ruleset.get("last_verified", ""),
                "image_quality": image_quality,
                "ocr_lines_count": len(ocr_lines),
                "ocr_source": ocr_source,
                "summary_text_en": summary_text_en,
                "summary_text_hi": summary_text_hi,
            },
        )
    except Exception as e:
        return _response(
            500, {"error": str(e), "message": "Backend processing failed"}
        )
