import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  Shield,
  Upload,
} from "lucide-react";
import { cn } from "./lib/utils";
import type { AnalysisResult, HistoryResponse } from "./types";

type Tab = "analyze" | "history";

function RiskBadge({ classification }: { classification: AnalysisResult["classification"] }) {
  const style = {
    phishing: "bg-red-100 text-red-700 border-red-200",
    suspicious: "bg-amber-100 text-amber-700 border-amber-200",
    normal: "bg-emerald-100 text-emerald-700 border-emerald-200",
    unknown: "bg-gray-100 text-gray-600 border-gray-200",
  }[classification];
  const label = classification.toUpperCase();
  return (
    <span className={cn("px-2.5 py-0.5 text-xs font-semibold rounded-full border", style)}>
      {label}
    </span>
  );
}

function StatChip({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center gap-2 text-sm text-gray-600">
      <span className="font-semibold text-gray-800">{value}</span>
      <span className="text-gray-500">{label}</span>
    </div>
  );
}

function ResultCard({ result }: { result: AnalysisResult }) {
  const isDanger = result.classification === "phishing" || result.classification === "suspicious";
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h3 className="text-lg font-semibold text-gray-900 truncate">{result.fileName}</h3>
            <RiskBadge classification={result.classification} />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500">
            <StatChip label="Risk" value={`${result.riskScore}/100`} />
            <StatChip label="Confidence" value={`${Math.round(result.confidence)}%`} />
            <span>{new Date(result.uploadDate).toLocaleString()}</span>
          </div>
        </div>
        {isDanger ? (
          <AlertTriangle className="h-8 w-8 text-red-500" />
        ) : (
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
        )}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg bg-blue-50 p-4">
          <p className="text-sm font-semibold text-blue-900 mb-2">传统特征 (Traditional)</p>
          <ul className="list-disc list-inside space-y-1 text-sm text-blue-800">
            {result.features.traditional.length === 0 ? (
              <li className="italic text-blue-700">未检测到显著传统特征</li>
            ) : (
              result.features.traditional.map((item, idx) => <li key={idx}>{item}</li>)
            )}
          </ul>
        </div>
        <div className="rounded-lg bg-purple-50 p-4">
          <p className="text-sm font-semibold text-purple-900 mb-2">语义特征 (Semantic)</p>
          <ul className="list-disc list-inside space-y-1 text-sm text-purple-800">
            {result.features.semantic.length === 0 ? (
              <li className="italic text-purple-700">未检测到显著语义特征</li>
            ) : (
              result.features.semantic.map((item, idx) => <li key={idx}>{item}</li>)
            )}
          </ul>
        </div>
      </div>

      <div className="mt-4 rounded-lg bg-gray-50 p-4">
        <p className="text-sm font-semibold text-gray-900 mb-2">综合研判</p>
        <pre className="whitespace-pre-wrap text-sm text-gray-700">{result.deepseekAnalysis}</pre>
      </div>

      <div className="mt-4">
        <p className="text-sm font-semibold text-gray-900 mb-2">防御建议</p>
        <ul className="list-disc list-inside space-y-1 text-sm text-gray-700">
          {result.suggestions.map((s, idx) => (
            <li key={idx}>{s}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>("analyze");
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [results, setResults] = useState<AnalysisResult[]>([]);
  const [history, setHistory] = useState<AnalysisResult[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const busy = uploading || analyzing;

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    const emls = list.filter((f) => f.name.toLowerCase().endsWith(".eml"));
    setFiles(emls);
    setResults([]);
    setTab("analyze");
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const list = Array.from(e.dataTransfer.files || []);
    const emls = list.filter((f) => f.name.toLowerCase().endsWith(".eml"));
    setFiles(emls);
    setResults([]);
    setTab("analyze");
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
  };

  const startUploadAndAnalyze = async () => {
    if (files.length === 0 || busy) return;
    setUploading(true);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append("files", f));

      const uploadRes = await fetch("/api/upload", { method: "POST", body: fd });
      if (!uploadRes.ok) throw new Error("Upload failed");
      const uploadJson = await uploadRes.json();
      setUploading(false);
      setAnalyzing(true);

      const analyzeRes = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileIds: uploadJson.fileIds }),
      });
      if (!analyzeRes.ok) throw new Error("Analyze failed");
      const analyzeJson = await analyzeRes.json();
      setResults(analyzeJson.results || []);
    } catch (err) {
      console.error(err);
      alert("处理失败，请稍后重试。");
    } finally {
      setUploading(false);
      setAnalyzing(false);
    }
  };

  const fetchHistory = async () => {
    try {
      const res = await fetch("/api/history");
      if (!res.ok) throw new Error("History failed");
      const data = (await res.json()) as HistoryResponse;
      setHistory(data.history || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (tab === "history") {
      fetchHistory();
    }
  }, [tab]);

  const headerHint = useMemo(() => {
    if (busy) return uploading ? "上传中..." : "分析中...";
    if (files.length === 0) return "拖拽或点击选择 .eml 邮件文件";
    return `${files.length} 个文件待分析`;
  }, [busy, uploading, files.length]);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-blue-600 font-semibold">
              <Shield className="h-6 w-6" />
              LLM Phishing Detection
            </div>
            <h1 className="text-3xl font-bold text-gray-900 mt-1">钓鱼邮件检测系统</h1>
            <p className="text-gray-600 mt-1">
              上传邮件 → 特征提取 → 风险评分 → 历史留存。支持传统与语义特征融合。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              className={cn(
                "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium border",
                tab === "analyze"
                  ? "border-blue-200 bg-blue-50 text-blue-700"
                  : "border-transparent text-gray-600 hover:bg-gray-100",
              )}
              onClick={() => setTab("analyze")}
            >
              <Upload className="h-4 w-4" />
              分析
            </button>
            <button
              className={cn(
                "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium border",
                tab === "history"
                  ? "border-blue-200 bg-blue-50 text-blue-700"
                  : "border-transparent text-gray-600 hover:bg-gray-100",
              )}
              onClick={() => setTab("history")}
            >
              <History className="h-4 w-4" />
              历史
            </button>
          </div>
        </header>

        {tab === "analyze" && (
          <section className="space-y-6">
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                "border-2 border-dashed rounded-xl p-10 bg-white transition-colors",
                dragging ? "border-blue-500 bg-blue-50" : "border-gray-200",
              )}
            >
              <div className="flex flex-col items-center gap-3 text-center">
                <Upload className={cn("h-12 w-12", dragging ? "text-blue-500" : "text-gray-400")} />
                <p className="text-lg font-medium text-gray-800">{headerHint}</p>
                <p className="text-sm text-gray-500">仅支持 .eml，单文件 &lt;= 10MB</p>
                <div className="flex items-center gap-3 mt-2">
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="rounded-md bg-blue-600 px-4 py-2 text-white text-sm font-medium hover:bg-blue-700"
                    disabled={busy}
                  >
                    选择文件
                  </button>
                  <button
                    type="button"
                    onClick={startUploadAndAnalyze}
                    disabled={busy || files.length === 0}
                    className={cn(
                      "rounded-md px-4 py-2 text-sm font-semibold flex items-center gap-2",
                      busy || files.length === 0
                        ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                        : "bg-emerald-600 text-white hover:bg-emerald-700",
                    )}
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {busy ? (uploading ? "上传中..." : "分析中...") : "开始分析"}
                  </button>
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".eml"
                  multiple
                  className="hidden"
                  onChange={handleSelect}
                />
              </div>
            </div>

            {files.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <p className="text-sm font-semibold text-gray-800 mb-3">待分析文件</p>
                <div className="space-y-2">
                  {files.map((f, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700"
                    >
                      <FileText className="h-4 w-4 text-gray-500" />
                      <span className="truncate">{f.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {results.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-gray-900">分析结果</h2>
                <div className="space-y-4">
                  {results.map((r) => (
                    <ResultCard key={r.id} result={r} />
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {tab === "history" && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-gray-600" />
              <h2 className="text-xl font-semibold text-gray-900">历史记录</h2>
              <button
                onClick={fetchHistory}
                className="text-sm text-blue-600 hover:text-blue-700 ml-auto flex items-center gap-1"
              >
                <Loader2 className="h-4 w-4" />
                刷新
              </button>
            </div>
            {history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-gray-500">
                暂无历史记录
              </div>
            ) : (
              <div className="space-y-4">
                {history.map((r) => (
                  <ResultCard key={r.id} result={r} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
