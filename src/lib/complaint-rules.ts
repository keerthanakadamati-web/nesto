import { z } from "zod";

export const complaintStatuses = ["Submitted", "Under Review", "Assigned", "In Progress", "Awaiting Approval", "Resolved", "Reopened"] as const;
export const complaintCategories = ["Maintenance & Repairs", "Water", "Electricity", "Cleanliness", "Security", "Other"] as const;
export const complaintPriorities = ["Normal", "High", "Urgent"] as const;
export const allowedComplaintPhotoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxComplaintPhotoBytes = 5 * 1024 * 1024;
export const maxRawComplaintPhotoBytes = 25 * 1024 * 1024;
const IMAGE_NAME_RE = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;
export const complaintInput = z.object({ flatId: z.string().trim().min(1), title: z.string().trim().min(1).max(200), description: z.string().trim().min(1).max(10000), category: z.enum(complaintCategories), requestId: z.string().trim().min(1) });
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