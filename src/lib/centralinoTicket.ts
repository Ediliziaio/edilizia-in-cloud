import type { FishAssistanceActivity } from "@/lib/fishAssistanceActivities";
export const pendingAssignment = (r: FishAssistanceActivity) =>
  !!r.ticket &&
  !r.ticket.assigned &&
  !["chiuso", "risolto", "annullato"].includes(r.ticket.status);
export const urgentTicket = (r: FishAssistanceActivity) =>
  !!r.ticket &&
  ["alta", "urgente"].includes(r.ticket.priority) &&
  !["chiuso", "risolto", "annullato"].includes(r.ticket.status);
