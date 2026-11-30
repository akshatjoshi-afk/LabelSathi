export type Verdict =
  | "PASS"
  | "POSSIBLE_VIOLATION"
  | "NEEDS_HUMAN_CHECK"
  | "NOT_APPLICABLE";

export interface BoundingBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Finding {
  declaration: string;
  verdict: Verdict;
  matched_text: string | null;
  bounding_box: BoundingBox | null;
  confidence: number;
  rule_id: string;
  reason_en: string;
  reason_hi: string;
  ruleset_version: string;
  as_amended_to: string;
  last_verified: string;
  rule_verified: boolean;
}

export interface AnalyzeResponse {
  findings: Finding[];
  summary: {
    passed: number;
    possible_violations: number;
    needs_human_check: number;
    not_applicable: number;
  };
  ruleset_version: string;
  as_amended_to: string;
  last_verified: string;
  image_quality: string;
  ocr_lines_count: number;
  ocr_source?: "rekognition" | "fixture" | string;
  summary_text_en: string;
  summary_text_hi: string;
}

export interface ScanMetadata {
  product_type: string;
  is_imported: boolean;
  large_or_industrial: boolean;
}

export const VERDICT_BADGE_CLASSES: Record<Verdict, string> = {
  PASS: "bg-emerald-100 text-emerald-800",
  NEEDS_HUMAN_CHECK: "bg-amber-100 text-amber-800",
  POSSIBLE_VIOLATION: "bg-rose-100 text-rose-800",
  NOT_APPLICABLE: "bg-slate-100 text-slate-800",
};

export const VERDICT_LABELS: Record<Verdict, string> = {
  PASS: "PASS",
  NEEDS_HUMAN_CHECK: "NEEDS HUMAN CHECK",
  POSSIBLE_VIOLATION: "POSSIBLE VIOLATION",
  NOT_APPLICABLE: "NOT APPLICABLE",
};
