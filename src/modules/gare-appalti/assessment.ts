import { commercialMatch } from './commercial';
import { evidenceValidAt } from './domain';
import { deadlineState, calendarDate } from './operations';
import { activeTenderDocuments, fulfillsRequest, requirementOpen } from './tender-ux';
import type { Workspace, Participation, Tender } from './types';

export function preparation(data: Workspace, t: Tender, p: Participation, now: Date) {
  const today = calendarDate(now, t.timezone);
  const requirements = data.requirements.filter((r) => r.participation_id === p.id && r.mandatory);
  const evidence = new Map(data.evidence.map((e) => [e.id, e]));
  const documents = new Map(
    activeTenderDocuments(data.documents.filter((d) => d.tender_id === t.id)).map((d) => [d.id, d]),
  );
  const open = requirements.filter((r) => {
    if (requirementOpen(r)) return true;
    if (r.source_document_id && !documents.has(r.source_document_id)) return true;
    if (r.status === 'non_applicabile') return false;
    const e = r.evidence_id ? evidence.get(r.evidence_id) : null;
    if (!e) return !!(r.evidence_id || r.expected_proof?.trim());
    return (
      e.verified_on > today ||
      !evidenceValidAt(e.status, e.expires_on, e.verified_on, t.deadline_date || today)
    );
  });
  const requests = data.documentRequests.filter((r) => r.participation_id === p.id && r.mandatory);
  const missing = requests.filter((r) => {
    const file = r.fulfilled_by ? documents.get(r.fulfilled_by) : null;
    return !file || file.participation_id !== p.id || !fulfillsRequest(r, file);
  });
  const tasks = data.tasks.filter((task) => task.participation_id === p.id && task.mandatory);
  const pending = tasks.filter((task) => !task.completed);
  const total = requirements.length + requests.length + tasks.length;
  const remaining = open.length + missing.length + pending.length;
  const due = deadlineState(t, now);
  return {
    total,
    remaining,
    open,
    missing,
    pending,
    due,
    progress: total ? Math.floor((100 * (total - remaining)) / total) : null,
    incompatible: open.some((r) => r.status === 'incompatibilita' && r.reviewed_by),
    incomplete: !requirements.length || !requests.length || due.unknown || remaining > 0,
  };
}

// Punteggio di sola pertinenza sulle preferenze configurate, indipendente dall'ammissione.
export function relevance(t: Tender, profile: Record<string, string>) {
  const result = commercialMatch(t, profile);
  const count = result.reasons.length + result.gaps.length;
  return { ...result, count, score: count ? Math.round((100 * result.reasons.length) / count) : null };
}
