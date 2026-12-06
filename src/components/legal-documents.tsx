import { useState } from "react";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { addDoc } from "firebase/firestore";
import { FileLock2, Upload, Eye, Download, FileText, LockKeyhole } from "lucide-react";
import { PrimaryButton, QuietButton, Field, Notice } from "@/components/app-ui";
import { DocumentPreviewModal, loadDocumentBlob } from "@/components/document-preview-modal";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { isCommittee } from "@/lib/permissions";
import { loadSocietyDocs, societyCol } from "@/lib/society-db";
import { legalFileError, legalMimeType } from "@/lib/legal-documents";
import { shortDate } from "@/lib/format";

type LegalDoc = {
  id: string;
  title: string;
  file_name: string;
  file_path: string;
  file_size: number;
  mime_type: string;
  created_at: string;
};

async function fetchLegalDocuments() {
  const user = await getFirebaseUser();
  if (!user) return { canView: false, canUpload: false, societyId: null as string | null, documents: [] as LegalDoc[] };
  const { role, societyId } = await fetchUserRole(user.uid);
  const canView = isCommittee(role);
  const canUpload = role === "president" || role === "admin";
  if (!canView) return { canView: false, canUpload: false, societyId, documents: [] as LegalDoc[] };
  const docs = await loadSocietyDocs("legal_documents", societyId);
  const documents: LegalDoc[] = docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data["title"] ?? ""),
        file_name: String(data["file_name"] ?? ""),
        file_path: String(data["file_path"] ?? ""),
        file_size: Number(data["file_size"] ?? 0),
        mime_type: String(data["mime_type"] ?? "application/pdf"),
        created_at: String(data["created_at"] ?? ""),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { canView, canUpload, societyId: societyId ?? "s1", documents };
}

export const legalDocumentsQuery = queryOptions({ queryKey: ["legal-documents"], queryFn: fetchLegalDocuments });

export function LegalDocuments() {
  const { societyId } = useSessionRole();
  const { data } = useSuspenseQuery({
    ...legalDocumentsQuery,
    queryKey: ["legal-documents", societyId ?? "none"],
  });
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<{ title: string; url: string; fileName?: string; mimeType?: string } | null>(null);
  const [success, setSuccess] = useState("");
  if (!data.canView) return null;

  async function upload(event: React.FormEvent) {
    event.preventDefault(); setMessage(""); setSuccess("");
    if (!file || !title.trim()) return setMessage("Enter a title and choose a file.");
    const validation = legalFileError(file);
    if (validation) return setMessage(validation);
    setBusy(true);
    try {
      const latest = await fetchLegalDocuments();
      const user = await getFirebaseUser();
      if (!user || !latest.canUpload || !latest.societyId) throw new Error("Only your President can upload legal documents.");
      const { getDownloadURL, getStorage, ref, uploadBytes } = await import("firebase/storage");
      const contentType = legalMimeType(file);
      const path = `societies/${latest.societyId}/legal-documents/${user.uid}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const storageRef = ref(getStorage(), path);
      await uploadBytes(storageRef, file, { contentType });
      const url = await getDownloadURL(storageRef);
      await addDoc(societyCol("legal_documents", latest.societyId), {
        society_id: latest.societyId,
        title: title.trim(),
        file_name: file.name,
        file_path: url,
        storage_path: path,
        file_size: file.size,
        mime_type: contentType,
        uploaded_by: user.uid,
        created_at: new Date().toISOString(),
      });
      setOpen(false); setFile(null); setTitle(""); setSuccess("Legal document saved.");
      await queryClient.invalidateQueries({ queryKey: ["legal-documents"] });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the document.");
    } finally { setBusy(false); }
  }

  async function view(d: LegalDoc) {
    setMessage("");
    if (d.file_path.startsWith("http")) setPreview({ title: d.title, url: d.file_path, fileName: d.file_name, mimeType: d.mime_type });
    else setMessage("Could not open this document.");
  }

  async function download(d: LegalDoc) {
    setBusy(true); setMessage("");
    try {
      if (!d.file_path.startsWith("http")) throw new Error("Could not download this document.");
      const blob = await loadDocumentBlob(d.file_path);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = d.file_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not download this document."); }
    finally { setBusy(false); }
  }

  return <section className="mt-10 border-t border-border pt-8">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-3 text-primary"><FileLock2 aria-hidden="true" className="h-6 w-6" /></span><div><h2 className="text-xl font-semibold">Legal Documents</h2><p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground"><LockKeyhole className="h-3 w-3" />Private committee records</p></div></div>
      {data.canUpload && <PrimaryButton onClick={() => { setOpen(true); setMessage(""); }}><Upload className="mr-2 h-4 w-4" />Upload legal document</PrimaryButton>}
    </div>
    <div className="mt-4"><Notice tone="error">{message}</Notice><Notice tone="ok">{success}</Notice></div>
    {data.documents.length === 0 ? <p className="py-8 text-muted-foreground">No legal documents saved yet.</p> : <div className="mt-4 divide-y divide-border">{data.documents.map(doc => <article key={doc.id} className="flex flex-wrap items-center justify-between gap-4 py-5"><div className="flex min-w-0 flex-1 items-start gap-3"><FileText className="mt-1 h-5 w-5 shrink-0 text-primary" /><div className="min-w-0"><h3 className="break-words font-semibold">{doc.title}</h3><p className="break-all text-sm text-muted-foreground">{doc.file_name}</p><p className="mt-1 text-xs text-muted-foreground">{(doc.file_size / 1024 / 1024).toFixed(2)} MB · {shortDate(doc.created_at)}</p></div></div><div className="flex gap-2"><QuietButton disabled={busy} onClick={() => view(doc)}><Eye className="mr-2 h-4 w-4" />View</QuietButton><QuietButton disabled={busy} onClick={() => download(doc)}><Download className="mr-2 h-4 w-4" />Download</QuietButton></div></article>)}</div>}
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}><DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg"><DialogHeader><DialogTitle>Upload legal document</DialogTitle><DialogDescription>Private committee records</DialogDescription></DialogHeader><form onSubmit={upload} className="space-y-4"><Field label="Document title" value={title} maxLength={150} required onChange={e => setTitle(e.target.value)} /><Field label="Choose document" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" required hint="PDF, Word, JPG or PNG · Up to 10 MB" onChange={e => setFile(e.target.files?.[0] ?? null)} /><Notice tone="error">{message}</Notice><PrimaryButton type="submit" disabled={busy}><Upload className="mr-2 h-4 w-4" />{busy ? "Saving…" : "Save legal document"}</PrimaryButton></form></DialogContent></Dialog>
    <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
  </section>;
}