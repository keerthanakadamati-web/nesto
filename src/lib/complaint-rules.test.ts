import { describe, expect, it } from "vitest";
import { canUploadResolutionPhoto, isSupportedRawPhoto, maxComplaintPhotoBytes, maxRawComplaintPhotoBytes, resolutionPhotoPrefix, validateComplaintPhoto } from "./complaint-rules";

describe("complaint resolution photo rules", () => {
  it("allows resolution photo upload for committee roles on Resolved complaints", () => {
    expect(canUploadResolutionPhoto("president", "Resolved")).toBe(true);
    expect(canUploadResolutionPhoto("secretary", "Resolved")).toBe(true);
    expect(canUploadResolutionPhoto("treasurer", "Resolved")).toBe(true);
    expect(canUploadResolutionPhoto("admin", "Resolved")).toBe(true);
    expect(canUploadResolutionPhoto("president", "In Progress")).toBe(false);
    expect(canUploadResolutionPhoto("resident", "Resolved")).toBe(false);
    expect(canUploadResolutionPhoto(null, "Resolved")).toBe(false);
  });

  it("validates allowed photo formats and 5 MB limit", () => {
    expect(validateComplaintPhoto({ type: "image/jpeg", size: 1024 })).toBe(true);
    expect(validateComplaintPhoto({ type: "image/png", size: maxComplaintPhotoBytes })).toBe(true);
    expect(validateComplaintPhoto({ type: "image/webp", size: 500 })).toBe(true);
    expect(validateComplaintPhoto({ type: "application/pdf", size: 500 })).toBe(false);
    expect(validateComplaintPhoto({ type: "image/jpeg", size: maxComplaintPhotoBytes + 1 })).toBe(false);
    expect(validateComplaintPhoto({ type: "image/jpeg", size: 0 })).toBe(false);
  });

  it("accepts raw mobile camera photos up to 25 MB before compression", () => {
    expect(isSupportedRawPhoto({ type: "image/jpeg", size: 12 * 1024 * 1024 })).toBe(true);
    expect(isSupportedRawPhoto({ type: "image/heic", size: 4 * 1024 * 1024 })).toBe(true);
    expect(isSupportedRawPhoto({ type: "", size: 6 * 1024 * 1024, name: "IMG_1234.JPG" })).toBe(true);
    expect(isSupportedRawPhoto({ type: "application/pdf", size: 500, name: "doc.pdf" })).toBe(false);
    expect(isSupportedRawPhoto({ type: "image/jpeg", size: maxRawComplaintPhotoBytes + 1 })).toBe(false);
    expect(isSupportedRawPhoto({ type: "image/jpeg", size: 0 })).toBe(false);
  });

  it("stores resolution photos under the complaint resolution folder", () => {
    expect(resolutionPhotoPrefix("abc-123")).toBe("abc-123/resolution");
  });
});