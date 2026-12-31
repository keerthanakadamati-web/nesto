import { z } from "zod";

export const complaintStatuses = ["Submitted", "Under Review", "Assigned", "In Progress", "Awaiting Approval", "Resolved", "Reopened"] as const;
export const complaintCategories = ["Maintenance & Repairs", "Water", "Electricity", "Cleanliness", "Security", "Other"] as const;
export const complaintPriorities = ["Normal", "High", "Urgent"] as const;
export const allowedComplaintPhotoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxComplaintPhotoBytes = 5 * 1024 * 1024;
export const maxRawComplaintPhotoBytes = 25 * 1024 * 1024;
const IMAGE_NAME_RE = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;
export const complaintInput = z.object({ flatId: z.string().trim().min(1), title: z.string().trim().min(1).max(200), description: z.string().trim().min(1).max(10000), category: z.enum(complaintCategories), requestId: z.string().trim().min(1) });

export const COMPLAINT_QUICK_CHIPS: Record<(typeof complaintCategories)[number], readonly string[]> = {
  Water: ["Pipe leaking", "Low water pressure", "Tap / flush issue", "Drain blocked"],
  Electricity: ["Power outage", "Lift not working", "Corridor light out", "Generator issue"],
  "Maintenance & Repairs": ["Door / gate lock issue", "Wall seepage / dampness", "Intercom / bell issue", "Common area repair"],
  Cleanliness: ["Garbage not collected", "Staircase cleaning needed", "Parking sweeping needed", "Pest / mosquito issue"],
  Security: ["Gate / CCTV issue", "Parking blockage", "Visitor entry concern", "Night guard alert"],
  Other: ["Noise disturbance", "Pet / stray concern", "Garden / terrace issue", "General society help"],
};

export const COMMITTEE_QUICK_UPDATES = [
  "Technician assigned and visiting today",
  "Inspection done, work in progress",
  "Waiting for spare part",
  "Work completed and tested",
] as const;

/** Maps technical complaint statuses to a simple 3-step visual progress tracker for residents. */
export function complaintProgressStep(status: string): {
  step: 1 | 2 | 3;
  reopened: boolean;
  label: string;
} {
  if (status === "Resolved") return { step: 3, reopened: false, label: "Fixed" };
  if (status === "Reopened") return { step: 2, reopened: true, label: "Reopened · Working again" };
  if (status === "Assigned" || status === "In Progress" || status === "Awaiting Approval" || status === "Under Review") {
    return { step: 2, reopened: false, label: "In Progress" };
  }
  return { step: 1, reopened: false, label: "Raised" };
}

/**
 * Allows elders to raise a complaint easily using Category + (Text OR Voice Note OR Photo)
 * without forcing manual typing when a voice note or photo is attached.
 */
export function resolveEasyComplaintSubmission(input: {
  flatId: string;
  title: string;
  description: string;
  voiceTranscript?: string;
  category: (typeof complaintCategories)[number];
  requestId: string;
  hasVoice: boolean;
  hasPhoto: boolean;
}): { ok: true; flatId: string; title: string; description: string; category: (typeof complaintCategories)[number]; requestId: string } | { ok: false; error: string } {
  const flatId = input.flatId.trim();
  if (!flatId) return { ok: false, error: "Please select your flat number." };

  const rawTitle = input.title.trim();
  const rawDesc = input.description.trim();
  const transcript = (input.voiceTranscript ?? "").trim();

  if (!rawTitle && !rawDesc && !transcript && !input.hasVoice && !input.hasPhoto) {
    return { ok: false, error: "Tap a problem option, record a voice note, add a photo, or write a short note." };
  }

  const finalTitle = (rawTitle || `${input.category} issue`).slice(0, 200);
  const finalDesc = (
    rawDesc ||
    transcript ||
    (input.hasVoice && input.hasPhoto
      ? `${finalTitle} (voice note and photo attached)`
      : input.hasVoice
        ? `${finalTitle} (voice note attached)`
        : input.hasPhoto
          ? `${finalTitle} (photo attached)`
          : finalTitle)
  ).slice(0, 10000);

  const parsed = complaintInput.safeParse({
    flatId,
    title: finalTitle,
    description: finalDesc,
    category: input.category,
    requestId: input.requestId,
  });
  if (!parsed.success) {
    return { ok: false, error: "Please check your flat and complaint details." };
  }
  return { ok: true, ...parsed.data };
}
export function isOverdue(complaint: { due_on: string | null; status: string }, today: string) {
  return complaint.due_on !== null && complaint.due_on < today && complaint.status !== "Resolved";
}
export function complaintMatches(complaint: { status: string; category: string; priority: string; flat_id: string; submitted_at: string }, filters: { status: string; category: string; priority: string; flat: string; date: string }) {
  return (!filters.status || complaint.status === filters.status) && (!filters.category || complaint.category === filters.category) && (!filters.priority || complaint.priority === filters.priority) && (!filters.flat || complaint.flat_id === filters.flat) && (!filters.date || complaint.submitted_at.slice(0, 10) === filters.date);
}
export function validateComplaintPhoto(file: { type: string; size: number }) {
  return (allowedComplaintPhotoTypes as readonly string[]).includes(file.type) && file.size > 0 && file.size <= maxComplaintPhotoBytes;
}
/** Accepts raw phone camera/gallery photos (larger files or HEIC/empty MIME) before client-side optimization. */
export function isSupportedRawPhoto(file: { type: string; size: number; name?: string }) {
  if (file.size <= 0 || file.size > maxRawComplaintPhotoBytes) return false;
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return !type && typeof file.name === "string" && IMAGE_NAME_RE.test(file.name);
}
export function resolutionPhotoPrefix(complaintId: string) {
  return `${complaintId}/resolution`;
}
export function canUploadResolutionPhoto(role: string | null | undefined, status: string) {
  return (role === "president" || role === "secretary" || role === "treasurer" || role === "admin") && status === "Resolved";
}