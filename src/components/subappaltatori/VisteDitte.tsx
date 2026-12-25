import { createElement } from "react";
import { Link } from "react-router-dom";
import {
  AirVent, AppWindow, BrickWall, Construction, Droplets, Grid3x3, HardHat, Home, Layers, Mail, MapPin,
  MessageCircle, PaintRoller, PanelsTopLeft, Phone, Shovel, Sparkles, Sun, Trees, Truck, Umbrella, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import {
  ZONA_NON_INDICATA, categoriaLavori, durcDaGuardare, raggruppa, statoDurc, zonaDa, type Mancanza,
} from "@/lib/subappaltatori/gruppi";
import { STATI_IN_CORSO, type ContrattoDitta } from "@/hooks/useContrattiDitte";
import {
  SezioneApribile, TABELLONE_GRUPPI, apriGruppo, gruppoPiccolo, larghezzaGruppo,
} from "@/components/common/SezioneApribile";
import type { StatoContratto, SubappaltatoreConDashboard } from "@/types/subappaltatori";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Le viste raggruppate della pagina Subappaltatori (06/10/2026): per lavoro,
 * per zona e per cantiere, come gli operai nelle loro squadre. Ogni gruppo è
 * una sezione che si apre e si chiude; ogni ditta una schedina con DURC,
 * referente, cantieri in corso e documenti.
 */

export type Ditta = SubappaltatoreConDashboard;

const ICONA_CATEGORIA: Record<string, LucideIcon> = {
  elettrico: Zap, idraulica: Droplets, impermeabilizzazioni: Umbrella, isolamento: Layers, coperture: Home,
  strutture: Wrench, murature: BrickWall, cartongesso: PanelsTopLeft, pavimenti: Grid3x3, tinteggiature: PaintRoller,
  demolizioni: Shovel, ponteggi: Construction, noleggi: Truck, giardini: Trees, pulizie: Sparkles,
  fotovoltaico: Sun, clima: AirVent, serramenti: AppWindow,
};

export const iconaCategoria = (chiave: string): LucideIcon => ICONA_CATEGORIA[chiave] ?? HardHat;

const PASTIGLIA_DURC = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  in_scadenza: "bg-amber-50 text-amber-800 ring-amber-200",
  scaduto: "bg-red-50 text-red-700 ring-red-200",
  mancante: "bg-slate-50 text-slate-600 ring-slate-200",
  errata: "bg-red-50 text-red-700 ring-red-200",
} as const;

/** Il DURC in una pastiglia: «DURC ok», «DURC 8 gg», «DURC scaduto», «DURC mancante». */
export function DurcPastiglia({ scadenza, oggi, className }: { scadenza: string | null; oggi: string; className?: string }) {
  const t = useT();
  const { stato, giorni } = statoDurc(scadenza, oggi);
  const testo = stato === "ok" ? "DURC ok" : stato === "in_scadenza" ? `DURC ${giorni} gg` : stato === "scaduto" ? "DURC scaduto"
    : stato === "errata" ? "DURC da correggere" : "DURC mancante";
  return (
    <span
      title={stato === "errata" ? t("La scadenza registrata ({scadenza}) non è una data possibile: correggila nella scheda", { scadenza: String(scadenza ?? "") })
        : scadenza ? t("Scadenza DURC: {scadenza}", { scadenza: formatDateIt(scadenza) }) : t("Nessuna scadenza DURC registrata")}
      className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", PASTIGLIA_DURC[stato], className)}
    >
      {testo}
    </span>
  );
}

/** Due lettere dal nome della ditta, senza la forma societaria. */
function iniziali(nome: string): string {
  const parole = nome
    .replace(/\b(s\.?\s?r\.?\s?l\.?|s\.?\s?p\.?\s?a\.?|s\.?\s?n\.?\s?c\.?|s\.?\s?a\.?\s?s\.?|srls?|spa|snc|sas|di|e|&)\b\.?/gi, " ")
    .split(/\s+/)
    .filter((p) => /[a-z]/i.test(p));
  return ((parole[0]?.[0] ?? "") + (parole[1]?.[0] ?? parole[0]?.[1] ?? "")).toUpperCase() || "?";
}

export interface InfoDitta {
  /** Commesse diverse con un contratto in corso (attivo o sospeso). */
  cantieriInCorso: number;
  /** Ha un contratto attivo: è al lavoro. */
  alLavoro: boolean;
  /** Documenti nel fascicolo. */
  documenti: number;
  /** Cosa manca per il subappalto (documenti di idoneità e P.IVA). */
  mancanze: Mancanza[];
  /** Il messaggio già scritto per chiedere quello che manca, se c'è un recapito. */
  richiesta: { href: string; canale: "email" | "whatsapp" } | null;
}

/** La schedina di una ditta: nome e DURC, referente e telefono, poi zona o lavoro, cantieri e documenti. */
export function SchedaDitta({
  d,
  info,
  oggi,
  mostra,
}: {
  d: Ditta;
  info: InfoDitta;
  oggi: string;
  /** Cosa scrivere nella terza riga: la zona (nella vista per lavoro) o il lavoro (nella vista per zona). */
  mostra: "zona" | "lavoro";
}) {
  const t = useT();
  const zona = zonaDa(d.indirizzo);
  const categoria = categoriaLavori(d.tipo_lavori);
  const terza = mostra === "zona"
    ? (zona ? `${zona.nomeProvincia} (${zona.provincia})` : null)
    : (d.tipo_lavori?.trim() || null);
  return (
    <li className="flex min-w-0 gap-3 bg-white px-4 py-3 max-sm:px-3 max-sm:py-2.5">
      <span
        aria-hidden="true"
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
          d.campo_is_active ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600",
        )}
      >
        {mostra === "lavoro" && categoria.chiave !== "_senza"
          ? createElement(iconaCategoria(categoria.chiave), { className: "h-4 w-4" })
          : iniziali(d.ragione_sociale)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/azienda/subappaltatori/${d.id}`} className="tap-compact min-w-0 truncate text-sm font-medium text-slate-900 hover:text-orange-700">
            {d.ragione_sociale}
          </Link>
          <DurcPastiglia scadenza={d.durc_scadenza} oggi={oggi} />
        </div>
        {(d.responsabile || d.telefono) && (
          <p className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
            {d.responsabile && <span className="truncate">{d.responsabile}</span>}
            {d.responsabile && d.telefono && <span aria-hidden="true">·</span>}
            {d.telefono && (
              <a href={`tel:${d.telefono}`} className="tap-compact inline-flex shrink-0 items-center gap-0.5 tabular-nums hover:text-orange-700">
                <Phone className="h-3 w-3" aria-hidden="true" />{d.telefono}
              </a>
            )}
          </p>
        )}
        <p className="mt-0.5 truncate text-xs">
          {terza && <span className="text-slate-600">{terza} · </span>}
          {info.cantieriInCorso > 0
            ? <span className="text-emerald-700">{info.cantieriInCorso === 1 ? t("1 cantiere in corso") : t("{cantieriInCorso} cantieri in corso", { cantieriInCorso: String(info.cantieriInCorso ?? "") })}</span>
            : <span className="text-muted-foreground">{t("nessun cantiere in corso")}</span>}
        </p>
        {/* Cosa manca per il subappalto, in parole, e il messaggio per chiederlo */}
        <p className="mt-0.5 flex min-w-0 items-start gap-2 text-xs">
          {info.mancanze.length === 0 ? (
            <span className="truncate text-emerald-700">
              {t("Documenti in regola")}{info.documenti > 0 && <span className="text-muted-foreground"> · {info.documenti === 1 ? t("1 documento") : t("{documenti} documenti", { documenti: String(info.documenti ?? "") })}</span>}
            </span>
          ) : (
            <span className="min-w-0 text-amber-700 line-clamp-2 max-sm:truncate" title={`Mancano: ${info.mancanze.map((m) => m.etichetta).join(", ")}`}>
              <span className="max-sm:hidden">{t("Mancano:")} {info.mancanze.map((m) => m.etichetta).join(", ")}</span>
              <span className="sm:hidden">{info.mancanze.length === 1 ? t("manca {etichetta}", { etichetta: String(info.mancanze[0].etichetta ?? "") }) : t("mancano {n} cose", { n: info.mancanze.length })}</span>
            </span>
          )}
          {info.mancanze.some((m) => m.chiave !== "piva") && info.richiesta && (
            <a
              href={info.richiesta.href}
              target={info.richiesta.canale === "whatsapp" ? "_blank" : undefined}
              rel="noreferrer"
              title={info.richiesta.canale === "email" ? t("Scrivi un'email con l'elenco di quello che manca") : t("Manda un WhatsApp con l'elenco di quello che manca")}
              className="tap-compact ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border segno-avviso border-orange-200 bg-orange-50 px-2 py-0.5 font-medium text-orange-800 hover:bg-orange-100"
            >
              {info.richiesta.canale === "email" ? <Mail className="h-3 w-3" aria-hidden="true" /> : <MessageCircle className="h-3 w-3" aria-hidden="true" />}
              {t("Chiedi")}
            </a>
          )}
        </p>
      </div>
    </li>
  );
}

const GRIGLIA = "grid sm:grid-cols-2 xl:grid-cols-3 [&>li]:border-b [&>li]:border-slate-100 sm:[&>li]:border-r";
/** Un gruppo piccolo sta in una colonna, con le ditte una sotto l'altra. */
const COLONNA = "divide-y divide-slate-100";
const piccolo = gruppoPiccolo;
const largoSe = larghezzaGruppo;
const apriSezione = apriGruppo;
const TABELLONE = TABELLONE_GRUPPI;

type Traduci = ReturnType<typeof useT>;
const contaDitte = (n: number, t: Traduci) => (n === 1 ? t("1 ditta") : t("{n} ditte", { n }));
const alLavoroTesto = (n: number, t: Traduci) => (n > 0 ? t("{n} al lavoro", { n }) : null);

const avvisoDurc = (righe: ReadonlyArray<Ditta>, oggi: string, t: Traduci) => {
  const n = righe.filter((d) => durcDaGuardare(d.durc_scadenza, oggi)).length;
  return n === 0 ? null : n === 1 ? t("1 DURC da controllare") : t("{n} DURC da controllare", { n });
};

const perNome = (a: Ditta, b: Ditta) => a.ragione_sociale.localeCompare(b.ragione_sociale, "it");

/** Per lavoro: elettricisti, idraulici, cartongessisti… con le varianti del testo libero messe insieme. */
export function VistaPerLavoro({ ditte, info, oggi }: { ditte: ReadonlyArray<Ditta>; info: (d: Ditta) => InfoDitta; oggi: string }) {
  const t = useT();
  const gruppi = raggruppa(ditte, (d) => categoriaLavori(d.tipo_lavori), perNome);
  return (
    <div className={TABELLONE}>
      {gruppi.map((g, i) => (
        <SezioneApribile
          key={g.chiave}
          className={largoSe(g.righe.length)}
          titolo={g.etichetta}
          icona={iconaCategoria(g.chiave)}
          conteggio={contaDitte(g.righe.length, t)}
          buono={alLavoroTesto(g.righe.filter((d) => info(d).alLavoro).length, t)}
          avviso={avvisoDurc(g.righe, oggi, t)}
          dettaglio={g.chiave === "_senza" ? t("Scrivi il tipo di lavoro nella scheda della ditta per metterla nel suo gruppo") : undefined}
          aperta={apriSezione(i, ditte.length)}
        >
          <ul className={piccolo(g.righe.length) ? COLONNA : GRIGLIA}>
            {g.righe.map((d) => <SchedaDitta key={d.id} d={d} info={info(d)} oggi={oggi} mostra="zona" />)}
          </ul>
        </SezioneApribile>
      ))}
    </div>
  );
}

/** Per zona: la regione, e dentro le province, dalla sigla tra parentesi nell'indirizzo. */
export function VistaPerZona({ ditte, info, oggi }: { ditte: ReadonlyArray<Ditta>; info: (d: Ditta) => InfoDitta; oggi: string }) {
  const t = useT();
  const regioni = raggruppa(ditte, (d) => {
    const z = zonaDa(d.indirizzo);
    return z ? { chiave: z.regione, etichetta: z.regione } : { chiave: "_senza", etichetta: ZONA_NON_INDICATA };
  }, perNome);
  return (
    <div className={TABELLONE}>
      {regioni.map((r, i) => {
        const province = raggruppa(r.righe, (d) => {
          const z = zonaDa(d.indirizzo);
          return z ? { chiave: z.provincia, etichetta: z.nomeProvincia } : { chiave: "_senza", etichetta: ZONA_NON_INDICATA };
        }, perNome);
        const riassunto = province.length > 1
          ? province.slice(0, 4).map((p) => `${p.etichetta} ${p.righe.length}`).join(" · ") + (province.length > 4 ? ` · ${t("altre {n}", { n: province.length - 4 })}` : "")
          : undefined;
        return (
          <SezioneApribile
            key={r.chiave}
            className={largoSe(r.righe.length)}
            titolo={r.etichetta}
            icona={MapPin}
            conteggio={contaDitte(r.righe.length, t)}
            buono={alLavoroTesto(r.righe.filter((d) => info(d).alLavoro).length, t)}
            avviso={avvisoDurc(r.righe, oggi, t)}
            dettaglio={r.chiave === "_senza" ? t("Metti la sigla della provincia tra parentesi nell'indirizzo, es. «(PD)»") : riassunto}
            aperta={apriSezione(i, ditte.length)}
          >
            {province.length > 1 ? (
              province.map((p) => (
                <div key={p.chiave}>
                  <p className="border-b border-slate-100 bg-white px-4 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 max-sm:px-3">
                    {p.etichetta} <span className="font-normal normal-case tracking-normal text-muted-foreground">· {p.righe.length}</span>
                  </p>
                  <ul className={GRIGLIA}>
                    {p.righe.map((d) => <SchedaDitta key={d.id} d={d} info={info(d)} oggi={oggi} mostra="lavoro" />)}
                  </ul>
                </div>
              ))
            ) : (
              <ul className={piccolo(r.righe.length) ? COLONNA : GRIGLIA}>
                {r.righe.map((d) => <SchedaDitta key={d.id} d={d} info={info(d)} oggi={oggi} mostra="lavoro" />)}
              </ul>
            )}
          </SezioneApribile>
        );
      })}
    </div>
  );
}

const STATO_CONTRATTO: Record<StatoContratto, { testo: string; classe: string }> = {
  attivo: { testo: "In corso", classe: "bg-blue-50 text-blue-700 ring-blue-200" },
  sospeso: { testo: "Sospeso", classe: "bg-amber-50 text-amber-800 ring-amber-200" },
  bozza: { testo: "Da firmare", classe: "bg-slate-50 text-slate-600 ring-slate-200" },
  completato: { testo: "Completato", classe: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  risolto: { testo: "Risolto", classe: "bg-purple-50 text-purple-700 ring-purple-200" },
};

const ORDINE_STATO: Record<string, number> = { attivo: 0, sospeso: 1, bozza: 2 };

/**
 * Per cantiere: per ogni commessa, le ditte con un contratto in corso (attivo,
 * sospeso o da firmare), con le date e, con il permesso sui costi, importo e
 * SAL. In fondo le ditte che non sono su nessun cantiere.
 */
export function VistaCantieri({
  ditte,
  contratti,
  oggi,
  vedeImporti,
}: {
  ditte: ReadonlyArray<Ditta>;
  contratti: ReadonlyArray<ContrattoDitta>;
  oggi: string;
  vedeImporti: boolean;
}) {
  const t = useT();
  const perId = new Map(ditte.map((d) => [d.id, d]));
  const inCorso = contratti.filter((c) => STATI_IN_CORSO.has(c.stato) && perId.has(c.schedaId));
  const cantieri = raggruppa(
    inCorso,
    (c) => c.orderId
      ? { chiave: c.orderId, etichetta: [c.codiceCommessa, c.commessa].filter(Boolean).join(" · ") || t("Commessa") }
      : { chiave: "_senza", etichetta: t("Contratti senza commessa") },
    (a, b) => (ORDINE_STATO[a.stato] ?? 9) - (ORDINE_STATO[b.stato] ?? 9)
      || (perId.get(a.schedaId)?.ragione_sociale ?? "").localeCompare(perId.get(b.schedaId)?.ragione_sociale ?? "", "it"),
  );
  const alLavoro = new Set(inCorso.map((c) => c.schedaId));
  const ferme = ditte.filter((d) => !alLavoro.has(d.id)).sort(perNome);

  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      {cantieri.length === 0 && (
        <p className="rounded-xl border border-dashed bg-white px-4 py-8 text-center text-sm text-muted-foreground xl:col-span-2">
          {t("Nessuna ditta ha un contratto in corso. I contratti si aprono dalla scheda della ditta.")}
        </p>
      )}
      {cantieri.map((g, i) => {
        const primo = g.righe[0];
        const ditteQui = new Set(g.righe.map((c) => c.schedaId));
        const importo = g.righe.reduce((s, c) => s + c.importo, 0);
        const sal = g.righe.reduce((s, c) => s + c.salLordo, 0);
        return (
          <SezioneApribile
            key={g.chiave}
            className={g.righe.length > 2 ? "xl:col-span-2" : undefined}
            titolo={g.etichetta}
            icona={HardHat}
            conteggio={contaDitte(ditteQui.size, t)}
            avviso={avvisoDurc([...ditteQui].map((id) => perId.get(id)!).filter(Boolean), oggi, t)}
            dettaglio={[
              primo?.cliente,
              vedeImporti && importo > 0 ? `contratti ${formatCurrency(importo)}${sal > 0 ? ` · SAL ${Math.round((sal / importo) * 100)}%` : ""}` : null,
            ].filter(Boolean).join(" · ") || undefined}
            aperta={apriSezione(i, inCorso.length)}
          >
            <ul className="divide-y divide-slate-100">
              {g.righe.map((c) => {
                const d = perId.get(c.schedaId)!;
                const stato = STATO_CONTRATTO[c.stato];
                const pct = c.importo > 0 ? Math.min(100, Math.round((c.salLordo / c.importo) * 100)) : 0;
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 max-sm:px-3">
                    <div className="min-w-0 flex-1">
                      <Link to={`/azienda/subappaltatori/${d.id}`} className="tap-compact block truncate text-sm font-medium text-slate-900 hover:text-orange-700">
                        {d.ragione_sociale}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {[d.tipo_lavori, c.dataInizio && c.dataFinePrevista ? `${formatDateIt(c.dataInizio)} → ${formatDateIt(c.dataFinePrevista)}` : null].filter(Boolean).join(" · ") || "—"}
                      </p>
                    </div>
                    <DurcPastiglia scadenza={d.durc_scadenza} oggi={oggi} />
                    <span className={cn("inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", stato.classe)}>{t(stato.testo)}</span>
                    {vedeImporti && (
                      <span className="w-40 shrink-0 text-right text-xs tabular-nums text-slate-700 max-sm:w-full max-sm:text-left">
                        {formatCurrency(c.importo)}
                        <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-slate-100" title={t("SAL {pct}%", { pct: String(pct ?? "") })} aria-label={t("SAL al {pct}%", { pct: String(pct ?? "") })}>
                          <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </SezioneApribile>
        );
      })}

      {ferme.length > 0 && (
        <section className="rounded-2xl border border-dashed bg-white px-4 py-3 xl:col-span-2" aria-label={t("Ditte senza cantieri in corso")}>
          <p className="text-sm font-semibold text-slate-900">
            {t("Senza cantieri in corso")} <span className="font-normal text-muted-foreground">· {ferme.length}</span>
          </p>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
            {ferme.map((d) => (
              <li key={d.id} className="flex items-center gap-1.5">
                <Link to={`/azienda/subappaltatori/${d.id}`} className="tap-compact text-sm text-slate-700 hover:text-orange-700">{d.ragione_sociale}</Link>
                {durcDaGuardare(d.durc_scadenza, oggi) && <DurcPastiglia scadenza={d.durc_scadenza} oggi={oggi} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
