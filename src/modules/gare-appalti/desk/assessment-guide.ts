import type { Requirement } from '../types';

export const assessmentGroups = [
 { id: 'fonti', label: 'Fonti e codici' },
 { id: 'impresa', label: 'Impresa e requisiti' },
 { id: 'documenti', label: 'Adempimenti e documenti' },
] as const;
export type AssessmentGroup = typeof assessmentGroups[number]['id'];

export function assessmentGroup(requirement: Requirement): AssessmentGroup {
 if (['fonte', 'coerenza_fonti'].includes(requirement.kind || '')) return 'fonti';
 if (['adempimento', 'documentale', 'economica', 'garanzia'].includes(requirement.kind || '')) return 'documenti';
 return 'impresa';
}

const order: Record<string, number> = {
 coerenza_fonti: 0, fonte: 1, qualificazione: 2, firmatario: 3, generale: 4,
 economico: 5, tecnico: 5, esecuzione: 6, sociale: 7, adempimento: 8,
 documentale: 9, economica: 10, garanzia: 11,
};

export function orderedAssessmentSteps<T extends { requirement: Requirement; checked: boolean }>(rows: readonly T[]): T[] {
 return rows.filter(row => !row.checked).sort((a, b) =>
  (order[a.requirement.kind || ''] ?? 7) - (order[b.requirement.kind || ''] ?? 7)
  || a.requirement.description.localeCompare(b.requirement.description, 'it')
  || a.requirement.id.localeCompare(b.requirement.id));
}
