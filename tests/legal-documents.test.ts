import { expect, test } from "vitest";
import { legalFileError, legalMimeType } from "../src/lib/legal-documents";
test("legal files accept PDF, Word and images", () => {
  for (const type of ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png"]) expect(legalFileError({ size: 1000, type })).toBeNull();
});
test("legal files accept allowed extensions when MIME type is empty", () => {
  expect(legalFileError({ size: 1000, type: "", name: "LABANYA ENCLAVE FLAT OWNERS (1).pdf" })).toBeNull();
  expect(legalFileError({ size: 1000, type: "", name: "bye-laws.DOCX" })).toBeNull();
  expect(legalMimeType({ type: "", name: "notice.pdf" })).toBe("application/pdf");
  expect(legalMimeType({ type: "", name: "scan.jpg" })).toBe("image/jpeg");
});
test("legal files are limited to 10 MB", () => {
  expect(legalFileError({ size: 10485760, type: "application/pdf" })).toBeNull();
  expect(legalFileError({ size: 10485761, type: "application/pdf" })).not.toBeNull();
});
test("empty files and unsupported formats are rejected", () => {
  expect(legalFileError({ size: 0, type: "application/pdf" })).not.toBeNull();
  expect(legalFileError({ size: 100, type: "text/html" })).not.toBeNull();
  expect(legalFileError({ size: 100, type: "", name: "script.exe" })).not.toBeNull();
});