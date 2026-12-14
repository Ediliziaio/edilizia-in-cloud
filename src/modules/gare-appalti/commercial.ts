import type { Tender } from './types';
const normalize = (s: string) =>
  s
    .toLocaleLowerCase('it')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
const split = (s: string) =>
  s
    .split(/[,;\n]/)
    .map(normalize)
    .filter(Boolean);
export function commercialMatch(
  t: Pick<Tender, 'title' | 'description' | 'territory' | 'base_amount'>,
  profile: Record<string, string>,
) {
  const reasons: string[] = [],
    gaps: string[] = [];
  const tags = split(profile.gare_worktags || ''),
    areas = split(profile.gare_territories || '');
  const hay = normalize(`${t.title} ${t.description}`);
  const hits = tags.filter((tag) => hay.includes(tag));
  if (hits.length) reasons.push(`Lavorazioni: ${hits.join(', ')}`);
  else if (tags.length)
    gaps.push('Lavorazioni non riscontrate nel titolo e nella descrizione acquisiti');
  if (areas.length) {
    if (areas.some((a) => normalize(t.territory).includes(a)))
      reasons.push(`Territorio: ${t.territory}`);
    else gaps.push('Territorio fuori dalle preferenze o da verificare');
  }
  const min = Number(profile.gare_amount_min || 0),
    max = Number(profile.gare_amount_max || 0);
  if (min || max) {
    if (t.base_amount > 0 && t.base_amount >= min && (!max || t.base_amount <= max))
      reasons.push('Importo nel tuo intervallo');
    else gaps.push(t.base_amount ? 'Importo fuori intervallo' : 'Importo da acquisire');
  }
  return {
    configured: !!(tags.length || areas.length || min || max),
    reasons,
    gaps,
    match: reasons.length > 0 && !gaps.length,
  };
}
