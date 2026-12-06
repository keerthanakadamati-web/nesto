export const LEGAL_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const LEGAL_DOCUMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const EXT_TO_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function legalMimeType(file: { type?: string; name?: string }) {
  if (file.type && LEGAL_DOCUMENT_TYPES.includes(file.type)) return file.type;
  const ext = file.name?.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] || file.type || "application/octet-stream";
}

export function legalFileError(file: { size: number; type: string; name?: string }) {
  if (file.size <= 0) return "Choose a file that is not empty.";
  if (file.size > LEGAL_DOCUMENT_MAX_BYTES) return "Maximum file size is 10 MB.";
  const hasAllowedType = file.type ? LEGAL_DOCUMENT_TYPES.includes(file.type) : /\.(pdf|docx?|jpe?g|png)$/i.test(file.name ?? "");
  if (!hasAllowedType) return "Choose a PDF, Word document, JPG or PNG.";
  return null;
}