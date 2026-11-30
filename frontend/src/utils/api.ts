import { AnalyzeResponse, Finding, ScanMetadata } from "../types";
import { ImageStripPayload } from "./imageCompressor";

const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? "";
const IS_MOCK_MODE = RAW_API_URL === "" || RAW_API_URL === "mock";

async function safeFetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${RAW_API_URL}${path}`, init);
  const rawText = await response.text();
  const contentType = response.headers.get("content-type") ?? "";

  if (!response.ok) {
    if (rawText && contentType.includes("application/json")) {
      try {
        const parsed = JSON.parse(rawText) as { error?: string; message?: string };
        throw new Error(
          parsed.error || parsed.message || `API Server Error (HTTP ${response.status})`
        );
      } catch {
        throw new Error(`API Server Error (HTTP ${response.status})`);
      }
    }
    throw new Error(`API Server Error (HTTP ${response.status})`);
  }

  if (!rawText || !contentType.includes("application/json")) {
    throw new Error("Received empty response from backend API.");
  }

  return JSON.parse(rawText) as T;
}

function buildMockAnalyzeResponse(metadata: ScanMetadata): AnalyzeResponse {
  const isExempt =
    metadata.product_type === "Medical device" || metadata.large_or_industrial;
  const baseVerdict = isExempt ? "NOT_APPLICABLE" : "PASS";

  const findings: Finding[] = [
    {
      declaration: "MRP",
      verdict: baseVerdict,
      matched_text: isExempt ? null : "MRP Rs. 120.00 (Incl. of all taxes)",
      bounding_box: isExempt ? null : { left: 0.1, top: 0.2, width: 0.6, height: 0.08 },
      confidence: 0.96,
      rule_id: "LM_PCR_2011_MRP",
      reason_en: isExempt
        ? "Maximum Retail Price (MRP), inclusive of all taxes does not apply to this product."
        : "Maximum Retail Price (MRP), inclusive of all taxes was found.",
      reason_hi: "",
      ruleset_version: "3.1.0",
      as_amended_to: "2026-01-01",
      last_verified: "2026-11-28",
      rule_verified: false,
    },
    {
      declaration: "NET_QUANTITY",
      verdict: baseVerdict,
      matched_text: isExempt ? null : "Net Qty: 500 g",
      bounding_box: isExempt ? null : { left: 0.1, top: 0.35, width: 0.4, height: 0.07 },
      confidence: 0.95,
      rule_id: "LM_PCR_2011_NET_QUANTITY",
      reason_en: isExempt
        ? "Net quantity does not apply to this product."
        : "Net quantity was found.",
      reason_hi: "",
      ruleset_version: "3.1.0",
      as_amended_to: "2026-01-01",
      last_verified: "2026-11-28",
      rule_verified: false,
    },
  ];

  const passed = findings.filter((f) => f.verdict === "PASS").length;
  const notApplicable = findings.filter((f) => f.verdict === "NOT_APPLICABLE").length;

  return {
    findings,
    summary: {
      passed,
      possible_violations: 0,
      needs_human_check: 0,
      not_applicable: notApplicable,
    },
    ruleset_version: "3.1.0",
    as_amended_to: "2026-01-01",
    last_verified: "2026-11-28",
    image_quality: "ok",
    ocr_lines_count: 2,
    ocr_source: "fixture",
    summary_text_en: `${passed} items looked fine, 0 may be possible violations, and 0 need you to check the pack yourself.`,
    summary_text_hi: "",
  };
}

export async function analyzeLabel(payload: {
  images?: ImageStripPayload[];
  image_base64?: string;
  content_type?: string;
  metadata: ScanMetadata;
}): Promise<AnalyzeResponse> {
  if (IS_MOCK_MODE) {
    return buildMockAnalyzeResponse(payload.metadata);
  }
  return safeFetchJson<AnalyzeResponse>("/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function explainFindings(payload: {
  findings: Finding[];
  language: string;
}): Promise<{ explanation: string; cached: boolean }> {
  if (IS_MOCK_MODE) {
    return {
      explanation: "Main declarations on this pack appear to be present. Please verify the original pack yourself.",
      cached: false,
    };
  }
  return safeFetchJson<{ explanation: string; cached: boolean }>("/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function speakText(payload: {
  text: string;
  language: string;
}): Promise<{ audio_base64: string; content_type: string }> {
  if (IS_MOCK_MODE) {
    throw new Error("Audio synthesis requires a live backend API.");
  }
  return safeFetchJson<{ audio_base64: string; content_type: string }>("/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function fetchStats(): Promise<{ total_scans: number }> {
  if (IS_MOCK_MODE) {
    return { total_scans: 0 };
  }
  return safeFetchJson<{ total_scans: number }>("/stats", { method: "GET" });
}
