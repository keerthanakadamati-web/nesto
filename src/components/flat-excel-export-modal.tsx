import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Modal, PrimaryButton, QuietButton } from "@/components/app-ui";
import {
  buildFlatExportTable,
  FLAT_EXPORT_COLUMNS,
  FLAT_EXPORT_PRESETS,
  summarizeSocietyMembers,
  type FlatExportColumnKey,
  type FlatExportRecord,
} from "@/lib/flat-excel-export";

export function FlatExcelExportModal({
  title = "Download Excel",
  fileName,
  sheetName = "Flats",
  rows,
  includeSubmissionMeta = false,
  onClose,
}: {
  title?: string;
  fileName: string;
  sheetName?: string;
  rows: FlatExportRecord[];
  includeSubmissionMeta?: boolean;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"all" | "columns">("all");
  const [selected, setSelected] = useState<FlatExportColumnKey[]>(["occupancy", "members_count"]);
  const [busy, setBusy] = useState(false);

  const summary = useMemo(() => summarizeSocietyMembers(rows), [rows]);
  const selectableColumns = useMemo(
    () =>
      FLAT_EXPORT_COLUMNS.filter(
        (c) => !c.locked && (includeSubmissionMeta || !c.submissionOnly),
      ),
    [includeSubmissionMeta],
  );

  function toggleColumn(key: FlatExportColumnKey) {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleDownload() {
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const table = buildFlatExportTable(rows, {
        mode,
        selectedColumns: selected,
        includeSubmissionMeta,
      });
      const ws = XLSX.utils.aoa_to_sheet(table.aoaRows);
      ws["!cols"] = table.headers.map((h, i) => {
        const maxLen = Math.max(
          h.length,
          ...table.aoaRows.map((r) => String(r[i] ?? "").length),
        );
        return { wch: Math.min(36, Math.max(12, maxLen + 2)) };
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      XLSX.writeFile(wb, fileName);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-slate-700">
          <p className="font-bold text-[#13234a]">
            {summary.flatCount} {summary.flatCount === 1 ? "flat" : "flats"} · Total members in society:{" "}
            <span className="text-sky-800">{summary.totalMembers}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Family member count recorded in {summary.recordedFlatsCount} of {summary.flatCount} flats.
          </p>
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            Choose download format
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("all")}
              className={`rounded-2xl border px-3 py-2.5 text-left text-xs transition ${
                mode === "all"
                  ? "border-[#13234a] bg-[#13234a] text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="block font-bold">Whole file</span>
              <span className={`mt-0.5 block text-[11px] ${mode === "all" ? "text-sky-200" : "text-slate-500"}`}>
                All columns + Family members
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMode("columns")}
              className={`rounded-2xl border px-3 py-2.5 text-left text-xs transition ${
                mode === "columns"
                  ? "border-[#13234a] bg-[#13234a] text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="block font-bold">Selected columns</span>
              <span className={`mt-0.5 block text-[11px] ${mode === "columns" ? "text-sky-200" : "text-slate-500"}`}>
                Flat &amp; Owner + picked fields
              </span>
            </button>
          </div>
        </div>

        {mode === "columns" ? (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-600">Always included:</span>
                <span className="rounded-md bg-[#13234a] px-2 py-0.5 font-bold text-white">Flat</span>
                <span className="rounded-md bg-[#13234a] px-2 py-0.5 font-bold text-white">Owner</span>
              </div>
              <div className="flex gap-2">
                <QuietButton
                  type="button"
                  onClick={() => setSelected(selectableColumns.map((c) => c.key))}
                  className="px-2 py-1 text-xs"
                >
                  Select all
                </QuietButton>
                <QuietButton
                  type="button"
                  onClick={() => setSelected([])}
                  className="px-2 py-1 text-xs"
                >
                  Clear
                </QuietButton>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Quick picks</p>
              <div className="flex flex-wrap gap-1.5">
                {FLAT_EXPORT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelected([...preset.columns])}
                    className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#13234a] hover:bg-sky-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {selectableColumns.map((col) => {
                const checked = selected.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      checked
                        ? "border-sky-300 bg-white text-[#13234a]"
                        : "border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleColumn(col.key)}
                      className="size-4 rounded border-slate-300"
                    />
                    <span className="truncate">{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        <PrimaryButton
          type="button"
          className="w-full"
          disabled={busy || rows.length === 0}
          onClick={() => void handleDownload()}
        >
          <Download className="size-4" />
          {busy
            ? "Preparing Excel…"
            : mode === "all"
              ? "Download whole Excel (.xlsx)"
              : `Download (${2 + selected.length} columns)`}
        </PrimaryButton>
      </div>
    </Modal>
  );
}
