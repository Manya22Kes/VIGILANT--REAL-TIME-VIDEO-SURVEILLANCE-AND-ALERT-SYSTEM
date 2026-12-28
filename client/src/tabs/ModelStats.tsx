import { useEffect, useState, type CSSProperties } from "react";
import { api, type Stats } from "../lib/api";
import CircuitBackdrop from "../components/CircuitBackdrop";
import { MODEL_METRICS, MODEL_VALIDATION_NOTE, BASELINE_METRICS } from "../lib/modelMetrics";

const delay = (seconds: number) => ({ "--d": `${seconds}s` }) as CSSProperties;

// A thin rule separates the numbers: between the two columns on phones, between all four from `sm` up.
function StatRow({ stats, start }: { stats: Array<[label: string, value: string]>; start: number }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-6">
      {stats.map(([label, value], i) => (
        <div
          key={label}
          className={`relative py-2 ${i % 2 ? "stat-rule pl-5" : i ? "sm:stat-rule sm:pl-5" : ""}`}
          style={delay(start + i * 0.08)}
        >
          <div className="rise-in">
            <div className="text-[28px] leading-none text-[#f5f8f9] mb-3">{value}</div>
            <div className="text-[13px] tracking-wide text-[#7c9098]">{label}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ModelStats() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => api.stats().then((s) => !cancelled && setStats(s)).catch(() => {});
    load();
    const id = setInterval(load, 8000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const count = (n: number | undefined) => (n === undefined ? "—" : String(n));

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-[#050608] font-mono text-[#93a2a8]">
      <CircuitBackdrop className="inset-0 opacity-30 mask-b-from-30% mask-b-to-90% lg:left-[max(50%,760px)] lg:opacity-100 lg:mask-b-from-100% lg:mask-l-from-55% lg:mask-l-to-100%" />

      <div className="absolute inset-0 overflow-auto scheme-dark px-5 py-8 md:px-[60px] md:py-14">
        <div className="max-w-[680px]">
          <div className="rise-in text-sm tracking-wide text-[#4de8f5] mb-5">
            <span style={{ color: "#2f5a62" }}>—— </span>live intelligence
          </div>
          <h1
            className="text-[clamp(32px,10vw,68px)] text-[#f5f8f9] mb-12 md:mb-16"
            style={{ fontFamily: "Arial, sans-serif", fontWeight: 800, lineHeight: 1.02, letterSpacing: "-0.02em" }}
          >
            <span className="block line-up" style={delay(0.15)}><span>THE MESH</span></span>
            <span className="block line-up" style={delay(0.24)}><span>NEVER SLEEPS.</span></span>
          </h1>

          <h2 className="text-sm tracking-wide text-[#4de8f5] mb-4">live alert breakdown</h2>
          <div className="mb-14">
            <StatRow
              start={0.45}
              stats={[
                ["total alerts", count(stats?.total)],
                ["low", count(stats?.bySeverity.LOW)],
                ["medium", count(stats?.bySeverity.MEDIUM)],
                ["high", count(stats?.bySeverity.HIGH)],
              ]}
            />
          </div>

          <h2 className="text-sm tracking-wide text-[#4de8f5] mb-4">trained model — yolov8s, 50 epochs</h2>
          <StatRow
            start={0.6}
            stats={[
              ["mAP50", MODEL_METRICS.map50],
              ["mAP50-95", MODEL_METRICS.map50_95],
              ["precision", MODEL_METRICS.precision],
              ["recall", MODEL_METRICS.recall],
            ]}
          />
          <p className="text-xs leading-relaxed text-[#7c9098] max-w-md mt-4 mb-14">{MODEL_VALIDATION_NOTE}</p>

          <h2 className="text-sm tracking-wide text-[#4de8f5] mb-4">baseline — generic pretrained yolov8n, no fine-tuning</h2>
          <StatRow
            start={0.75}
            stats={[
              ["mAP50", BASELINE_METRICS.map50],
              ["mAP50-95", BASELINE_METRICS.map50_95],
              ["precision", BASELINE_METRICS.precision],
              ["recall", BASELINE_METRICS.recall],
            ]}
          />
          <p className="text-xs leading-relaxed text-[#7c9098] max-w-md mt-4">
            Evaluated by the same ML pipeline. The baseline is a smaller model (n) than the trained one (s), so this compares the full recipe, not fine-tuning alone.
          </p>
        </div>
      </div>
    </div>
  );
}
