"""Deterministic Legal Metrology (Packaged Commodities) Rules, 2011 engine."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

VALID_VERDICTS = frozenset(
    {"PASS", "POSSIBLE_VIOLATION", "NEEDS_HUMAN_CHECK", "NOT_APPLICABLE"}
)


def load_rules(rules_path: str | Path | None = None) -> dict[str, Any]:
    """Load ruleset from rules/rules.json."""
    if rules_path is None:
        rules_path = Path(__file__).resolve().parents[1] / "rules" / "rules.json"
    with open(rules_path, "r", encoding="utf-8") as f:
        return json.load(f)


def _check_exemption(rule: dict[str, Any], metadata: dict[str, Any]) -> str | None:
    """Return exemption reason if the rule is not applicable, else None."""
    product_type = metadata.get("product_type", "")
    large_or_industrial = bool(metadata.get("large_or_industrial", False))
    is_imported = bool(metadata.get("is_imported", False))

    if product_type == "Medical device":
        return "Governed by the Medical Devices Rules, 2017"
    if large_or_industrial:
        return "Pack above 25 kg/litres or industrial/institutional"

    applies_when = rule.get("applies_when", {})
    if not applies_when.get("always", True):
        if applies_when.get("is_imported") and not is_imported:
            return "Applies only to imported packages"

    return None


def _make_finding(
    rule: dict[str, Any],
    ruleset: dict[str, Any],
    verdict: str,
    matched_text: str | None,
    bounding_box: dict[str, Any] | None,
    confidence: float,
    reason_en: str,
    reason_hi: str,
) -> dict[str, Any]:
    return {
        "declaration": rule["declaration"],
        "verdict": verdict,
        "matched_text": matched_text,
        "bounding_box": bounding_box,
        "confidence": round(confidence, 4),
        "rule_id": rule["rule_id"],
        "reason_en": reason_en,
        "reason_hi": reason_hi,
        "ruleset_version": ruleset.get("ruleset_version", ""),
        "as_amended_to": ruleset.get("as_amended_to", ""),
        "last_verified": ruleset.get("last_verified", ""),
        "rule_verified": bool(rule.get("verified", False)),
    }


def evaluate(
    ocr_lines: list[dict[str, Any]],
    metadata: dict[str, Any] | None = None,
    ruleset: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Evaluate OCR lines deterministically against the ruleset."""
    metadata = metadata or {}
    if ruleset is None:
        ruleset = load_rules()

    text_pack = ruleset.get("text_pack", {})
    names_en = text_pack.get("names_en", {})
    names_hi = text_pack.get("names_hi", {})
    verdict_en = text_pack.get("verdict_en", {})
    verdict_hi = text_pack.get("verdict_hi", {})

    confidences = [float(line.get("confidence", 0.0)) for line in ocr_lines]
    mean_confidence = sum(confidences) / len(confidences) if confidences else 0.0

    findings: list[dict[str, Any]] = []

    for rule in ruleset.get("rules", []):
        decl = rule["declaration"]
        name_en = names_en.get(decl, decl)
        name_hi = names_hi.get(decl, decl)
        rule_verified = bool(rule.get("verified", False))

        # 1. Check exemptions first
        exemption_reason = _check_exemption(rule, metadata)
        if exemption_reason is not None:
            findings.append(
                _make_finding(
                    rule=rule,
                    ruleset=ruleset,
                    verdict="NOT_APPLICABLE",
                    matched_text=None,
                    bounding_box=None,
                    confidence=mean_confidence,
                    reason_en=f"{verdict_en.get('NOT_APPLICABLE', '').format(name=name_en)} ({exemption_reason})",
                    reason_hi=verdict_hi.get("NOT_APPLICABLE", "").format(name=name_hi),
                )
            )
            continue

        # 2. Low Quality Safeguard: mean OCR confidence < 0.70
        if not ocr_lines or mean_confidence < 0.70:
            findings.append(
                _make_finding(
                    rule=rule,
                    ruleset=ruleset,
                    verdict="NEEDS_HUMAN_CHECK",
                    matched_text=None,
                    bounding_box=None,
                    confidence=mean_confidence,
                    reason_en=f"photo unreadable: {verdict_en.get('NEEDS_HUMAN_CHECK', '').format(name=name_en)}",
                    reason_hi=verdict_hi.get("NEEDS_HUMAN_CHECK", "").format(name=name_hi),
                )
            )
            continue

        # 3. Search OCR lines for regex/keyword matches
        how_detected = rule.get("how_detected", {})
        regexes = how_detected.get("regex", [])
        format_reqs = rule.get("format_requirements", {})
        invalid_tax_patterns = format_reqs.get("invalid_tax_patterns", [])

        best_line: dict[str, Any] | None = None
        invalid_format_line: dict[str, Any] | None = None

        for line in ocr_lines:
            text = str(line.get("text", ""))
            for pat in invalid_tax_patterns:
                if re.search(pat, text, re.IGNORECASE):
                    invalid_format_line = line
                    break
            if invalid_format_line is not None:
                break

            for pat in regexes:
                if re.search(pat, text, re.IGNORECASE):
                    if best_line is None or float(line.get("confidence", 0.0)) > float(
                        best_line.get("confidence", 0.0)
                    ):
                        best_line = line
                    break

        # Invalid format detected (e.g. MRP excluding taxes)
        if invalid_format_line is not None:
            conf = float(invalid_format_line.get("confidence", 0.0))
            if not rule_verified:
                findings.append(
                    _make_finding(
                        rule=rule,
                        ruleset=ruleset,
                        verdict="NEEDS_HUMAN_CHECK",
                        matched_text=invalid_format_line.get("text"),
                        bounding_box=invalid_format_line.get("bounding_box"),
                        confidence=conf,
                        reason_en="rule text not yet verified",
                        reason_hi=verdict_hi.get("NEEDS_HUMAN_CHECK", "").format(name=name_hi),
                    )
                )
            else:
                findings.append(
                    _make_finding(
                        rule=rule,
                        ruleset=ruleset,
                        verdict="POSSIBLE_VIOLATION",
                        matched_text=invalid_format_line.get("text"),
                        bounding_box=invalid_format_line.get("bounding_box"),
                        confidence=conf,
                        reason_en=verdict_en.get("POSSIBLE_VIOLATION", "").format(name=name_en),
                        reason_hi=verdict_hi.get("POSSIBLE_VIOLATION", "").format(name=name_hi),
                    )
                )
            continue

        # 4. Found a matching line
        if best_line is not None:
            conf = float(best_line.get("confidence", 0.0))
            if conf >= 0.90:
                findings.append(
                    _make_finding(
                        rule=rule,
                        ruleset=ruleset,
                        verdict="PASS",
                        matched_text=best_line.get("text"),
                        bounding_box=best_line.get("bounding_box"),
                        confidence=conf,
                        reason_en=verdict_en.get("PASS", "").format(name=name_en),
                        reason_hi=verdict_hi.get("PASS", "").format(name=name_hi),
                    )
                )
            else:
                findings.append(
                    _make_finding(
                        rule=rule,
                        ruleset=ruleset,
                        verdict="NEEDS_HUMAN_CHECK",
                        matched_text=best_line.get("text"),
                        bounding_box=best_line.get("bounding_box"),
                        confidence=conf,
                        reason_en=verdict_en.get("NEEDS_HUMAN_CHECK", "").format(name=name_en),
                        reason_hi=verdict_hi.get("NEEDS_HUMAN_CHECK", "").format(name=name_hi),
                    )
                )
            continue

        # 5. Missing declaration: apply Safeguard 1 & Safeguard 2
        if not rule_verified:
            findings.append(
                _make_finding(
                    rule=rule,
                    ruleset=ruleset,
                    verdict="NEEDS_HUMAN_CHECK",
                    matched_text=None,
                    bounding_box=None,
                    confidence=mean_confidence,
                    reason_en="rule text not yet verified",
                    reason_hi=verdict_hi.get("NEEDS_HUMAN_CHECK", "").format(name=name_hi),
                )
            )
            continue

        if decl in {"COMMON_NAME", "MANUFACTURER"}:
            findings.append(
                _make_finding(
                    rule=rule,
                    ruleset=ruleset,
                    verdict="NEEDS_HUMAN_CHECK",
                    matched_text=None,
                    bounding_box=None,
                    confidence=mean_confidence,
                    reason_en=verdict_en.get("NEEDS_HUMAN_CHECK", "").format(name=name_en),
                    reason_hi=verdict_hi.get("NEEDS_HUMAN_CHECK", "").format(name=name_hi),
                )
            )
            continue

        findings.append(
            _make_finding(
                rule=rule,
                ruleset=ruleset,
                verdict="POSSIBLE_VIOLATION",
                matched_text=None,
                bounding_box=None,
                confidence=mean_confidence,
                reason_en=verdict_en.get("POSSIBLE_VIOLATION", "").format(name=name_en),
                reason_hi=verdict_hi.get("POSSIBLE_VIOLATION", "").format(name=name_hi),
            )
        )

    return findings

