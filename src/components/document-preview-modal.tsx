import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Modal, Notice } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { fetchStoredDocument } from "@/lib/documents.functions";

export async function loadDocumentBlob(url: string): Promise<Blob> {
  if (url.startsWith("blob:") || url.startsWith("data:") || url.startsWith("/")) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("fetch failed");
    return await res.blob();
  }
  const { base64, contentType } = await fetchStoredDocument({ data: { url } });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: contentType });
}

export function DocumentPreviewModal({
  file,
  onClose,
}: {
  file: { title: string; url: string; fileName?: string; mimeType?: string } | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfPages, setPdfPages] = useState<string[] | null>(null);
  const [isImage, setIsImage] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) {
      setBlobUrl(null);
      setPdfPages(null);
      setIsImage(false);
      setError("");
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError("");
    setPdfPages(null);
    setBlobUrl(null);

    (async () => {
      try {
        const blob = await loadDocumentBlob(file.url);
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);

        const name = file.fileName || file.title;
        const header = new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer());
        const looksPdf =
          file.mimeType === "application/pdf" ||
          blob.type === "application/pdf" ||
          /\.pdf(\?|$)/i.test(name) ||
          /\.pdf(\?|$)/i.test(file.url) ||
          header === "%PDF-";
        const looksImage =
          !looksPdf &&
          (file.mimeType?.startsWith("image/") ||
            blob.type.startsWith("image/") ||
            /\.(png|jpe?g|webp|gif)(\?|$)/i.test(name) ||
            /\.(png|jpe?g|webp|gif)(\?|$)/i.test(file.url));

        setIsImage(Boolean(looksImage));

        if (looksPdf) {
          const pdfjs = await import("pdfjs-dist");
          const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
          pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const pdf = await pdfjs.getDocument({ data: bytes }).promise;
          const rendered: string[] = [];
          for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
            if (!active) return;
            const page = await pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale: 1.75 });
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext("2d");
            if (ctx) {
              await page.render({ canvas, canvasContext: ctx, viewport }).promise;
              rendered.push(canvas.toDataURL("image/png"));
            }
          }
          if (active) setPdfPages(rendered);
        }
      } catch {
        if (active) setError("Could not load this document. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (!file) return null;
  const name = file.fileName || file.title;

  return (
    <Modal title={file.title} onClose={onClose}>
      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading document…</p>
      ) : error ? (
        <div className="space-y-4">
          <Notice tone="error">{error}</Notice>
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {isImage && blobUrl ? (
            <img src={blobUrl} alt={file.title} className="max-h-[65vh] w-full rounded-lg border border-border object-contain" />
          ) : pdfPages && pdfPages.length > 0 ? (
            <div className="max-h-[65vh] space-y-3 overflow-y-auto rounded-lg bg-muted/40 p-2">
              <p className="text-center text-xs text-muted-foreground">
                {pdfPages.length} {pdfPages.length === 1 ? "page" : "pages"}
              </p>
              {pdfPages.map((src, idx) => (
                <div key={idx} className="space-y-1">
                  <img
                    src={src}
                    alt={`${file.title} — Page ${idx + 1}`}
                    className="w-full rounded-md border border-border bg-white shadow-sm"
                  />
                  {pdfPages.length > 1 && (
                    <p className="text-center text-[11px] text-muted-foreground">
                      Page {idx + 1} of {pdfPages.length}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Preview is not available for this file type. Use Download below to open it.
            </p>
          )}
          <div className="flex justify-end gap-2">
            {blobUrl && (
              <a href={blobUrl} download={name}>
                <Button variant="outline">
                  <Download className="h-4 w-4" />
                  Download
                </Button>
              </a>
            )}
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
