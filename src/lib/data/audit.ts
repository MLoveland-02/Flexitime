// Central helpers for the audit trail and in-app notifications (spec §2.6 —
// every correction logs who, when, old→new, and why).
//
// SECURITY: both write with the service-role client, and RLS (migration 0003)
// denies client-side inserts to audit_log / notification. This makes the audit
// trail forgery-proof (actor_id is set by the authenticated server action, not
// by the caller) and notifications un-spoofable. Only ever call these from
// server actions that have already authorised the actor (requireRole/requireUser).

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface AuditEntry {
  actorId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}

export async function writeAudit(e: AuditEntry): Promise<void> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("audit_log").insert({
    actor_id: e.actorId,
    action: e.action,
    target_type: e.targetType,
    target_id: e.targetId,
    old_value: e.oldValue ?? null,
    new_value: e.newValue ?? null,
    reason: e.reason ?? null,
  });
  // Audit writes must never fail silently — surface it.
  if (error) throw new Error(`Failed to write audit entry: ${error.message}`);
}

export interface NotifyInput {
  recipientId: string;
  type:
    | "correction_approved"
    | "correction_rejected"
    | "booking_approved"
    | "booking_rejected"
    | "new_correction_pending"
    | "new_booking_pending";
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string | null;
}

export async function notify(n: NotifyInput): Promise<void> {
  const supabase = createSupabaseAdminClient();
  await supabase.from("notification").insert({
    recipient_id: n.recipientId,
    type: n.type,
    message: n.message,
    related_entity_type: n.relatedEntityType ?? null,
    related_entity_id: n.relatedEntityId ?? null,
  });
}
