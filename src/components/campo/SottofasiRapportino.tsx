// src/components/campo/SottofasiRapportino.tsx
import { useMemo, useState } from "react";
import { Check, Hammer, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { avanzamentoDaSottofasi, intervalloSottofase, percentualeDaQuantita, type Sottofase } from "@/lib/orders/sottofasi";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import { testoPiano } from "@/components/orders/SottofasiFase";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export type DatoAvanzata = { quantita?: number; percentuale?: number };

interface SottofasiRapportinoProps {
  nomeFase: string;
  sottofasi: Sottofase[];
  /** Id delle sottofasi finite in questo rapportino. */
  spunte: string[];
  onSpunta: (id: string, spuntata: boolean) => void;
  /** A quantity permission does not itself grant completion/state changes. */
  spunteConsentite?: boolean;
  /** Id delle sottofasi su cui si è lavorato oggi senza finirle (31/10/2026). */
  lavorate?: string[];
  onLavorata?: (id: string, lavorata: boolean) => void;
  /** Quantità e unità di ogni sottofase: se ci sono si dichiara quanto si è fatto oggi, altrimenti la percentuale. */
  quantitaDi?: ReadonlyMap<string, { quantita: number; unita: string | null }>;
  avanzate?: Readonly<Record<string, DatoAvanzata>>;
  onAvanzata?: (id: string, dato: DatoAvanzata | null) => void;
}

const PASSI = [25, 50, 75];
/** Oltre queste righe servono ricerca e filtro: su un cantiere grande una fase ne ha decine. */
const TANTE = 8;
/** Con un computo grande (29 voci in una fase) in vista ne restano poche: le altre si aprono o si cercano (24/11/2026). */
const IN_VISTA = 5;

/**
 * Nel rapportino del capocantiere: le sottofasi di una fase, al posto dello slider.
 * Per ognuna, a un tocco, «Ci ho lavorato» (dà l'inizio reale) e «Finita»; e se ci ha lavorato, quanto.
 */
export function SottofasiRapportino({ nomeFase, sottofasi, spunte, onSpunta, spunteConsentite = true, lavorate = [], onLavorata, quantitaDi, avanzate = {}, onAvanzata }: SottofasiRapportinoProps) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [tutte, setTutte] = useState(false);
  const [espanse, setEspanse] = useState(false);
  const fatta = (s: Sottofase) => s.fatta || spunte.includes(s.id);
  // La percentuale che la sottofase avrà con quello che si sta dichiarando.
  const puntoDi = (s: Sottofase) => {
    const prima = Number(s.percentuale) || 0;
    const dato = avanzate[s.id];
    if (!dato) return prima;
    const q = quantitaDi?.get(s.id);
    if (dato.quantita && q) {
      const giaFatta = Number(s.quantita_fatta) || (q.quantita * prima) / 100;
      return Math.max(prima, percentualeDaQuantita(giaFatta + dato.quantita, q.quantita) ?? prima);
    }
    return Math.max(prima, dato.percentuale ?? 0);
  };
  const anteprima = avanzamentoDaSottofasi(sottofasi.map((s) => ({ peso: s.peso, fatta: fatta(s), percentuale: puntoDi(s) }))) ?? 0;
  const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  /** Quanto risulta già fatto di una voce: la quantità registrata, o quella che la sua percentuale rappresenta. */
  const gia = (s: Sottofase, totale: number) => Number(s.quantita_fatta) || (totale * (Number(s.percentuale) || 0)) / 100;
  /** Quanto resterebbe da fare con quello che si sta dichiarando adesso. */
  const resta = (s: Sottofase, q?: { quantita: number; unita: string | null }) => {
    if (!q) return 0;
    return Math.max(0, q.quantita - gia(s, q.quantita) - (spunte.includes(s.id) ? q.quantita : (avanzate[s.id]?.quantita ?? 0)));
  };
  const oggi = giornoLocale(new Date().toISOString());
  const inRitardo = (s: Sottofase) => { const i = intervalloSottofase(s); return !fatta(s) && !!i && i[1] < oggi; };
  const scegli = (s: Sottofase, cosa: "lavorata" | "finita") => {
    if (!spunteConsentite && (cosa === "finita" || spunte.includes(s.id))) return;
    if (cosa === "finita") {
      const si = !spunte.includes(s.id);
      onSpunta(s.id, si);
      if (si) {
        if (lavorate.includes(s.id)) onLavorata?.(s.id, false);
        onAvanzata?.(s.id, null);
      }
    } else {
      const si = !lavorate.includes(s.id);
      onLavorata?.(s.id, si);
      if (si && spunte.includes(s.id)) onSpunta(s.id, false);
      if (!si) onAvanzata?.(s.id, null);
    }
  };
  const tante = sottofasi.length > TANTE;
  const daFare = sottofasi.filter((s) => !s.fatta).length;
  const filtrate = useMemo(() => {
    const parole = cerca.trim().toLocaleLowerCase("it-IT").split(/\s+/).filter(Boolean);
    return sottofasi.filter((s) => {
      if (parole.length) return parole.every(p => s.name.toLocaleLowerCase("it-IT").includes(p));
      // Con tante righe partono solo quelle da fare, in ordine: quelle già toccate oggi non spariscono.
      return !tante || tutte || !s.fatta || spunte.includes(s.id);
    });
  }, [cerca, tante, tutte, sottofasi, spunte]);
  // In vista: prima quelle toccate oggi, poi le prime da fare. Il resto con «Mostra le altre».
  const toccata = (s: Sottofase) => spunte.includes(s.id) || lavorate.includes(s.id) || !!avanzate[s.id];
  const ridotta = tante && !espanse && !cerca.trim() && filtrate.length > IN_VISTA;
  const viste = ridotta
    ? [...filtrate.filter(toccata), ...filtrate.filter(s => !toccata(s))].slice(0, Math.max(IN_VISTA, filtrate.filter(toccata).length))
    : filtrate;
  const nascoste = filtrate.length - viste.length;

  return (
    <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium text-foreground">{nomeFase}</p>
        <span className="shrink-0 font-bold text-primary">{anteprima}%</span>
      </div>
      {tante && (
        <div className="mb-2 space-y-1.5">
          <label className="relative block">
            <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label={t("Cerca nelle sottofasi di {fase}", { fase: nomeFase })} placeholder={t("Cerca una lavorazione…")}
              className="h-10 w-full rounded-lg border border-border bg-background pl-8 pr-2 text-sm" />
          </label>
          <button type="button" onClick={() => { setTutte((v) => !v); setEspanse(!tutte); }} className="text-xs text-primary underline underline-offset-2">
            {tutte ? t("Solo da fare ({n})", { n: daFare }) : t("Mostra anche le fatte ({n})", { n: sottofasi.length - daFare })}
          </button>
        </div>
      )}
      <ul className="space-y-2" aria-label={t("Sottofasi di {fase}", { fase: nomeFase })}>
        {viste.map((s) => {
          const piano = testoPiano(s);
          const q = quantitaDi?.get(s.id);
          const dato = avanzate[s.id];
          const punto = puntoDi(s);
          const aperta = lavorate.includes(s.id) && !!onAvanzata;
          return (
            <li key={s.id} className="rounded-lg bg-background px-2.5 py-2">
              <div className="flex items-start justify-between gap-2">
                <p title={s.name} className={cn("line-clamp-2 min-w-0 text-sm", fatta(s) && "text-muted-foreground line-through")}>{s.name}</p>
                {!fatta(s) && punto > 0 && <span className="shrink-0 text-xs font-medium tabular-nums text-primary">{punto}%</span>}
              </div>
              {(piano || inRitardo(s)) && (
                <p className={cn("text-[11px] tabular-nums", inRitardo(s) ? "font-medium text-rose-700" : "text-muted-foreground")}>
                  {piano}{inRitardo(s) ? `${piano ? " · " : ""}${t("in ritardo")}` : ""}
                </p>
              )}
              {s.fatta ? (
                <p className="mt-1 text-xs text-muted-foreground">{t("Già fatta")}</p>
              ) : (
                <>
                  {/* La stessa lingua del verbale SAL: obiettivo, già fatto, oggi, resta. Il numero da solo non dice
                      se si sta sforando; con l'obiettivo accanto sì. «Finita» resta la scorciatoia: porta il resto a zero. */}
                  <div className="mt-2 grid grid-cols-4 items-end gap-2">
                    <div>
                      <p className="text-[11px] text-muted-foreground">{t("Obiettivo")}</p>
                      <p className="text-sm font-medium tabular-nums text-foreground">
                        {q ? `${num(q.quantita)}${q.unita ? ` ${q.unita}` : ""}` : "100%"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">{t("Già fatto")}</p>
                      <p className="text-sm tabular-nums text-foreground">{q ? num(gia(s, q.quantita)) : `${Number(s.percentuale) || 0}%`}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-sky-900">{t("Oggi")}</p>
                      {q ? (
                        <input type="number" inputMode="decimal" min={0} step="any" placeholder="0"
                          aria-label={t("{nome}: quantità fatta oggi", { nome: s.name })} value={dato?.quantita ?? ""}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            const vale = e.target.value !== "" && Number.isFinite(n) && n > 0;
                            onAvanzata?.(s.id, vale ? { quantita: n } : null);
                            // Un numero scritto È aver lavorato: il pulsante «Ci ho lavorato» non serve più.
                            onLavorata?.(s.id, vale);
                          }}
                          className="h-11 w-full rounded-lg border border-sky-300 bg-background px-2 text-base tabular-nums text-foreground" />
                      ) : (
                        <p className="text-sm tabular-nums text-sky-900">{dato?.percentuale ? `${dato.percentuale}%` : "—"}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">{t("Resta")}</p>
                      <p className={cn("text-sm font-medium tabular-nums", resta(s, q) <= 0 ? "text-emerald-700" : "text-foreground")}>
                        {q ? `${num(resta(s, q))}${q.unita ? ` ${q.unita}` : ""}` : `${Math.max(0, 100 - punto)}%`}
                      </p>
                    </div>
                  </div>
                  {/* Senza una quantità da scrivere, «ci ho lavorato» è l'unica cosa onesta che si può dire:
                      dove si misura lo sostituisce il numero, qui no. */}
                  {!q && onLavorata && (
                    <button type="button" aria-pressed={lavorate.includes(s.id)} aria-label={t("{nome}: ci ho lavorato oggi", { nome: s.name })}
                      disabled={!spunteConsentite && spunte.includes(s.id)}
                      onClick={() => scegli(s, "lavorata")}
                      className={cn("mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border text-sm",
                        lavorate.includes(s.id) ? "border-sky-600 bg-sky-50 font-medium text-sky-900" : "border-border text-muted-foreground")}>
                      <Hammer className="h-4 w-4" aria-hidden="true" />{t("Ci ho lavorato")}
                    </button>
                  )}
                  {!q && (
                    <div className="mt-2 flex items-center gap-1.5" role="group" aria-label={t("{nome}: a che punto è", { nome: s.name })}>
                      <span className="shrink-0 text-xs text-muted-foreground">{t("Arrivati a")}</span>
                      {PASSI.map((pa) => (
                        <button key={pa} type="button" aria-pressed={dato?.percentuale === pa} disabled={pa <= (Number(s.percentuale) || 0)}
                          onClick={() => { const via = dato?.percentuale === pa; onAvanzata?.(s.id, via ? null : { percentuale: pa }); onLavorata?.(s.id, !via); }}
                          className={cn("min-h-11 flex-1 rounded-lg border text-sm tabular-nums disabled:opacity-40",
                            dato?.percentuale === pa ? "border-sky-600 bg-sky-50 font-medium text-sky-900" : "border-border text-muted-foreground")}>{pa}%</button>
                      ))}
                    </div>
                  )}
                  <button type="button" aria-pressed={spunte.includes(s.id)} aria-label={t("{nome}: finita", { nome: s.name })}
                    disabled={!spunteConsentite}
                    onClick={() => scegli(s, "finita")}
                    className={cn("mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border text-sm",
                      spunte.includes(s.id) ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-900" : "border-border text-muted-foreground")}>
                    <Check className="h-4 w-4" aria-hidden="true" />{t("Finita")}
                  </button>
                </>
              )}
            </li>
          );
        })}
        {viste.length === 0 && <li className="px-1 py-2 text-xs text-muted-foreground">{cerca ? t("Nessuna lavorazione con questo nome.") : t("Tutte fatte.")}</li>}
      </ul>
      {(nascoste > 0 || (espanse && tante && !cerca.trim())) && (
        <button type="button" onClick={() => setEspanse(v => !v)}
          className="mt-2 flex min-h-10 w-full items-center justify-center rounded-full border bg-background text-[13px] font-semibold text-primary">
          {espanse ? t("Mostra meno") : t("Mostra le altre {n} voci", { n: nascoste })}
        </button>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{t("Valgono quando il rapportino viene approvato, con la data di questo rapportino.")}</p>
    </div>
  );
}
