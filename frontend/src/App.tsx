import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  MinusCircle,
  Camera,
  Loader2,
  Volume2,
  ChevronDown,
  ExternalLink,
  Info,
  Sparkles,
  ShieldCheck,
  Building2,
  Tag,
  Scale,
  Calendar,
  IndianRupee,
  PhoneCall,
  Globe2,
} from "lucide-react";
import { AnalyzeResponse, Finding, ScanMetadata, Verdict, VERDICT_BADGE_CLASSES } from "./types";
import { compressImage, sliceImageIntoStrips } from "./utils/imageCompressor";
import { analyzeLabel, explainFindings, speakText } from "./utils/api";
import { useLanguage } from "./i18n/LanguageContext";
import { Logo } from "./components/Logo";

type ActiveView = "scan" | "results" | "rules" | "about";

/* ─── Static rules data ──────────────────────────────────── */
const RULES_BOOK_DATA = [
  {
    rule_id: "LM_PCR_2011_MANUFACTURER",
    declaration: "MANUFACTURER",
    title: "Manufacturer / Packer / Importer Name & Address",
    description: "Name and complete postal address of the manufacturer, packer, or importer.",
    exemptions: "Medical devices (Medical Devices Rules, 2017); packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_COMMON_NAME",
    declaration: "COMMON_NAME",
    title: "Common or Generic Name",
    description: "Common or generic name of the commodity contained in the package.",
    exemptions: "Medical devices; packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_NET_QUANTITY",
    declaration: "NET_QUANTITY",
    title: "Net Quantity",
    description: "Net quantity in standard units of weight, measure, or number.",
    exemptions: "Medical devices; packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_MFG_DATE",
    declaration: "MFG_DATE",
    title: "Month & Year of Manufacture / Packing",
    description: "Month and year in which the commodity is manufactured or packed.",
    exemptions: "Medical devices; packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_MRP",
    declaration: "MRP",
    title: "Maximum Retail Price (MRP)",
    description: "Maximum Retail Price (MRP) inclusive of all taxes.",
    exemptions: "Medical devices; packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_CONSUMER_CARE",
    declaration: "CONSUMER_CARE",
    title: "Consumer Care Details",
    description: "Name, address, telephone number, or email for consumer complaints.",
    exemptions: "Medical devices; packs >25kg/25L or industrial.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Standard packaged commodity declaration.",
    verified: false,
  },
  {
    rule_id: "LM_PCR_2011_COUNTRY_OF_ORIGIN",
    declaration: "COUNTRY_OF_ORIGIN",
    title: "Country of Origin",
    description: "Country of origin for imported packaged commodities.",
    exemptions: "Applies only when Imported Product is selected; Medical devices & >25kg/25L exempt.",
    citation: "RULE_REF_TO_VERIFY",
    source_url: "https://consumeraffairs.nic.in",
    amendment_note: "Required for imported packaged commodities.",
    verified: false,
  },
];

const CHANGELOG = [
  {
    date: "2025-01-01",
    change: "Medical devices exempted and moved under Medical Devices Rules, 2017",
    source_url: "https://consumeraffairs.nic.in",
  },
];

const STROKE_COLORS: Record<Verdict, string> = {
  PASS: "#059669",
  POSSIBLE_VIOLATION: "#e11d48",
  NEEDS_HUMAN_CHECK: "#d97706",
  NOT_APPLICABLE: "#64748b",
};

const TINT_FILL_COLORS: Record<Verdict, string> = {
  PASS: "rgba(5, 150, 105, 0.12)",
  POSSIBLE_VIOLATION: "rgba(225, 29, 72, 0.12)",
  NEEDS_HUMAN_CHECK: "rgba(217, 119, 6, 0.12)",
  NOT_APPLICABLE: "rgba(100, 116, 139, 0.12)",
};

const STRIP_CELL_STYLES: Record<Verdict, string> = {
  PASS: "bg-emerald-50/80 border-emerald-300 text-emerald-900",
  POSSIBLE_VIOLATION: "bg-rose-50/80 border-rose-300 text-rose-900",
  NEEDS_HUMAN_CHECK: "bg-amber-50/80 border-amber-300 text-amber-900",
  NOT_APPLICABLE: "bg-slate-50 border-slate-300 border-dashed text-slate-500",
};

function getDeclarationIcon(declaration: string) {
  switch (declaration) {
    case "MANUFACTURER":
      return Building2;
    case "COMMON_NAME":
      return Tag;
    case "NET_QUANTITY":
      return Scale;
    case "MFG_DATE":
      return Calendar;
    case "MRP":
      return IndianRupee;
    case "CONSUMER_CARE":
      return PhoneCall;
    case "COUNTRY_OF_ORIGIN":
      return Globe2;
    default:
      return Tag;
  }
}

/* ─── Small helpers ──────────────────────────────────────── */
function VerdictIcon({ verdict }: { verdict: Verdict }) {
  if (verdict === "PASS") return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />;
  if (verdict === "POSSIBLE_VIOLATION") return <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />;
  if (verdict === "NEEDS_HUMAN_CHECK") return <HelpCircle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />;
  return <MinusCircle className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />;
}

function findingReason(finding: Finding, language: string): string {
  return language === "hi" ? finding.reason_hi : finding.reason_en;
}

/** Animated disclosure – smooth height + chevron rotation */
function Disclosure({
  id,
  trigger,
  children,
}: {
  id: string;
  trigger: (open: boolean) => React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-none rounded"
      >
        {trigger(open)}
      </button>
      <div
        id={id}
        role="region"
        className="disclosure-body"
        data-open={String(open)}
      >
        <div className="mt-2">{children}</div>
      </div>
    </div>
  );
}

/** Toggle row: label+helper on left, switch on right, with divider */
function ToggleRow({
  id,
  label,
  helper,
  helperId,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  helper: string;
  helperId: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-xs font-semibold text-ink cursor-pointer">
          {label}
        </label>
        <p id={helperId} className="mt-0.5 text-[11px] text-muted">{helper}</p>
      </div>
      <label className="toggle-switch" aria-label={label}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          aria-describedby={helperId}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="toggle-track" />
      </label>
    </div>
  );
}

/* ─── App ────────────────────────────────────────────────── */
export default function App() {
  const { language, setLanguage, t } = useLanguage();
  const [activeView, setActiveView] = useState<ActiveView>("scan");
  const [viewKey, setViewKey] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isSample, setIsSample] = useState(false);

  const [metadata, setMetadata] = useState<ScanMetadata>({
    product_type: "General Packaged Food/Commodity",
    is_imported: false,
    large_or_industrial: false,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [scanTimestamp, setScanTimestamp] = useState<string>("");

  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [simpleExplanation, setSimpleExplanation] = useState<string | null>(null);

  const [ruleFilter, setRuleFilter] = useState<string>("ALL");
  const [openRuleId, setOpenRuleId] = useState<string | null>(RULES_BOOK_DATA[0].rule_id);

  // Available sample buttons check
  const [availableSamples, setAvailableSamples] = useState<Record<string, boolean>>({
    complete: true,
    missing: true,
    blurry: true,
  });

  useEffect(() => {
    async function checkSamples() {
      const keys = ["complete", "missing", "blurry"];
      const states: Record<string, boolean> = {};
      for (const key of keys) {
        try {
          const res = await fetch(`/samples/${key}.png`, { method: "HEAD" });
          states[key] = res.ok;
        } catch {
          states[key] = false;
        }
      }
      setAvailableSamples(states);
    }
    checkSamples();
  }, []);

  // Shared highlighted item index (0 to 6) or null for sync between Pin, Strip Cell, and Ledger
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  function navigate(view: ActiveView) {
    setActiveView(view);
    setViewKey((k) => k + 1);
  }

  function handleFileChange(file: File, fromSample = false) {
    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setSelectedFile(null);
      setPreviewUrl(null);
      setError(t("error.wrongType"));
      return;
    }
    setSelectedFile(file);
    setIsSample(fromSample);
    setError(null);
    setPreviewUrl(URL.createObjectURL(file));
    setPreviewKey((k) => k + 1);
  }

  async function loadSample(sampleName: "complete" | "missing" | "blurry") {
    try {
      setError(null);
      const res = await fetch(`/samples/${sampleName}.png`);
      if (!res.ok) {
        throw new Error("Sample file not found");
      }
      const blob = await res.blob();
      const file = new File([blob], `${sampleName}_label.png`, { type: "image/png" });
      handleFileChange(file, true);
    } catch {
      setError(t("error.network"));
    }
  }

  async function handleScan() {
    if (!selectedFile) {
      setError(t("scan.disabledHelper"));
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setSimpleExplanation(null);
    if (audioRef.current) { audioRef.current.pause(); setIsPlayingAudio(false); }

    try {
      const compressed = await compressImage(selectedFile);
      if (compressed.base64.length * 0.75 > 2 * 1024 * 1024) {
        setError(t("error.tooLarge"));
        setLoading(false);
        return;
      }
      setPreviewUrl(compressed.dataUrl);
      setPreviewKey((k) => k + 1);

      // Slice the photo into 1 strip (< 900px) or 3 overlapping strips
      const strips = await sliceImageIntoStrips(compressed);

      const data = await analyzeLabel({
        images: strips,
        metadata,
      });
      setResult(data);
      const now = new Date();
      setScanTimestamp(
        now.toLocaleDateString(language === "hi" ? "hi-IN" : "en-IN", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      );
      navigate("results");
    } catch {
      setError(t("error.network"));
    } finally {
      setLoading(false);
    }
  }

  // Draw bounding boxes and circular pins on canvas
  const drawCanvas = useCallback(() => {
    if (activeView !== "results" || !result || !previewUrl || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      // Scale factor for high-res images to keep 24px-equivalent pin
      const scale = Math.max(1, canvas.width / 600);
      const pinRadius = 12 * scale;

      result.findings.forEach((finding, idx) => {
        if (!finding.bounding_box) return;
        const { left, top, width, height } = finding.bounding_box;
        const x = left * canvas.width;
        const y = top * canvas.height;
        const w = width * canvas.width;
        const h = height * canvas.height;
        const isHovered = hoveredIndex === idx;

        // 1. Box tint fill & stroke
        ctx.fillStyle = TINT_FILL_COLORS[finding.verdict];
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = STROKE_COLORS[finding.verdict];
        ctx.lineWidth = (isHovered ? 3.5 : 2) * scale;
        ctx.strokeRect(x, y, w, h);

        // 2. 24px Circular Pin at top-left
        const pinX = x;
        const pinY = y;
        ctx.beginPath();
        ctx.arc(pinX, pinY, pinRadius, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = STROKE_COLORS[finding.verdict];
        ctx.lineWidth = (isHovered ? 3 : 2) * scale;
        ctx.stroke();

        // Pin text (number 1 to 7)
        ctx.fillStyle = "#1c1917";
        ctx.font = `bold ${Math.round(11 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(idx + 1), pinX, pinY);
      });
    };
    img.src = previewUrl;
  }, [activeView, result, previewUrl, hoveredIndex]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  async function handlePlayHindiAudio() {
    if (!result) return;
    if (audioRef.current && isPlayingAudio) { audioRef.current.pause(); setIsPlayingAudio(false); return; }
    if (audioRef.current && !isPlayingAudio) { await audioRef.current.play(); setIsPlayingAudio(true); return; }
    setAudioLoading(true); setAudioError(null);
    try {
      const explainData = await explainFindings({ findings: result.findings, language: "hi" });
      setSimpleExplanation(explainData.explanation);
      const speakData = await speakText({ text: explainData.explanation || "", language: "hi" });
      const audio = new Audio(`data:${speakData.content_type};base64,${speakData.audio_base64}`);
      audioRef.current = audio;
      audio.onended = () => setIsPlayingAudio(false);
      await audio.play(); setIsPlayingAudio(true);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : t("error.audioFailed"));
    } finally { setAudioLoading(false); }
  }

  const scanDisabled = loading || !selectedFile;
  const filteredRules = ruleFilter === "ALL" ? RULES_BOOK_DATA : RULES_BOOK_DATA.filter(r => r.declaration === ruleFilter);

  // Computed summary counts for results
  const passCount = result ? result.findings.filter(f => f.verdict === "PASS").length : 0;
  const applicableCount = result ? result.findings.filter(f => f.verdict !== "NOT_APPLICABLE").length : 0;

  /* ─── Render ─────────────────────────────────────────── */
  return (
    <div className="flex min-h-screen flex-col bg-sand text-ink">

      {/* Header */}
      <header className="border-b border-ink-border bg-surface">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <button type="button" onClick={() => navigate("scan")}
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            <Logo />
          </button>
          <div className="flex flex-wrap items-center gap-4">
            <nav className="flex items-center gap-4 text-xs font-semibold" aria-label="Main navigation">
              <button type="button" onClick={() => navigate("scan")}
                className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors duration-[150ms] ${activeView === "scan" ? "text-primary underline underline-offset-4" : "text-muted hover:text-ink"}`}>
                {t("nav.scan")}
              </button>
              {result && (
                <button type="button" onClick={() => navigate("results")}
                  className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors duration-[150ms] ${activeView === "results" ? "text-primary underline underline-offset-4" : "text-muted hover:text-ink"}`}>
                  {t("nav.results")}
                </button>
              )}
              <button type="button" onClick={() => navigate("rules")}
                className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors duration-[150ms] ${activeView === "rules" ? "text-primary underline underline-offset-4" : "text-muted hover:text-ink"}`}>
                {t("nav.rules")}
              </button>
              <button type="button" onClick={() => navigate("about")}
                className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-colors duration-[150ms] ${activeView === "about" ? "text-primary underline underline-offset-4" : "text-muted hover:text-ink"}`}>
                {t("nav.about")}
              </button>
            </nav>

            {/* Segmented language control */}
            <div className="seg-ctrl" role="group" aria-label={t("nav.langToggle")}>
              <button type="button" className="seg-btn" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
              <button type="button" className="seg-btn" aria-pressed={language === "hi"} onClick={() => setLanguage("hi")}>&#2361;&#2367;&#2306;</button>
            </div>
          </div>
        </div>
      </header>

      {/* Slim disclaimer strip */}
      <div className="border-b border-ink-border bg-tint py-2 px-4 text-center text-xs font-medium text-on-tint">
        {t("footer.disclaimer")}
      </div>

      {/* ── SCAN (WORKBENCH) ─────────────────────────────── */}
      {activeView === "scan" && (
        <div key={viewKey} className="anim-enter flex-1 py-8 sm:py-10">
          <div className="mx-auto max-w-[1120px] px-4 sm:px-6 space-y-10">

            {/* Workbench Section Header */}
            <div className="text-center sm:text-left space-y-2">
              <h1 className="text-[30px] leading-[38px] lg:text-[40px] lg:leading-[48px] font-semibold text-brand-deep">
                {t("hero.h1")}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-muted">
                {t("hero.subtext")}
              </p>
            </div>

            {/* 2-column Workbench (7 / 5 on laptop, stacked on phone) */}
            <div className="grid gap-8 lg:grid-cols-12 lg:items-start">

              {/* Left Column (7 cols): Dropzone + Samples */}
              <div className="lg:col-span-7 space-y-4">
                {/* Viewfinder Dropzone */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setIsDragging(false); const f = e.dataTransfer.files?.[0]; if (f) handleFileChange(f); }}
                  role="button"
                  tabIndex={0}
                  data-dragging={String(isDragging)}
                  aria-label={t("scan.dropzoneTitle")}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInputRef.current?.click(); } }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`dropzone relative min-h-[300px] flex flex-col items-center justify-center cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${isDragging ? "border-primary bg-tint" : "border-ink-border bg-surface hover:border-primary"}`}
                >
                  {/* Viewfinder Corner Brackets */}
                  <div className="viewfinder-bracket bracket-tl" aria-hidden="true" />
                  <div className="viewfinder-bracket bracket-tr" aria-hidden="true" />
                  <div className="viewfinder-bracket bracket-bl" aria-hidden="true" />
                  <div className="viewfinder-bracket bracket-br" aria-hidden="true" />

                  <input ref={fileInputRef} type="file" accept="image/jpeg,image/png" capture="environment" className="hidden"
                    aria-label={t("scan.dropzoneTitle")}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileChange(f); }} />

                  {selectedFile && previewUrl ? (
                    <div key={previewKey} className="preview-enter flex flex-col items-center gap-4 text-center max-w-sm">
                      <img src={previewUrl} alt={t("scan.previewAlt")} className="max-h-48 rounded-xl border border-ink-border object-contain shadow-sm bg-sand" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-brand-deep">{selectedFile.name}</p>
                        {isSample && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded bg-tint px-2 py-0.5 text-[11px] font-semibold text-on-tint">
                            <Sparkles className="h-3 w-3" />
                            {t("results.sampleBadge")}
                          </span>
                        )}
                        <div className="mt-2">
                          <button type="button"
                            onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
                            className="text-xs font-semibold text-primary hover:underline focus-visible:outline-none rounded">
                            {t("scan.changePhoto")}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
                        <Camera className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div>
                        <span className="block text-base font-semibold text-brand-deep">{t("scan.dropzoneTitle")}</span>
                        <span className="mt-1 block text-xs text-muted">{t("scan.dropzoneHelper")}</span>
                      </div>
                    </div>
                  )}

                  {/* Scan-line loader inside viewfinder */}
                  {loading && selectedFile && (
                    <div className="absolute inset-0 bg-surface/80 flex flex-col items-center justify-center rounded-2xl overflow-hidden backdrop-blur-xs">
                      <div className="scan-line" aria-hidden="true" />
                      <div className="flex items-center gap-2 text-sm font-semibold text-primary" role="status" aria-live="polite">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>{t("scan.scanningBtn")}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sample Buttons Row */}
                <div className="rounded-xl border border-ink-border bg-surface p-4 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>{t("scan.samplesTitle")}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {availableSamples.complete && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => loadSample("complete")}
                        className="btn-secondary rounded-lg border border-ink-border bg-sand px-3 py-1.5 text-xs font-semibold text-ink hover:bg-tint hover:border-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                      >
                        {t("scan.sampleComplete")}
                      </button>
                    )}
                    {availableSamples.missing && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => loadSample("missing")}
                        className="btn-secondary rounded-lg border border-ink-border bg-sand px-3 py-1.5 text-xs font-semibold text-ink hover:bg-tint hover:border-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                      >
                        {t("scan.sampleMissing")}
                      </button>
                    )}
                    {availableSamples.blurry && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => loadSample("blurry")}
                        className="btn-secondary rounded-lg border border-ink-border bg-sand px-3 py-1.5 text-xs font-semibold text-ink hover:bg-tint hover:border-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                      >
                        {t("scan.sampleBlurry")}
                      </button>
                    )}
                  </div>
                </div>

                {/* Error Box */}
                {error && (
                  <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2">
                    <p>{error}</p>
                    <button type="button"
                      onClick={() => { setError(null); if (!selectedFile) fileInputRef.current?.click(); }}
                      className="font-semibold underline hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                      {selectedFile ? t("error.dismiss") : t("error.chooseAnother")}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column (5 cols): Form card */}
              <div className="lg:col-span-5 rounded-2xl border border-ink-border bg-surface p-6 shadow-sm space-y-5">
                <h2 className="text-lg font-semibold text-brand-deep">{t("scan.cardTitle")}</h2>

                {/* Product type select */}
                <div>
                  <label htmlFor="product-type-select" className="mb-1.5 block text-xs font-semibold text-ink">{t("scan.productType")}</label>
                  <select id="product-type-select" value={metadata.product_type}
                    onChange={(e) => setMetadata({ ...metadata, product_type: e.target.value })}
                    className="w-full rounded-lg border border-ink-border bg-surface px-3 py-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                    <option value="General Packaged Food/Commodity">{t("scan.optFood")}</option>
                    <option value="General">{t("scan.optGeneral")}</option>
                    <option value="Medical device">{t("scan.optMedical")}</option>
                  </select>
                </div>

                {/* Vertical Stack Toggles */}
                <div className="divide-y divide-ink-border border-t border-ink-border">
                  <ToggleRow
                    id="toggle-imported"
                    label={t("scan.imported")}
                    helper={t("scan.importedHelper")}
                    helperId="imported-helper"
                    checked={metadata.is_imported}
                    onChange={(v) => setMetadata({ ...metadata, is_imported: v })}
                  />
                  <ToggleRow
                    id="toggle-large"
                    label={t("scan.largePack")}
                    helper={t("scan.largePackHelper")}
                    helperId="largepack-helper"
                    checked={metadata.large_or_industrial}
                    onChange={(v) => setMetadata({ ...metadata, large_or_industrial: v })}
                  />
                </div>

                {/* Scan button */}
                <div className="space-y-2 pt-2">
                  <button type="button" disabled={scanDisabled} onClick={handleScan}
                    className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-ink-border disabled:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                    {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {loading ? t("scan.scanningBtn") : t("scan.checkBtn")}
                  </button>
                  {!selectedFile && <p className="text-center text-xs text-muted">{t("scan.disabledHelper")}</p>}
                </div>

                <p className="text-center text-[11px] text-muted">{t("scan.microPrivacy")}</p>
              </div>

            </div>

            {/* Below Workbench: Idle Label Strip (Loading Sweep if loading, or Outline if idle) */}
            <div className="pt-6 space-y-6">
              <div className="rounded-2xl border border-ink-border bg-surface p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-semibold text-brand-deep">{t("scan.whatWeCheck")}</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {RULES_BOOK_DATA.map((rule, idx) => {
                    const DeclIcon = getDeclarationIcon(rule.declaration);
                    return (
                      <div
                        key={rule.rule_id}
                        className={`rounded-xl border border-ink-border p-3 text-center transition-all ${loading ? "loading-strip-cell border-primary/40" : "bg-sand/60 hover:border-primary/50"}`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-muted mb-1">
                          <span>#{idx + 1}</span>
                          <DeclIcon className="h-3.5 w-3.5" />
                        </div>
                        <span className="block font-mono text-[10px] text-muted truncate">{rule.declaration}</span>
                        <span className="mt-1 block text-xs font-semibold text-brand-deep truncate">{t(`decl.${rule.declaration}`)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Compact One-Row Legend */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="flex items-center gap-2.5 rounded-xl border border-ink-border bg-surface px-3.5 py-2.5 text-xs">
                  <VerdictIcon verdict="PASS" />
                  <div>
                    <span className="font-semibold text-emerald-800">{t("verdict.PASS")}</span>
                    <span className="text-muted ml-1.5">{t("scan.legendFine")}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-ink-border bg-surface px-3.5 py-2.5 text-xs">
                  <VerdictIcon verdict="POSSIBLE_VIOLATION" />
                  <div>
                    <span className="font-semibold text-rose-800">{t("verdict.POSSIBLE_VIOLATION")}</span>
                    <span className="text-muted ml-1.5">{t("scan.legendViolation")}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-ink-border bg-surface px-3.5 py-2.5 text-xs">
                  <VerdictIcon verdict="NEEDS_HUMAN_CHECK" />
                  <div>
                    <span className="font-semibold text-amber-800">{t("verdict.NEEDS_HUMAN_CHECK")}</span>
                    <span className="text-muted ml-1.5">{t("scan.legendCheck")}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-ink-border bg-surface px-3.5 py-2.5 text-xs">
                  <VerdictIcon verdict="NOT_APPLICABLE" />
                  <div>
                    <span className="font-semibold text-slate-700">{t("verdict.NOT_APPLICABLE")}</span>
                    <span className="text-muted ml-1.5">{t("scan.legendNa")}</span>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ── RESULTS (SIGNATURE THREE ELEMENTS) ───────────── */}
      {activeView === "results" && result && (
        <section key={viewKey} className="anim-enter flex-1 py-8">
          <div className="mx-auto max-w-[1120px] space-y-8 px-4 sm:px-6">

            {/* 1. SIGNATURE ELEMENT: LABEL STRIP (Top of the Results) */}
            <div className="space-y-3">
              <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {result.findings.map((finding, idx) => {
                  const DeclIcon = getDeclarationIcon(finding.declaration);
                  const isHovered = hoveredIndex === idx;
                  const delay = idx * 70; // 70ms stagger left to right
                  return (
                    <button
                      type="button"
                      key={finding.rule_id}
                      style={{ animationDelay: `${delay}ms` }}
                      onMouseEnter={() => setHoveredIndex(idx)}
                      onFocus={() => setHoveredIndex(idx)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      onBlur={() => setHoveredIndex(null)}
                      className={`strip-cell-anim highlight-sync flex flex-col justify-between rounded-xl border p-3 text-left outline-none ${STRIP_CELL_STYLES[finding.verdict]} ${isHovered ? "ring-2 ring-primary scale-[1.03] shadow-sm" : ""}`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-2">
                        <span className="tabular-nums font-mono">#{idx + 1}</span>
                        <DeclIcon className="h-4 w-4 shrink-0" />
                      </div>
                      <span className="block text-xs font-semibold truncate mb-2">
                        {t(`decl.${finding.declaration}`)}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold mt-auto pt-1 border-t border-current/20">
                        <VerdictIcon verdict={finding.verdict} />
                        <span className="truncate">{t(`verdict.${finding.verdict}`)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Plain Line: N of M applicable declarations found */}
              <div className="flex items-center justify-between text-xs font-medium text-muted px-1">
                <p className="tabular-nums">
                  {t("results.stripCount", { n: passCount, m: applicableCount })}
                </p>
                <button
                  type="button"
                  onClick={() => navigate("scan")}
                  className="btn-secondary rounded-lg border border-ink-border bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {t("results.checkAnother")}
                </button>
              </div>
            </div>

            {/* 2 & 3. TWO COLUMNS: PHOTO WITH NUMBERED PINS (Left) + PRINTED LEDGER (Right) */}
            <div className="grid gap-8 lg:grid-cols-12 lg:items-start">

              {/* 2. SIGNATURE ELEMENT: PHOTO WITH NUMBERED PINS (Left 5 Cols, Sticky) */}
              <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
                {previewUrl && (
                  <div className="overflow-hidden rounded-2xl border border-ink-border bg-surface p-2 shadow-sm">
                    <canvas ref={canvasRef} className="block h-auto w-full rounded-xl" />
                  </div>
                )}
                {/* Visual Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-border bg-surface px-4 py-2.5 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />{t("verdict.PASS")}</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-600" aria-hidden="true" />{t("verdict.POSSIBLE_VIOLATION")}</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-600" aria-hidden="true" />{t("verdict.NEEDS_HUMAN_CHECK")}</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-400 bg-slate-100" aria-hidden="true" />{t("verdict.NOT_APPLICABLE")}</span>
                </div>
              </div>

              {/* 3. SIGNATURE ELEMENT: PRINTED SHOP SLIP LEDGER (Right 7 Cols) */}
              <div className="lg:col-span-7">
                <div className="ledger-zigzag rounded-t-2xl border border-ink-border bg-surface p-6 sm:p-8 shadow-sm space-y-6">

                  {/* Ledger Header */}
                  <div className="border-b border-ink-border pb-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-brand-deep">
                        {t("results.ledgerTitle")}
                      </span>
                      {scanTimestamp && (
                        <span className="font-mono text-[11px] text-muted tabular-nums">
                          {scanTimestamp}
                        </span>
                      )}
                    </div>

                    {/* Source Line strictly based on ocr_source: rekognition or fixture */}
                    <div>
                      {result.ocr_source === "fixture" ? (
                        <div className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800">
                          {t("results.sourceFixture")}
                        </div>
                      ) : result.ocr_source === "rekognition" ? (
                        <p className="text-[11px] text-muted font-mono">
                          {t("results.sourceRekognition")}
                        </p>
                      ) : null}
                    </div>

                    {/* Persistent Sample Badge for sample scans */}
                    {isSample && (
                      <div className="inline-flex items-center gap-1.5 rounded-md bg-tint px-2.5 py-1 text-xs font-semibold text-on-tint">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{t("results.sampleBadge")}</span>
                      </div>
                    )}
                  </div>

                  {/* In Simple Words Box & Listen Control directly under header */}
                  <div className="rounded-xl border border-ink-border bg-sand/70 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wide text-brand-deep">{t("results.inSimpleWords")}</h4>
                      <button
                        type="button"
                        disabled={audioLoading}
                        onClick={handlePlayHindiAudio}
                        className="btn-primary inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none"
                      >
                        {audioLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Volume2 className="h-3 w-3" />}
                        {audioLoading ? t("results.loadingAudio") : isPlayingAudio ? t("results.pauseAudio") : t("results.listen")}
                      </button>
                    </div>
                    <p className="text-xs text-ink leading-relaxed">
                      {simpleExplanation ?? (language === "hi" ? result.summary_text_hi : result.summary_text_en)}
                    </p>
                    <p className="text-[10px] text-muted">{t("results.aiNote")}</p>
                    {audioError && <p className="text-xs text-rose-700" role="alert">{audioError}</p>}
                  </div>

                  {/* Ledger Rows */}
                  <div className="divide-y divide-ink-border border-y border-ink-border">
                    {result.findings.map((finding, idx) => {
                      const ruleMeta = RULES_BOOK_DATA.find(r => r.rule_id === finding.rule_id);
                      const isHovered = hoveredIndex === idx;
                      return (
                        <div
                          key={finding.rule_id}
                          onMouseEnter={() => setHoveredIndex(idx)}
                          onFocus={() => setHoveredIndex(idx)}
                          onMouseLeave={() => setHoveredIndex(null)}
                          onBlur={() => setHoveredIndex(null)}
                          className={`highlight-sync py-3.5 transition-colors ${isHovered ? "bg-sand/80 px-2 -mx-2 rounded-lg" : ""}`}
                        >
                          {/* Row Summary: Number, Name, Dotted Leader, Verdict */}
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-mono text-muted tabular-nums shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="font-semibold text-brand-deep truncate">
                              {t(`decl.${finding.declaration}`)}
                            </span>

                            {/* Dotted Leader Line */}
                            <div className="flex-1 border-b border-dotted border-ink-border mx-1" aria-hidden="true" />

                            {/* Verdict (Icon + Text) */}
                            <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold shrink-0 ${VERDICT_BADGE_CLASSES[finding.verdict]}`}>
                              <VerdictIcon verdict={finding.verdict} />
                              <span>{t(`verdict.${finding.verdict}`)}</span>
                            </span>
                          </div>

                          {/* Matched pack text */}
                          {finding.matched_text && (
                            <p className="mt-1.5 rounded border border-ink-border bg-surface px-2.5 py-1 font-mono text-[11px] text-ink truncate">
                              &ldquo;{finding.matched_text}&rdquo;
                            </p>
                          )}

                          <p className="mt-1 text-xs text-muted">
                            {findingReason(finding, language)}
                          </p>

                          {/* Expandable "Why this verdict?" Details */}
                          <div className="mt-1.5">
                            <Disclosure
                              id={`why-${finding.rule_id}`}
                              trigger={(open) => (
                                <>
                                  {t("results.whyVerdict")}
                                  <ChevronDown
                                    className="chevron h-3 w-3 ml-0.5"
                                    data-open={String(open)}
                                    aria-hidden="true"
                                  />
                                </>
                              )}
                            >
                              <div className="space-y-2 rounded-lg border border-ink-border bg-sand/70 p-3 text-xs text-ink">
                                <div>
                                  <div className="mb-1 flex justify-between text-[11px] text-muted">
                                    <span>{t("results.ocrConfidence")}</span>
                                    <span className="tabular-nums font-mono">{Math.round(finding.confidence * 100)}%</span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-border"
                                    role="progressbar"
                                    aria-valuenow={Math.round(finding.confidence * 100)}
                                    aria-valuemin={0}
                                    aria-valuemax={100}>
                                    <div className="h-full bg-primary transition-all duration-200" style={{ width: `${Math.round(finding.confidence * 100)}%` }} />
                                  </div>
                                </div>
                                {ruleMeta && <p>{ruleMeta.description}</p>}
                                <p className="text-[11px] text-muted tabular-nums">
                                  {t("results.citationLabel")}: {ruleMeta?.citation ?? "RULE_REF_TO_VERIFY"} &bull; v{finding.ruleset_version}, amended {finding.as_amended_to}, verified {finding.last_verified}
                                </p>
                                {!finding.rule_verified && (
                                  <div role="note" className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                                    {t("results.unverifiedAlert")}
                                  </div>
                                )}
                              </div>
                            </Disclosure>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                </div>
              </div>

            </div>

          </div>
        </section>
      )}

      {/* ── RULES BOOK ───────────────────────────────────── */}
      {activeView === "rules" && (
        <section key={viewKey} className="anim-enter flex-1 py-8">
          <div className="mx-auto max-w-[1120px] space-y-6 px-4 sm:px-6">
            <div className="rounded-xl border border-ink-border bg-surface p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-brand-deep">{t("nav.rules")}</h1>
                <p className="mt-1 text-xs text-muted">{t("rules.meta", { version: "3.1.0", amended: "2026-01-01", verified: "2026-11-28" })}</p>
              </div>
              <div>
                <label htmlFor="rule-filter" className="sr-only">{t("rules.filterLabel")}</label>
                <select id="rule-filter" value={ruleFilter} onChange={(e) => setRuleFilter(e.target.value)}
                  aria-label={t("rules.filterLabel")}
                  className="rounded-lg border border-ink-border bg-surface px-3 py-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                  <option value="ALL">{t("rules.filterAll")}</option>
                  {RULES_BOOK_DATA.map(r => <option key={r.rule_id} value={r.declaration}>{r.declaration}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              {filteredRules.map((rule) => {
                const isOpen = openRuleId === rule.rule_id;
                return (
                  <div key={rule.rule_id} className="rounded-xl border border-ink-border bg-surface shadow-sm">
                    <button type="button" aria-expanded={isOpen} aria-controls={`rule-${rule.rule_id}`}
                      onClick={() => setOpenRuleId(isOpen ? null : rule.rule_id)}
                      className="flex w-full items-center justify-between px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-xl">
                      <div>
                        <span className="text-[11px] font-mono text-muted">{rule.declaration}</span>
                        <h3 className="text-sm font-bold text-brand-deep">{rule.title}</h3>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${rule.verified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {rule.verified ? t("rules.verified") : t("rules.unverified")}
                        </span>
                        <ChevronDown className="chevron h-4 w-4 text-muted" data-open={String(isOpen)} aria-hidden="true" />
                      </div>
                    </button>
                    <div className="disclosure-body" data-open={String(isOpen)}>
                      <div id={`rule-${rule.rule_id}`} className="border-t border-ink-border px-5 py-4 text-xs text-ink space-y-2">
                        <p>{rule.description}</p>
                        <p><strong className="text-brand-deep">{t("rules.exemptions")}:</strong> {rule.exemptions}</p>
                        <p><strong className="text-brand-deep">{t("rules.citation")}:</strong> {rule.citation} &bull; <strong className="text-brand-deep">{t("rules.note")}:</strong> {rule.amendment_note}</p>
                        <a href={rule.source_url} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded">
                          {t("rules.source")} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border border-ink-border bg-surface p-6 shadow-sm">
              <h2 className="mb-4 text-base font-bold text-brand-deep">{t("rules.changelog")}</h2>
              <div className="border-l-2 border-ink-border pl-4 space-y-4">
                {CHANGELOG.map((item) => (
                  <div key={item.date} className="text-xs">
                    <p className="font-semibold text-brand-deep">{item.date}</p>
                    <p className="text-ink">{item.change}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── ABOUT ────────────────────────────────────────── */}
      {activeView === "about" && (
        <section key={viewKey} className="anim-enter flex-1 py-8">
          <div className="mx-auto max-w-[1120px] space-y-6 px-4 sm:px-6">
            <div className="rounded-xl border border-ink-border bg-surface p-6 shadow-sm space-y-3">
              <div className="flex items-center gap-2 font-bold text-base text-brand-deep">
                <Camera className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2>{t("about.howTitle")}</h2>
              </div>
              <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink">
                <li>{t("about.how1")}</li>
                <li>{t("about.how2")}</li>
                <li>{t("about.how3")}</li>
              </ol>
            </div>
            <div className="rounded-xl border border-ink-border bg-surface p-6 shadow-sm space-y-3">
              <div className="flex items-center gap-2 font-bold text-base text-brand-deep">
                <Info className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2>{t("about.cantTitle")}</h2>
              </div>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-ink">
                <li>{t("about.cant1")}</li>
                <li>{t("about.cant2")}</li>
                <li>{t("about.cant3")}</li>
              </ul>
            </div>
            <div className="rounded-xl border border-ink-border bg-surface p-6 shadow-sm space-y-3">
              <div className="flex items-center gap-2 font-bold text-base text-brand-deep">
                <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2>{t("about.privacyTitle")}</h2>
              </div>
              <p className="text-sm text-ink">{t("about.privacyDesc")}</p>
            </div>
          </div>
        </section>
      )}

      <footer className="mt-auto border-t border-ink-border bg-sand py-5 text-center text-xs text-muted">
        {t("footer.disclaimer")}
      </footer>
    </div>
  );
}
