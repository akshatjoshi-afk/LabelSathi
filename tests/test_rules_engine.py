"""Unit tests for the deterministic Legal Metrology rules engine."""

from __future__ import annotations

import copy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from shared.rules_engine import VALID_VERDICTS, evaluate, load_rules  # noqa: E402


def _line(text: str, confidence: float = 0.96) -> dict:
    return {
        "text": text,
        "confidence": confidence,
        "bounding_box": {"left": 0.1, "top": 0.1, "width": 0.5, "height": 0.05},
    }


def _verified_ruleset() -> dict:
    rs = copy.deepcopy(load_rules())
    for rule in rs["rules"]:
        rule["verified"] = True
    return rs


def _by_decl(findings: list[dict]) -> dict[str, dict]:
    return {f["declaration"]: f for f in findings}


def test_pass_manufacturer():
    lines = [_line("Manufactured by: Demo Foods Pvt Ltd, Pune 411001")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MANUFACTURER"]["verdict"] == "PASS"


def test_pass_common_name():
    lines = [_line("Common Name: Roasted Almonds")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["COMMON_NAME"]["verdict"] == "PASS"


def test_pass_net_quantity():
    lines = [_line("Net Qty: 500 g")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["NET_QUANTITY"]["verdict"] == "PASS"


def test_pass_mfg_date():
    lines = [_line("PKD: 10/2026")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MFG_DATE"]["verdict"] == "PASS"


def test_pass_mrp():
    lines = [_line("MRP Rs. 120.00 (Incl. of all taxes)")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MRP"]["verdict"] == "PASS"


def test_pass_consumer_care():
    lines = [_line("Consumer Care: 1800-123-4567 | care@example.com")]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["CONSUMER_CARE"]["verdict"] == "PASS"


def test_pass_country_of_origin_when_imported():
    lines = [_line("Country of Origin: Thailand")]
    res = _by_decl(evaluate(lines, {"is_imported": True}, _verified_ruleset()))
    assert res["COUNTRY_OF_ORIGIN"]["verdict"] == "PASS"


def test_missing_declaration_possible_violation():
    lines = [_line("Some unrelated text on pack", 0.95)]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MRP"]["verdict"] == "POSSIBLE_VIOLATION"
    assert res["NET_QUANTITY"]["verdict"] == "POSSIBLE_VIOLATION"


def test_low_mean_ocr_confidence_needs_human_check():
    lines = [_line("MRP Rs. 120.00 (Incl. of all taxes)", 0.55)]
    # Set is_imported=True so all 7 rules apply
    findings = evaluate(lines, {"is_imported": True}, _verified_ruleset())
    assert all(f["verdict"] == "NEEDS_HUMAN_CHECK" for f in findings)
    assert all("photo unreadable" in f["reason_en"].lower() for f in findings)


def test_medium_line_confidence_needs_human_check():
    lines = [_line("MRP Rs. 120.00 (Incl. of all taxes)", 0.80)]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MRP"]["verdict"] == "NEEDS_HUMAN_CHECK"


def test_unverified_rule_cap_safeguard():
    # Default rules.json has verified=false
    lines = [_line("Unrelated text", 0.98)]
    res = _by_decl(evaluate(lines, {}, load_rules()))
    assert res["MRP"]["verdict"] == "NEEDS_HUMAN_CHECK"
    assert res["MRP"]["reason_en"] == "rule text not yet verified"


def test_fuzzy_declaration_cap_safeguard():
    lines = [_line("1234567890", 0.98)]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["COMMON_NAME"]["verdict"] == "NEEDS_HUMAN_CHECK"
    assert res["MANUFACTURER"]["verdict"] == "NEEDS_HUMAN_CHECK"


def test_medical_device_and_large_pack_and_import_exemptions():
    lines = [_line("MRP Rs. 100.00 (Incl. of all taxes)", 0.95)]
    med = evaluate(lines, {"product_type": "Medical device"}, _verified_ruleset())
    assert all(f["verdict"] == "NOT_APPLICABLE" for f in med)

    large = evaluate(lines, {"large_or_industrial": True}, _verified_ruleset())
    assert all(f["verdict"] == "NOT_APPLICABLE" for f in large)

    domestic = _by_decl(evaluate(lines, {"is_imported": False}, _verified_ruleset()))
    assert domestic["COUNTRY_OF_ORIGIN"]["verdict"] == "NOT_APPLICABLE"


def test_incorrect_mrp_tax_format_possible_violation():
    lines = [_line("MRP Rs. 120.00 (Exclusive of all taxes)", 0.96)]
    res = _by_decl(evaluate(lines, {}, _verified_ruleset()))
    assert res["MRP"]["verdict"] == "POSSIBLE_VIOLATION"
    assert all(f["verdict"] in VALID_VERDICTS for f in res.values())
