/** Produzione oraria PVGIS 2023. Solo la forma della curva viene usata:
 * i kWh di ciascun mese restano quelli del preventivo. */
export type FaldaOraria = { serie2023: string; pesi: number[] };
export type ProfiloSolare = { latitudine?: number; ovest: number[]; faldeOrarie?: FaldaOraria[] };
const N = 8760;
const memo = new Map<string, Float64Array>();
const mesi = Uint8Array.from({ length: N }, (_, i) => new Date(Date.UTC(2023, 0, 1, i)).getUTCMonth());
export function codificaSerie(potenze: ArrayLike<number>) {
  if (potenze.length !== N) return;
  let picco = 0;
  for (let i=0;i<N;i++) {
    if (!Number.isFinite(potenze[i]) || potenze[i] < 0) return;
    picco = Math.max(picco, potenze[i]);
  }
  if (!picco) return;
  const bytes = Uint8Array.from(potenze, v => Math.round(v / picco * 255));
  const serie = btoa(String.fromCharCode(...bytes));
  return decodificaSerie(serie) ? serie : undefined;
}
export function decodificaSerie(raw: unknown) {
  if (typeof raw !== "string" || raw.length !== 11680) return;
  const cached = memo.get(raw);
  if (cached) return cached;
  if (!/^[A-Za-z0-9+/]+$/.test(raw)) return;
  const bytes = atob(raw);
  const somme = new Float64Array(12);
  for (let i=0;i<N;i++) somme[mesi[i]] += bytes.charCodeAt(i);
  if (somme.some(v => !v)) return;
  const dati = Float64Array.from({length:N}, (_, i) => bytes.charCodeAt(i) / somme[mesi[i]]);
  if (memo.size >= 32) memo.delete(memo.keys().next().value!);
  memo.set(raw, dati);
  return dati;
}
export function seriePvgis(raw: unknown) {
  const righe = (raw as {outputs?:{hourly?:unknown[]}})?.outputs?.hourly;
  if (!Array.isArray(righe) || righe.length !== N) return;
  const valori = new Float64Array(N);
  const anno = Date.UTC(2023,0,1);
  for (let i=0;i<N;i++) {
    const {time, P} = (righe[i] ?? {}) as {time?: string; P?: number};
    if (typeof time !== "string" || !/^2023\d{4}:\d{2}[0-5]\d$/.test(time) ||
        typeof P !== "number" || !Number.isFinite(P) || P < 0) return;
    const d = new Date(anno + i * 3600000);
    const iso = d.toISOString();
    if (time.slice(0,11) !== iso.slice(0,10).replaceAll("-","") + ":" + iso.slice(11,13)) return;
    // Italia 2023. L'ora ripetuta di ottobre somma i due contributi.
    const delta = +d >= Date.UTC(2023,2,26,1) && +d < Date.UTC(2023,9,29,1) ? 2 : 1;
    valori[(i + delta) % N] += P;
  }
  return codificaSerie(valori);
}
export function unisciSerie(parti: Array<{serie2023?:string; ore:number; pesi:number[]}>) {
  if (!parti.length || parti.length > 12) return;
  const valori = new Float64Array(N);
  for (const p of parti) {
    const ore = decodificaSerie(p.serie2023);
    if (!ore) return;
    for (let i=0;i<N;i++) valori[i] += ore[i] * p.pesi[mesi[i]] * p.ore;
  }
  return parti.length === 1 ? parti[0].serie2023 : codificaSerie(valori);
}
export function curvaOraria(falde?: FaldaOraria[], produzioneMensile?: number[]) {
  if (!Array.isArray(falde) || !falde.length || falde.length > 12) return;
  const valori = new Float64Array(N);
  for (const f of falde) {
    const ore = decodificaSerie(f?.serie2023);
    if (!ore || !Array.isArray(f.pesi) || f.pesi.length !== 12 || !f.pesi.every(x => Number.isFinite(x) && x >= 0)) return;
    for (let i=0;i<N;i++) valori[i] += ore[i] * f.pesi[mesi[i]];
  }
  // Non perdere i kWh di mesi produttivi privi di contributi delle falde.
  if (produzioneMensile?.some((kwh, m) => kwh > 0 && !falde.some(f => f.pesi[m] > 0))) return;
  return valori;
}
