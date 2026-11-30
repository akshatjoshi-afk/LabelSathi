"""Unit tests for backend Lambda handlers (analyze, explain, speak)."""

from __future__ import annotations

import base64
import io
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import analyze  # noqa: E402
import explain  # noqa: E402
import speak  # noqa: E402


def _jpeg_b64(size_bytes: int = 32) -> str:
    data = b"\xff\xd8\xff\xe0" + b"0" * max(0, size_bytes - 4)
    return base64.b64encode(data).decode("utf-8")


def test_analyze_rejects_invalid_content_type():
    event = {
        "body": json.dumps(
            {"image_base64": _jpeg_b64(), "content_type": "image/gif", "metadata": {}}
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 400
    assert "content_type" in json.loads(resp["body"])["error"]


def test_analyze_rejects_oversized_image():
    oversized = b"\xff\xd8\xff" + b"a" * (2 * 1024 * 1024 + 10)
    event = {
        "body": json.dumps(
            {
                "image_base64": base64.b64encode(oversized).decode("utf-8"),
                "content_type": "image/jpeg",
                "metadata": {},
            }
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 400
    assert "2 MB" in json.loads(resp["body"])["error"]


def test_analyze_rejects_too_many_strips():
    event = {
        "body": json.dumps(
            {
                "images": [
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.0, "y1": 0.3},
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.25, "y1": 0.6},
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.55, "y1": 0.8},
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.75, "y1": 1.0},
                ],
                "metadata": {},
            }
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 400
    assert "Too many strips" in json.loads(resp["body"])["error"]


def test_analyze_rejects_magic_bytes_mismatch():
    event = {
        "body": json.dumps(
            {"image_base64": _jpeg_b64(), "content_type": "image/png", "metadata": {}}
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 400
    assert "magic bytes" in json.loads(resp["body"])["error"]


def test_analyze_happy_path_with_rekognition(monkeypatch):
    mock_rekognition = MagicMock()
    mock_rekognition.detect_text.return_value = {
        "TextDetections": [
            {
                "Type": "LINE",
                "DetectedText": "MRP Rs. 120.00 (Incl. of all taxes)",
                "Confidence": 96.0,
                "Geometry": {
                    "BoundingBox": {"Left": 0.1, "Top": 0.2, "Width": 0.5, "Height": 0.05}
                },
            },
            {
                # LINE vs WORD filtering test: words should be ignored
                "Type": "WORD",
                "DetectedText": "MRP",
                "Confidence": 99.0,
                "Geometry": {
                    "BoundingBox": {"Left": 0.1, "Top": 0.2, "Width": 0.1, "Height": 0.05}
                },
            },
        ]
    }
    mock_table = MagicMock()
    mock_ddb = MagicMock()
    mock_ddb.Table.return_value = mock_table

    monkeypatch.setattr(analyze, "rekognition_client", mock_rekognition)
    monkeypatch.setattr(analyze, "dynamodb", mock_ddb)

    event = {
        "body": json.dumps(
            {
                "image_base64": _jpeg_b64(),
                "content_type": "image/jpeg",
                "metadata": {"product_type": "Food", "is_imported": False},
            }
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["ocr_lines_count"] == 1
    assert body["ocr_source"] == "rekognition"
    assert body["image_quality"] == "ok"
    assert "summary" in body
    assert "summary_text_en" in body
    assert "summary_text_hi" in body


def test_coordinate_mapping():
    """Verify conversion of strip coordinates (top, height) to full photo coordinates."""
    detections = [
        {
            "Type": "LINE",
            "DetectedText": "Middle Strip Text",
            "Confidence": 95.0,
            "Geometry": {
                "BoundingBox": {"Left": 0.15, "Top": 0.5, "Width": 0.6, "Height": 0.2}
            },
        }
    ]
    # Strip spans y0=0.3 to y1=0.7 (y_range = 0.4)
    lines = analyze._rekognition_detections_to_ocr_lines(detections, y0=0.3, y1=0.7)
    assert len(lines) == 1
    line = lines[0]
    assert line["text"] == "Middle Strip Text"
    assert line["confidence"] == 0.95
    # top_full = 0.3 + 0.5 * 0.4 = 0.5
    # height_full = 0.2 * 0.4 = 0.08
    # left and width unchanged (0.15, 0.6)
    assert abs(line["bounding_box"]["top"] - 0.5) < 1e-6
    assert abs(line["bounding_box"]["height"] - 0.08) < 1e-6
    assert abs(line["bounding_box"]["left"] - 0.15) < 1e-6
    assert abs(line["bounding_box"]["width"] - 0.6) < 1e-6


def test_strip_deduplication():
    """Verify deduplication of lines within overlap zones with normalised text and top delta <= 0.02."""
    lines = [
        {
            "text": "Manufactured By: Sample Foods Ltd",
            "confidence": 0.88,
            "bounding_box": {"left": 0.1, "top": 0.355, "width": 0.5, "height": 0.04},
        },
        {
            "text": "manufactured by:  sample foods ltd",  # duplicate in overlap with different casing/whitespace
            "confidence": 0.96,
            "bounding_box": {"left": 0.1, "top": 0.360, "width": 0.5, "height": 0.04},  # delta = 0.005 <= 0.02
        },
        {
            "text": "Net Qty: 200 g",
            "confidence": 0.92,
            "bounding_box": {"left": 0.1, "top": 0.70, "width": 0.3, "height": 0.04},
        },
    ]
    merged = analyze.merge_and_deduplicate_strips(lines)
    assert len(merged) == 2
    # Should keep higher confidence (0.96)
    assert merged[0]["confidence"] == 0.96
    assert merged[0]["bounding_box"]["top"] == 0.360
    assert merged[1]["text"] == "Net Qty: 200 g"


def test_analyze_multi_strip_end_to_end(monkeypatch):
    mock_rekognition = MagicMock()
    # Strip 0: top half
    # Strip 1: bottom half with overlapping line
    mock_rekognition.detect_text.side_effect = [
        {
            "TextDetections": [
                {
                    "Type": "LINE",
                    "DetectedText": "MRP Rs. 150.00 (Incl. of all taxes)",
                    "Confidence": 95.0,
                    "Geometry": {"BoundingBox": {"Left": 0.1, "Top": 0.2, "Width": 0.5, "Height": 0.1}},
                },
                {
                    "Type": "LINE",
                    "DetectedText": "Net Qty: 500 g",
                    "Confidence": 85.0,
                    # top_full in strip 0: 0.0 + 0.9 * 0.55 = 0.495
                    "Geometry": {"BoundingBox": {"Left": 0.1, "Top": 0.9, "Width": 0.3, "Height": 0.1}},
                },
            ]
        },
        {
            "TextDetections": [
                {
                    "Type": "LINE",
                    "DetectedText": "Net Qty: 500 g",  # overlap detected in strip 1
                    "Confidence": 94.0,
                    # top_full in strip 1: 0.45 + 0.09 * 0.55 = 0.4995 (delta = 0.0045 <= 0.02)
                    "Geometry": {"BoundingBox": {"Left": 0.1, "Top": 0.09, "Width": 0.3, "Height": 0.1}},
                },
                {
                    "Type": "LINE",
                    "DetectedText": "PKD: 10/2026",
                    "Confidence": 92.0,
                    "Geometry": {"BoundingBox": {"Left": 0.1, "Top": 0.4, "Width": 0.3, "Height": 0.1}},
                },
            ]
        },
    ]
    mock_table = MagicMock()
    mock_ddb = MagicMock()
    mock_ddb.Table.return_value = mock_table

    monkeypatch.setattr(analyze, "rekognition_client", mock_rekognition)
    monkeypatch.setattr(analyze, "dynamodb", mock_ddb)

    event = {
        "body": json.dumps(
            {
                "images": [
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.0, "y1": 0.55},
                    {"image_base64": _jpeg_b64(), "content_type": "image/jpeg", "y0": 0.45, "y1": 1.0},
                ],
                "metadata": {"product_type": "General"},
            }
        )
    }
    resp = analyze.lambda_handler(event, None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["ocr_source"] == "rekognition"
    # Overlapping "Net Qty: 500 g" was deduplicated, leaving 3 lines total
    assert body["ocr_lines_count"] == 3


def test_explain_uses_bedrock_cost_guards_and_cache(monkeypatch):
    mock_table = MagicMock()
    mock_table.get_item.return_value = {}
    mock_ddb = MagicMock()
    mock_ddb.Table.return_value = mock_table

    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = {
        "body": io.BytesIO(
            json.dumps({"content": [{"text": "सरल व्याख्या"}]}).encode("utf-8")
        )
    }

    monkeypatch.setattr(explain, "dynamodb", mock_ddb)
    monkeypatch.setattr(explain, "bedrock_client", mock_bedrock)

    event = {
        "routeKey": "POST /explain",
        "body": json.dumps(
            {
                "findings": [{"declaration": "MRP", "verdict": "PASS"}],
                "language": "hi",
            }
        ),
    }
    resp = explain.lambda_handler(event, None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["explanation"] == "सरल व्याख्या"
    assert body["cached"] is False

    call_kwargs = mock_bedrock.invoke_model.call_args.kwargs
    sent_payload = json.loads(call_kwargs["body"])
    assert sent_payload["max_tokens"] == 300
    assert sent_payload["temperature"] == 0


def test_speak_returns_mp3_base64(monkeypatch):
    mock_polly = MagicMock()
    mock_polly.synthesize_speech.return_value = {
        "AudioStream": io.BytesIO(b"ID3_FAKE_MP3")
    }
    monkeypatch.setattr(speak, "polly_client", mock_polly)

    event = {"body": json.dumps({"text": "नमस्ते", "language": "hi"})}
    resp = speak.lambda_handler(event, None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["content_type"] == "audio/mpeg"
    assert base64.b64decode(body["audio_base64"]) == b"ID3_FAKE_MP3"
