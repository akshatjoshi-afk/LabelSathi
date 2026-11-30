"""Evaluate Label Saathi rules engine against hand-labeled ground truth in data/labels.csv.

Never fabricates or hardcodes accuracy figures. Measures real precision, recall,
overall accuracy, NEEDS_HUMAN_CHECK rate, and median latency per scan.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import statistics
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from shared.rules_engine import evaluate, load_rules  # noqa: E402

DECLARATIONS = [
    "MANUFACTURER",
    "COMMON_NAME",
    "NET_QUANTITY",
    "MFG_DATE",
    "MRP",
    "CONSUMER_CARE",
    "COUNTRY_OF_ORIGIN",
]


def _parse_bool(val: str) -> bool:
    return val.strip().lower() in {"true", "1", "yes"}


def _load_ocr_lines(photo_path: Path, use_textract: bool, textract_client: Any) -> list[dict[str, Any]]:
    fixture_path = photo_path.with_suffix(".json")
    if fixture_path.exists() and not use_textract:
        with open(fixture_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else data.get("ocr_lines", [])

    if use_textract and photo_path.exists():
        with open(photo_path, "rb") as f:
            image_bytes = f.read()
        resp = textract_client.detect_document_text(Document={"Bytes": image_bytes})
        ocr_lines: list[dict[str, Any]] = []
        for block in resp.get("Blocks", []):
            if block.get("BlockType") != "LINE" or not block.get("Text"):
                continue
            bbox = block.get("Geometry", {}).get("BoundingBox", {})
            ocr_lines.append(
                {
                    "text": block["Text"],
                    "confidence": float(block.get("Confidence", 0.0)) / 100.0,
                    "bounding_box": {
                        "left": float(bbox.get("Left", 0.0)),
                        "top": float(bbox.get("Top", 0.0)),
                        "width": float(bbox.get("Width", 0.0)),
                        "height": float(bbox.get("Height", 0.0)),
                    },
                }
            )
        return ocr_lines

    raise FileNotFoundError(f"No photo or offline OCR fixture found for {photo_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate Label Saathi against data/labels.csv")
    parser.add_argument("--csv", default=str(ROOT / "data" / "labels.csv"))
    parser.add_argument("--photos-dir", default=str(ROOT / "data" / "photos"))
    parser.add_argument("--out", default=str(ROOT / "docs" / "evaluation_results.md"))
    parser.add_argument("--use-textract", action="store_true")
    args = parser.parse_args()

    textract_client = None
    if args.use_textract:
        import boto3

        textract_client = boto3.client(
            "textract", region_name=os.environ.get("TEXTRACT_REGION", "ap-south-1")
        )

    ruleset = load_rules()
    photos_dir = Path(args.photos_dir)

    latencies: list[float] = []
    total_compared = 0
    total_correct = 0
    total_needs_human_check = 0
    evaluated_scans = 0
    skipped: list[str] = []

    stats: dict[str, dict[str, int]] = {
        d: {"tp": 0, "fp": 0, "fn": 0, "correct": 0, "total": 0} for d in DECLARATIONS
    }

    with open(args.csv, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            photo_path = photos_dir / row["filename"].strip()
            try:
                t0 = time.perf_counter()
                ocr_lines = _load_ocr_lines(photo_path, args.use_textract, textract_client)
                metadata = {
                    "product_type": row["product_type"].strip(),
                    "is_imported": _parse_bool(row["is_imported"]),
                    "large_or_industrial": _parse_bool(row["large_or_industrial"]),
                }
                findings = evaluate(ocr_lines, metadata, ruleset)
                latencies.append(time.perf_counter() - t0)
                evaluated_scans += 1
            except FileNotFoundError:
                skipped.append(row["filename"].strip())
                continue

            by_decl = {item["declaration"]: item["verdict"] for item in findings}
            for decl in DECLARATIONS:
                expected = row[f"expected_{decl.lower()}"].strip()
                predicted = by_decl.get(decl, "NEEDS_HUMAN_CHECK")

                stats[decl]["total"] += 1
                total_compared += 1
                if predicted == "NEEDS_HUMAN_CHECK":
                    total_needs_human_check += 1

                if predicted == expected:
                    stats[decl]["correct"] += 1
                    total_correct += 1

                # Positive class: PASS
                if predicted == "PASS" and expected == "PASS":
                    stats[decl]["tp"] += 1
                elif predicted == "PASS" and expected != "PASS":
                    stats[decl]["fp"] += 1
                elif predicted != "PASS" and expected == "PASS":
                    stats[decl]["fn"] += 1

    overall_acc = (total_correct / total_compared * 100.0) if total_compared else 0.0
    nhc_pct = (total_needs_human_check / total_compared * 100.0) if total_compared else 0.0
    median_latency = statistics.median(latencies) if latencies else 0.0

    lines_md = [
        "# Label Saathi — Evaluation Results",
        "",
        f"- **Scans Evaluated:** {evaluated_scans}",
        f"- **Scans Skipped (missing photo/fixture):** {len(skipped)}",
        f"- **Overall Detection Accuracy:** {overall_acc:.2f}% ({total_correct}/{total_compared})",
        f"- **NEEDS_HUMAN_CHECK Rate:** {nhc_pct:.2f}% ({total_needs_human_check}/{total_compared})",
        f"- **Median Latency per Scan:** {median_latency:.4f}s",
        "",
        "## Per-Declaration Precision & Recall (PASS class)",
        "",
        "| Declaration | Evaluated | Precision | Recall |",
        "| --- | ---: | ---: | ---: |",
    ]

    for decl in DECLARATIONS:
        s = stats[decl]
        prec = (s["tp"] / (s["tp"] + s["fp"])) if (s["tp"] + s["fp"]) > 0 else 0.0
        rec = (s["tp"] / (s["tp"] + s["fn"])) if (s["tp"] + s["fn"]) > 0 else 0.0
        lines_md.append(f"| {decl} | {s['total']} | {prec:.2f} | {rec:.2f} |")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines_md) + "\n", encoding="utf-8")
    print(f"Wrote evaluation report to {out_path}")


if __name__ == "__main__":
    main()
