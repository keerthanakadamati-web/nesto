import { addDoc, collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { monthName, rupees } from "@/lib/format";
import { roleLabel, type Role } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { belongsToSociety } from "@/lib/society-scope";

export type ResidentMessage = {
  id: string;
  society_id: string | null;
  flat_id: string;
  flat_number: string;
  recipient_user_id: string;
  month: string;
  amount: number;
  title: string;
  body: string;
  sent_by_uid: string;
  sent_by_name: string;
  sent_by_role: Role | null;
  sent_at: string;
  read_at: string | null;
};

function mapMessage(id: string, data: Record<string, unknown>): ResidentMessage {
  return {
    id,
    society_id: typeof data["society_id"] === "string" ? data["society_id"] : null,
    flat_id: String(data["flat_id"] ?? ""),
    flat_number: String(data["flat_number"] ?? ""),
    recipient_user_id: String(data["recipient_user_id"] ?? ""),
    month: String(data["month"] ?? ""),
    amount: Number(data["amount"] ?? 0),
    title: String(data["title"] ?? "Committee message"),
    body: String(data["body"] ?? ""),
    sent_by_uid: String(data["sent_by_uid"] ?? ""),
    sent_by_name: String(data["sent_by_name"] ?? "Committee"),
    sent_by_role: typeof data["sent_by_role"] === "string" ? (data["sent_by_role"] as Role) : null,
    sent_at: String(data["sent_at"] ?? ""),
    read_at: typeof data["read_at"] === "string" ? data["read_at"] : null,
  };
}

export async function sendMaintenanceReminderMessage(input: {
  societyId: string | null;
  flatId: string;
  flatNumber: string;
  recipientUserId: string;
  month: string;
  amount: number;
  senderName: string | null;
  senderRole: Role | null;
}): Promise<{ id: string }> {
  const user = await getFirebaseUser();
  if (!user) throw new Error("Please sign in again.");
  const title = `Maintenance due · Flat ${input.flatNumber}`;
  const body = `Maintenance of ${rupees(input.amount)} for ${monthName(input.month)} is due for Flat ${input.flatNumber}. Please pay and submit your receipt on SadanCloud.`;
  const sentAt = new Date().toISOString();
  const db = getFirebaseFirestore();
  const ref = await addDoc(collection(db, "resident_messages"), {
    society_id: input.societyId,
    flat_id: input.flatId,
    flat_number: input.flatNumber,
    recipient_user_id: input.recipientUserId,
    month: input.month,
    amount: input.amount,
    title,
    body,
    sent_by_uid: user.uid,
    sent_by_name: input.senderName || roleLabel(input.senderRole),
    sent_by_role: input.senderRole,
    sent_at: sentAt,
    read_at: null,
  });

  triggerPush({
    eventType: "maintenance_reminder",
    eventId: `rem-${ref.id}`,
    societyId: input.societyId,
    recipientId: input.recipientUserId,
    title,
    body,
  });

  return { id: ref.id };
}

export async function sendHouseTaxReminderMessage(input: {
  societyId: string | null;
  flatId: string;
  flatNumber: string;
  recipientUserId: string;
  periodLabel: string;
  dueDate: string;
  taxNumber: string | null;
  senderName: string | null;
  senderRole: Role | null;
}): Promise<{ id: string }> {
  const user = await getFirebaseUser();
  if (!user) throw new Error("Please sign in again.");
  const title = `House tax reminder · Flat ${input.flatNumber}`;
  const ptin = input.taxNumber ? ` (PTIN ${input.taxNumber})` : "";
  const body = `House tax for ${input.periodLabel}${ptin} is pending for Flat ${input.flatNumber} (due ${input.dueDate}). Please pay and mark it paid on SadanCloud.`;
  const sentAt = new Date().toISOString();
  const db = getFirebaseFirestore();
  const ref = await addDoc(collection(db, "resident_messages"), {
    society_id: input.societyId,
    flat_id: input.flatId,
    flat_number: input.flatNumber,
    recipient_user_id: input.recipientUserId,
    month: input.dueDate.slice(0, 7),
    amount: 0,
    title,
    body,
    sent_by_uid: user.uid,
    sent_by_name: input.senderName || roleLabel(input.senderRole),
    sent_by_role: input.senderRole,
    sent_at: sentAt,
    read_at: null,
  });

  triggerPush({
    eventType: "house_tax_reminder",
    eventId: `ht-rem-${ref.id}`,
    societyId: input.societyId,
    recipientId: input.recipientUserId,
    title,
    body,
  });

  return { id: ref.id };
}

export async function fetchMyCommitteeMessages(userId: string): Promise<ResidentMessage[]> {
  const db = getFirebaseFirestore();
  const snap = await getDocs(
    query(collection(db, "resident_messages"), where("recipient_user_id", "==", userId)),
  );
  return snap.docs
    .map((d) => mapMessage(d.id, d.data()))
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
}

export async function fetchMonthCommitteeReminders(
  month: string,
  societyId?: string | null,
): Promise<ResidentMessage[]> {
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) return [];
  const db = getFirebaseFirestore();
  const snap = await getDocs(
    query(collection(db, "resident_messages"), where("society_id", "==", sid)),
  );
  return snap.docs
    .map((d) => mapMessage(d.id, d.data()))
    .filter((m) => m.month === month && belongsToSociety(m.society_id, sid))
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
}

export async function markCommitteeMessageRead(messageId: string): Promise<void> {
  const db = getFirebaseFirestore();
  await updateDoc(doc(db, "resident_messages", messageId), {
    read_at: new Date().toISOString(),
  });
}
