import { useEffect, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { Modal, Notice } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { rupees, shortDate } from "@/lib/format";
import { loadPaymentProof, proofDownloadName } from "@/lib/payment-submission";
import { loadDocumentBlob } from "@/components/document-preview-modal";

export type PaymentProofTarget = {
  paymentId: string;
  flatId: string;
  paidOn: string;
  flatNumber?: string;
  amount?: number;
  reference?: string | null;
};

export function PaymentProofModal({ target, onClose }: { target: PaymentProofTarget | null; onClose: () => void }) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "missing" }
    | { kind: "error"; message: string }
    | { kind: "ready"; url: string; blob?: Blob; fileName: string; canShare: boolean }
  >({ kind: "loading" });
  const [shareNote, setShareNote] = useState("");

  useEffect(() => {
    if (!target) return;
    let active = true;
    setState({ kind: "loading" });
    setShareNote("");
    (async () => {
      const res = await loadPaymentProof(target.flatId, target.paidOn, target.paymentId);
      if (!active) return;
      if (res.status === "missing") { setState({ kind: "missing" }); return; }
      if (res.status === "error") { setState({ kind: "error", message: res.message }); return; }
      const fileName = proofDownloadName(target.flatNumber, target.paidOn, res.ext);
      let blob = res.blob;
      let canShare = false;
      if (!blob) {
        try {
          blob = await loadDocumentBlob(res.url);
        } catch {
          // Fall back to direct URL if proxy fetch fails.
        }
      }
      if (!active) return;
      let displayUrl = res.url;
      if (blob) {
        displayUrl = URL.createObjectURL(blob);
        const shareFile = new File([blob], fileName, { type: blob.type || "image/jpeg" });
        canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [shareFile] });
      }
      setState({ kind: "ready", url: displayUrl, ...(blob ? { blob } : {}), fileName, canShare });
    })();
    return () => {
      active = false;
    };
  }, [target]);

  if (!target) return null;

  function saveToPhone() {
    if (state.kind !== "ready") return;
    const a = document.createElement("a");
    a.href = state.blob ? URL.createObjectURL(state.blob) : state.url;
    a.download = state.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function shareProof() {
    if (state.kind !== "ready" || !state.blob) return;
    setShareNote("");
    try {
      const file = new File([state.blob], state.fileName, { type: state.blob.type || "image/jpeg" });
      await navigator.share({ files: [file], title: state.fileName });
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setShareNote("Could not open share menu. Tap Save to phone instead.");
    }
  }

  const summary = [
    target.flatNumber ? `Flat ${target.flatNumber}` : null,
    shortDate(target.paidOn),
    target.amount !== undefined ? rupees(target.amount) : null,
    target.reference ? `Ref ${target.reference}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <Modal title="Payment screenshot" onClose={onClose}>
      {summary && <p className="text-sm text-muted-foreground">{summary}</p>}
      {state.kind === "loading" && <p className="mt-4 py-8 text-center text-sm text-muted-foreground">Loading payment screenshot…</p>}
      {state.kind === "missing" && <div className="mt-4"><Notice tone="error">No screenshot attached to this payment.</Notice></div>}
      {state.kind === "error" && <div className="mt-4"><Notice tone="error">{state.message}</Notice></div>}
      {state.kind === "ready" && (
        <div className="mt-4 space-y-4">
          <div className="overflow-hidden rounded-xl bg-muted/40 p-2 ring-1 ring-border">
            <img src={state.url} alt="Payment proof screenshot" className="mx-auto max-h-[60vh] w-auto max-w-full rounded-lg object-contain" />
          </div>
          {shareNote && <Notice tone="error">{shareNote}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={saveToPhone}><Download className="h-4 w-4" />Save to phone</Button>
            {state.canShare && <Button type="button" variant="outline" onClick={shareProof}><Share2 className="h-4 w-4" />Share / Save to Drive</Button>}
          </div>
        </div>
      )}
    </Modal>
  );
}