/** Stessi alias di public.ddt_unita: nessuna conversione fra confezioni, peso e superficie. */
export function normalizzaUnitaConfronto(unita: string | null | undefined): string {
  const u = (unita ?? '').trim().toLowerCase();
  const alias: Record<string, string> = {'m²':'mq',m2:'mq','m³':'mc',m3:'mc',m:'ml',n:'pz',nr:'pz','n.':'pz',pcs:'pz',pezzi:'pz'};
  return Object.prototype.hasOwnProperty.call(alias,u) ? alias[u] : u;
}
export function unitaCompatibili(a: string | null | undefined, b: string | null | undefined): boolean {
  const x=normalizzaUnitaConfronto(a), y=normalizzaUnitaConfronto(b);
  return !!x && !!y && x === y;
}
/** L'unità da mostrare: com'è scritta sulla riga («m»), se è la stessa salvata con l'alias («ml»). */
export function unitaScritta(riga: string | null | undefined, salvata: string | null | undefined): string {
  return (unitaCompatibili(riga, salvata) ? riga : salvata)?.trim() ?? '';
}
