const regions = [
  'Abruzzo',
  'Basilicata',
  'Calabria',
  'Campania',
  'Emilia-Romagna',
  'Friuli Venezia Giulia',
  'Lazio',
  'Liguria',
  'Lombardia',
  'Marche',
  'Molise',
  'Piemonte',
  'Puglia',
  'Sardegna',
  'Sicilia',
  'Toscana',
  'Trentino-Alto Adige',
  'Umbria',
  'Valle d’Aosta',
  'Veneto',
];

// Solo sintassi riconosciuta per intero. Nessuna deduzione di requisiti o località.
export function localIntent(text: string) {
  const key = text.trim().toLocaleLowerCase('it').replace(/\s+/g, ' ');
  if (key.length > 220) return null;
  const match = key.match(
    /^(?:(?:cerca|mostrami|trovami) )?(?:le )?gare per ([\p{L} '-]+?) in ([\p{L} ’'-]+?) (sotto|fino a|oltre|da) (\d{1,3}(?:\.\d{3})+|\d+)(?: euro| €|€)?$/u,
  );
  if (!match) return null;
  const [, subject, place, operator, raw] = match;
  const territory = regions.find((r) => r.toLocaleLowerCase('it') === place);
  const amount = Number(raw.replaceAll('.', ''));
  if (
    !territory ||
    !Number.isSafeInteger(amount * 100) ||
    amount < 1 ||
    amount >= 1e12 ||
    /\b(non|senza|oppure|esclus[aoei]|entro|tranne|con|solo|e|o|rti|compatibili)\b/.test(subject)
  )
    return null;
  return {
    q: subject,
    territory,
    min_amount: operator === 'oltre' ? amount + 0.01 : operator === 'da' ? amount : null,
    max_amount: operator === 'sotto' ? amount - 0.01 : operator === 'fino a' ? amount : null,
    deadline_before: null as string | null,
    kind: null as string | null,
    notes: [
      'Interpretazione locale senza consumo AI. La regione viene cercata nel territorio registrato, senza dedurla dal comune.',
    ],
  };
}
