/**
 * Le singole spunte dei corsi (moduli fatti, materiali aperti, prese visione) salvate
 * nell'account, così non spariscono cambiando telefono (D09, 30/12/2026).
 *
 * Il browser resta l'archivio che le pagine leggono; qui si tiene allineato all'account:
 * - la prima volta su un dispositivo si UNISCE quello che c'è qui con quello dell'account,
 *   così le spunte già fatte nel browser non si perdono;
 * - dopo, fa fede l'account (così anche una spunta tolta altrove resta tolta);
 * - se un salvataggio non riesce, la volta dopo si torna a unire.
 * Finché la tabella non c'è (migrazione non applicata) ogni lettura fallisce in silenzio
 * e tutto resta com'era, nel browser.
 */
import { supabase } from "@/integrations/supabase/client";
import { chiaveModuliSpuntati } from "./avanzamentoCorsi";

export interface SpunteCorso {
  moduli: string[];
  materiali: string[];
  preseVisione: Record<string, string>;
}

interface RigaSpunte {
  course_id: string;
  moduli: string[] | null;
  materiali: string[] | null;
  prese_visione: Record<string, string> | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabella non ancora nei tipi generati
const tabella = () => (supabase as any).from("portal_course_spunte");

const chiavePrese = (c: string, u: string, corso: string) => `spunte-prese:${c}:${u}:${corso}`;
const chiaveAllineato = (c: string, u: string, corso: string) => `spunte-allineate:${c}:${u}:${corso}`;

function leggiJson<T>(chiave: string, vuoto: T): T {
  try {
    const raw = window.localStorage.getItem(chiave);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== "object" || Array.isArray(v) !== Array.isArray(vuoto)) return vuoto;
    return v as T;
  } catch {
    return vuoto;
  }
}

function scrivi(chiave: string, valore: string | null) {
  try {
    if (valore === null) window.localStorage.removeItem(chiave);
    else window.localStorage.setItem(chiave, valore);
  } catch {
    /* quota o navigazione privata */
  }
}

export function leggiSpunteLocali(companyId: string, userId: string, courseId: string): SpunteCorso {
  const base = chiaveModuliSpuntati(companyId, userId, courseId);
  return {
    moduli: leggiJson<string[]>(base, []),
    materiali: leggiJson<string[]>(`${base}:viewed`, []),
    preseVisione: leggiJson<Record<string, string>>(chiavePrese(companyId, userId, courseId), {}),
  };
}

function scriviSpunteLocali(companyId: string, userId: string, courseId: string, s: SpunteCorso) {
  const base = chiaveModuliSpuntati(companyId, userId, courseId);
  scrivi(base, JSON.stringify(s.moduli));
  scrivi(`${base}:viewed`, JSON.stringify(s.materiali));
  scrivi(chiavePrese(companyId, userId, courseId), JSON.stringify(s.preseVisione));
}

export function scriviPreseVisione(companyId: string, userId: string, courseId: string, prese: Record<string, string>) {
  scrivi(chiavePrese(companyId, userId, courseId), JSON.stringify(prese));
}

/** Corsi per cui questo browser ha qualcosa di spuntato. */
function corsiLocali(companyId: string, userId: string): string[] {
  const corsi = new Set<string>();
  const prefissi = [chiaveModuliSpuntati(companyId, userId, ""), chiavePrese(companyId, userId, "")];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const chiave = window.localStorage.key(i) ?? "";
      const prefisso = prefissi.find((p) => chiave.startsWith(p));
      if (prefisso) corsi.add(chiave.slice(prefisso.length).replace(/:viewed$/, ""));
    }
  } catch {
    /* niente archivio locale */
  }
  return [...corsi];
}

const uniti = (a: string[], b: string[]) => [...new Set([...a, ...b])];
const uguali = (a: SpunteCorso, b: SpunteCorso) => {
  const forma = (s: SpunteCorso) =>
    JSON.stringify([[...s.moduli].sort(), [...s.materiali].sort(), Object.keys(s.preseVisione).sort()]);
  return forma(a) === forma(b);
};

/** Manda nell'account le spunte di un corso così come sono nel browser. */
export async function salvaSpunteAccount(
  companyId: string | null | undefined,
  userId: string | null | undefined,
  courseId: string,
): Promise<boolean> {
  if (!companyId || !userId || typeof window === "undefined") return false;
  const segno = chiaveAllineato(companyId, userId, courseId);
  scrivi(segno, null);
  const locali = leggiSpunteLocali(companyId, userId, courseId);
  try {
    const { error } = await tabella().upsert(
      {
        company_id: companyId,
        user_id: userId,
        course_id: courseId,
        moduli: locali.moduli,
        materiali: locali.materiali,
        prese_visione: locali.preseVisione,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "company_id,user_id,course_id" },
    );
    if (error) return false;
    scrivi(segno, "1");
    return true;
  } catch {
    return false;
  }
}

/** Allinea il browser con l'account. */
export async function sincronizzaSpunte(companyId: string, userId: string): Promise<void> {
  if (typeof window === "undefined") return;
  // Fotografia di prima: se intanto si spunta qualcosa, quel corso non si sovrascrive.
  const prima = new Map(corsiLocali(companyId, userId).map((c) => [c, leggiSpunteLocali(companyId, userId, c)]));
  let righe: RigaSpunte[];
  try {
    const { data, error } = await tabella()
      .select("course_id,moduli,materiali,prese_visione")
      .eq("company_id", companyId)
      .eq("user_id", userId);
    if (error) return;
    righe = (data ?? []) as RigaSpunte[];
  } catch {
    return;
  }
  const remote = new Map(righe.map((r) => [r.course_id, {
    moduli: r.moduli ?? [],
    materiali: r.materiali ?? [],
    preseVisione: r.prese_visione ?? {},
  } satisfies SpunteCorso]));

  for (const corso of new Set([...prima.keys(), ...remote.keys()])) {
    const locali = leggiSpunteLocali(companyId, userId, corso);
    const foto = prima.get(corso);
    if (foto && !uguali(foto, locali)) continue;
    const account = remote.get(corso);
    const giaAllineato = window.localStorage.getItem(chiaveAllineato(companyId, userId, corso)) === "1";
    if (account && giaAllineato) {
      scriviSpunteLocali(companyId, userId, corso, account);
      continue;
    }
    const insieme: SpunteCorso = account
      ? {
          moduli: uniti(account.moduli, locali.moduli),
          materiali: uniti(account.materiali, locali.materiali),
          preseVisione: { ...locali.preseVisione, ...account.preseVisione },
        }
      : locali;
    scriviSpunteLocali(companyId, userId, corso, insieme);
    if (account && uguali(account, insieme)) scrivi(chiaveAllineato(companyId, userId, corso), "1");
    else await salvaSpunteAccount(companyId, userId, corso);
  }
}
