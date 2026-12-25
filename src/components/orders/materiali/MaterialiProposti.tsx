/**
 * L'elenco dei materiali proposti da «Genera dal computo» (14/11/2026, ridisegno).
 *
 * Una riga per materiale, alta come una riga di tabella: spunta, materiale con la
 * specifica e la voce da cui viene, quantità d'acquisto (le confezioni, con i kg o
 * i litri sotto), articolo o listino collegato col fornitore, prezzo, totale e la
 * sicurezza come pallino (fonte e note nel suggerimento). I gruppi sono le fasi,
 * con spunta, numero, collegati e totale. Sopra, i filtri come pastiglie.
 *
 * L'articolo si cambia nella riga stessa: si apre sotto un pannello con gli
 * abbinamenti possibili (col perché), la ricerca nel catalogo e «Nessun articolo».
 * Niente Popover: dentro un Dialog il cursore e l'Esc litigano (vedi memoria
 * «Tendine in uno Sheet»).
 */
import { TabellaASchede } from "@/components/common/TabellaASchede";
import { Fragment, useMemo, useState } from "react";
import { AlertTriangle, Box, ChevronDown, Link2, Plus, Search, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { ETICHETTA_FONTE_MATERIALE, normalizzaTesto, type OrigineRiga } from "@/lib/distinta/generaDistinta";
import {
  articoloDaMateriale, prezzoRiga, quantitaAcquisto,
  type ArticoloCatalogo, type Collegamento, type MaterialeCollegato, type SceltaArticolo, type VoceListino,
} from "@/lib/distinta/collegaArticoli";
import type { CorrezioneFabbisogno } from "@/lib/distinta/rettificheFabbisogno";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export type FiltroMateriali = "tutti" | "da_controllare" | "senza_articolo" | "senza_prezzo" | "in_magazzino";

type Traduci = ReturnType<typeof useT>;
const euro = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

function filtraMateriali(m: MaterialeCollegato, f: FiltroMateriali, avvisi?: Map<string, string>): boolean {
  if (f === "da_controllare") return m.verifica_acquisto?.stato === "da_verificare" || m.affidabilita < 0.65 || !!avvisi?.has(m.chiave);
  if (f === "senza_articolo") return !m.collegamento;
  if (f === "senza_prezzo") return !prezzoRiga(m);
  if (f === "in_magazzino") return !!m.magazzino;
  return true;
}

const ETICHETTE_FILTRO: Record<FiltroMateriali, string> = {
  tutti: "Tutti", da_controllare: "Da controllare", senza_articolo: "Senza articolo", senza_prezzo: "Senza prezzo", in_magazzino: "In magazzino",
};

function Evidenze({ m }: { m: MaterialeCollegato }) {
  const t = useT();
  const verifica = m.verifica_acquisto?.stato;
  const testo = verifica === "da_verificare" ? t("Da verificare") : verifica === "confermata" ? t("Verificata")
    : m.proposta_ai ? t("Proposta AI") : t(ETICHETTA_FONTE_MATERIALE[m.fonte]);
  const dettagli = [t(ETICHETTA_FONTE_MATERIALE[m.fonte]), ...(m.verifica_acquisto?.motivi ?? []), ...m.note].join("\n");
  return <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", verifica === "da_verificare" || m.proposta_ai ? "text-orange-800" : "text-slate-600")}
    title={dettagli} aria-label={testo} data-evidenza-materiale={verifica ?? "fonte"}>
    {verifica === "da_verificare" && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />}{testo}
  </span>;
}

function OrigineECalcolo({ m }: { m: MaterialeCollegato }) {
  const t = useT();
  const mancanti = [...new Set([...(m.dati_documentali?.dati_mancanti ?? []), ...(m.verifica_acquisto?.motivi ?? [])])];
  return <details className="mt-1 whitespace-normal rounded border border-slate-200 bg-white p-2 text-[11px] text-slate-700">
    <summary className="cursor-pointer font-medium" aria-label={t("Origine e calcolo di {nome}", { nome: m.descrizione })}>{t("Origine e calcolo")}</summary>
    <div className="mt-2 space-y-2 break-words">
      <p>{t(ETICHETTA_FONTE_MATERIALE[m.fonte])}</p>
      <dl className="grid grid-cols-1 gap-1">
        <div><dt className="inline font-medium">{t("Quantità tecnica netta")}: </dt><dd className="inline">{num(m.quantita_netta)} {m.unita_misura}</dd></div>
        <div><dt className="inline font-medium">{t("Sfrido")}: </dt><dd className="inline">{m.sfrido == null ? t("Vedi le singole origini") : `${num(m.sfrido)}%`}</dd></div>
        <div><dt className="inline font-medium">{t("Quantità tecnica lorda")}: </dt><dd className="inline">{num(m.quantita_calcolata)} {m.unita_misura}</dd></div>
      </dl>
      {m.conversione && <p>{m.conversione.testo}{m.conversione.comune ? ` · ${t("Ipotesi di confezione da confermare")}` : ""}</p>}
      {m.origini.map((o, i) => <div key={i} className="border-t pt-1">
        <p>{o.tipo === "computo" ? [o.codice, o.descrizione].filter(Boolean).join(" · ") : o.tipo === "contratto" ? o.descrizione : [o.documento, o.simbolo, o.locale].filter(Boolean).join(" · ")}</p>
        {o.tipo === "computo" && o.provenienza_documentale && <p className="text-slate-500">
          {[o.provenienza_documentale.file,
            o.provenienza_documentale.pagina != null ? t("Pagina {n}", { n: o.provenienza_documentale.pagina }) : null,
            o.provenienza_documentale.foglio ? t("Foglio {nome}", { nome: o.provenienza_documentale.foglio }) : null,
            o.provenienza_documentale.cella ? t("Cella {cella}", { cella: o.provenienza_documentale.cella }) : null,
            o.provenienza_documentale.posizione, o.provenienza_documentale.versione].filter(Boolean).join(" · ")}
        </p>}
        {o.tipo === "computo" && o.calcolo && <>
          <p>{t("Calcolo")}: {num(o.calcolo.base)} × {num(o.calcolo.coefficiente)} × {num(o.calcolo.fattore_spessore)} = {num(o.calcolo.quantita_netta)} {o.calcolo.unita}; +{num(o.calcolo.sfrido_percentuale)}% = {num(o.calcolo.quantita_lorda)} {o.calcolo.unita}</p>
          <p>{t("Regola di calcolo v{versione}", { versione: o.calcolo.versione })} · {t(ETICHETTA_FONTE_MATERIALE[o.calcolo.fonte])}</p>
        </>}
      </div>)}
      {mancanti.length > 0 && <div className="rounded bg-orange-50 p-2 text-orange-800">
        <p className="font-medium">{t("Verifiche richieste")}</p><ul className="list-disc pl-4">{mancanti.map(x => <li key={x}>{x}</li>)}</ul>
      </div>}
    </div>
  </details>;
}

type ValoriRettifica = Omit<CorrezioneFabbisogno, "chiave" | "impronta_origini" | "utente" | "data">;

function RettificaMateriale({ m, onApplica, onReset }: { m: MaterialeCollegato; onApplica: (v: ValoriRettifica) => void; onReset: () => void }) {
  const t = useT();
  const r = m.rettifica_fabbisogno;
  const [netta, setNetta] = useState(String(m.quantita_netta));
  const [sfrido, setSfrido] = useState(m.sfrido == null ? "" : String(m.sfrido));
  const [fornitura, setFornitura] = useState<NonNullable<CorrezioneFabbisogno["fornitura"]>>(r?.fornitura ?? "impresa");
  const [motivo, setMotivo] = useState(r?.motivazione ?? "");
  const [fonte, setFonte] = useState(r?.fonte_tecnica ?? "");
  const n = Number(netta.replace(",", ".")), sp = Number(sfrido.replace(",", "."));
  const valida = !!netta.trim() && !!sfrido.trim() && Number.isFinite(n) && n >= 0 && Number.isFinite(sp) && sp >= 0 && !!motivo.trim();
  return <details className="mt-1 whitespace-normal rounded border border-slate-200 bg-white p-2 text-[11px]">
    <summary className="cursor-pointer font-medium">{t("Rettifica il fabbisogno")}</summary>
    <div className="mt-2 space-y-2" role="group" aria-label={t("Rettifica di {nome}", { nome: m.descrizione })}>
      <p>{t("Le voci del computo restano invariate. La rettifica richiede una nuova selezione prima del salvataggio.")}</p>
      {r && <p className="font-medium text-orange-800">{r.stato === "sospesa" ? t("Rettifica sospesa: le origini sono cambiate") : t("Rettifica manuale applicata")}</p>}
      <label className="block">{t("Quantità tecnica netta")} ({m.unita_misura})<input type="text" inputMode="decimal" className="mt-1 w-full rounded border p-1" value={netta} onChange={e => setNetta(e.target.value)} /></label>
      <label className="block">{t("Sfrido")} (%)<input type="text" inputMode="decimal" className="mt-1 w-full rounded border p-1" value={sfrido} onChange={e => setSfrido(e.target.value)} /></label>
      <label className="block">{t("Responsabile della fornitura")}<select className="mt-1 w-full rounded border p-1" value={fornitura} onChange={e => setFornitura(e.target.value as typeof fornitura)}>
        <option value="impresa">{t("Impresa")}</option><option value="committente">{t("Committente")}</option>
        <option value="altra_impresa">{t("Altra impresa")}</option><option value="recupero">{t("Materiale di recupero")}</option>
      </select></label>
      <label className="block">{t("Motivazione della rettifica")}<input className="mt-1 w-full rounded border p-1" value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
      <label className="block">{t("Fonte tecnica della rettifica")}<input className="mt-1 w-full rounded border p-1" value={fonte} onChange={e => setFonte(e.target.value)} /></label>
      <p>{t("Prima: {netta} nette, {lorda} lorde", { netta: num(m.quantita_netta), lorda: num(m.quantita_calcolata) })} {m.unita_misura}</p>
      <p>{t("Dopo: {netta} nette, {lorda} lorde", { netta: valida ? num(n) : "—", lorda: valida ? num(fornitura === "impresa" ? n * (1 + sp / 100) : 0) : "—" })} {m.unita_misura}</p>
      <button type="button" className="rounded border px-2 py-1 font-medium disabled:opacity-50" disabled={!valida} onClick={() => onApplica({ quantita_netta: n, sfrido_percentuale: sp, fornitura, motivazione: motivo.trim(), fonte_tecnica: fonte.trim() })}>{t("Applica la rettifica")}</button>
      {r && <button type="button" className="ml-2 underline" onClick={onReset}>{t("Ripristina il calcolo originale")}</button>}
    </div>
  </details>;
}

function provenienza(origini: OrigineRiga[], t: Traduci): { breve: string; tutte: string } {
  const etichetta = (o: OrigineRiga) => o.tipo === "computo"
    ? `${o.codice ? `${o.codice} · ` : ""}${o.descrizione} (${o.quantita_voce.toLocaleString(intlCampo())} ${o.unita_voce ?? ""})`.replace(/ \)$/, ")")
    : o.tipo === "contratto" ? t("Documento · {descrizione}", { descrizione: o.descrizione }) : `${t("Tavola {documento}", { documento: o.documento ?? "" })} · ${o.simbolo}${o.locale ? ` · ${o.locale}` : ""}`;
  const prima = origini[0];
  if (!prima) return { breve: "", tutte: "" };
  return { breve: origini.length > 1 ? t("da {origine} e altre {n}", { origine: etichetta(prima), n: origini.length - 1 }) : t("da {origine}", { origine: etichetta(prima) }), tutte: origini.map(etichetta).join("\n") };
}

/** «Listino Primavera 2026», ma «Listino» se il listino si chiama già così (Demo 2: «Listino Listino»). */
const nomeListino = (nome: string | null | undefined, t: Traduci) => !nome?.trim() ? t("Listino") : /^listino\b/i.test(nome.trim()) ? nome.trim() : t("Listino {nome}", { nome: nome.trim() });

function nomeCollegamento(c: Collegamento, fornitori: Map<string, string>, t: Traduci): { nome: string; sotto: string } {
  const fornitore = c.supplier_id ? fornitori.get(c.supplier_id) : null;
  const dove = c.tipo === "listino" ? [nomeListino(c.listino, t), fornitore].filter(Boolean).join(" · ") : fornitore ?? t("Catalogo");
  return { nome: c.nome, sotto: dove };
}

/** Il pannello sotto la riga: abbinamenti possibili, ricerca nel catalogo, nessun articolo. */
function SceltaArticoloRiga({ m, articoli, listini, fornitori, mostraPrezzi, onScegli, onChiudi, onAggiungiAlCatalogo }: {
  m: MaterialeCollegato; articoli: ArticoloCatalogo[]; listini: VoceListino[]; fornitori: Map<string, string>; mostraPrezzi: boolean;
  onScegli: (s: SceltaArticolo) => void; onChiudi: () => void;
  onAggiungiAlCatalogo?: (m: MaterialeCollegato) => Promise<string | null>;
}) {
  const tr = useT();
  const [aggiungo, setAggiungo] = useState(false);
  const [cerca, setCerca] = useState("");
  const trovati = useMemo(() => {
    const t = normalizzaTesto(cerca);
    if (t.length < 2) return [];
    const parole = t.split(" ");
    const ok = (testo: string) => { const n = normalizzaTesto(testo); return parole.every((p) => n.includes(p)); };
    return [
      ...articoli.filter((a) => ok(`${a.name} ${a.sku ?? ""} ${a.marca ?? ""} ${a.modello ?? ""}`)).slice(0, 6)
        .map((a) => ({ tipo: "articolo" as const, id: a.id, nome: a.name, sotto: (a.supplier_id && fornitori.get(a.supplier_id)) || tr("Catalogo"), unita: a.unit_of_measure ?? null, prezzo: Number(a.prezzo_acquisto_netto) || Number(a.standard_cost) || null })),
      ...listini.filter((l) => ok(`${l.descrizione} ${l.codice ?? ""}`)).slice(0, 6)
        .map((l) => ({ tipo: "listino" as const, id: l.id, nome: l.descrizione, sotto: [nomeListino(l.listino, tr), l.supplier_id ? fornitori.get(l.supplier_id) : null].filter(Boolean).join(" · "), unita: l.unita ?? null,
          prezzo: Number(l.prezzo) > 0 ? Math.round(Number(l.prezzo) * (1 - (Number(l.sconto_pct) || 0) / 100) * 100) / 100 : null })),
    ];
  }, [cerca, articoli, listini, fornitori, tr]);
  const attuale = m.collegamento ? `${m.collegamento.tipo}:${m.collegamento.id}` : null;
  const Voce = ({ id, tipo, nome, sotto, motivo, prezzo, unita }: { id: string; tipo: "articolo" | "listino"; nome: string; sotto: string; motivo?: string; prezzo: number | null; unita: string | null }) => (
    <li>
      <button type="button" onClick={() => onScegli({ tipo, id })}
        className={cn("flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-slate-100", attuale === `${tipo}:${id}` && "bg-emerald-50 ring-1 ring-emerald-200")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-slate-900">{nome}</span>
          <span className="block truncate text-[11px] text-slate-500">{[sotto, motivo].filter(Boolean).join(" · ")}</span>
        </span>
        {mostraPrezzi && prezzo ? <span className="shrink-0 text-[11px] tabular-nums text-slate-700">{euro(prezzo)}{unita ? `/${unita}` : ""}</span> : null}
      </button>
    </li>
  );
  return (
    <div className="space-y-2 rounded-md border bg-white p-2 shadow-sm" data-scelta-articolo={m.descrizione}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-slate-700">{tr("Articolo per «{descrizione}»", { descrizione: m.descrizione })}</span>
        <button type="button" onClick={onChiudi} className="ml-auto rounded p-0.5 text-slate-500 hover:bg-slate-100" aria-label={tr("Chiudi la scelta dell'articolo")}><X className="h-3.5 w-3.5" /></button>
      </div>
      {m.candidati.length > 0 ? (
        <ul className="space-y-0.5" aria-label={tr("Abbinamenti possibili")}>
          {m.candidati.map((c) => {
            const n = nomeCollegamento(c.collegamento, fornitori, tr);
            return <Voce key={`${c.collegamento.tipo}:${c.collegamento.id}`} tipo={c.collegamento.tipo} id={c.collegamento.id} nome={n.nome} sotto={n.sotto} motivo={c.motivo} prezzo={c.collegamento.prezzo} unita={c.collegamento.unita} />;
          })}
        </ul>
      ) : <p className="text-[11px] text-slate-500">{tr("Nessun articolo o listino che gli somigli: cercalo qui sotto.")}</p>}
      <label className="flex items-center gap-1.5 rounded border px-2">
        <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        <input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca nel catalogo e nei listini…")} aria-label={tr("Cerca un articolo")}
          className="h-7 min-w-0 flex-1 bg-transparent text-xs outline-none" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onChiudi(); } }} />
      </label>
      {trovati.length > 0 && <ul className="max-h-48 space-y-0.5 overflow-auto" aria-label={tr("Risultati della ricerca")}>{trovati.map((t) => <Voce key={`${t.tipo}:${t.id}`} {...t} />)}</ul>}
      {cerca.trim().length >= 2 && !trovati.length && <p className="text-[11px] text-slate-500">{tr("Niente nel catalogo con «{cerca}».", { cerca: cerca.trim() })}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {onAggiungiAlCatalogo && m.verifica_acquisto?.stato !== "da_verificare" && (
          <button type="button" disabled={aggiungo} className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 underline-offset-2 hover:underline disabled:opacity-60"
            onClick={async () => {
              setAggiungo(true);
              const id = await onAggiungiAlCatalogo(m);
              setAggiungo(false);
              if (id) onScegli({ tipo: "articolo", id });
            }}>
            <Plus className="h-3 w-3" aria-hidden />{aggiungo ? tr("Aggiungo…") : tr("Aggiungi «{nome}» al catalogo", { nome: articoloDaMateriale(m).name })}
          </button>
        )}
        <button type="button" onClick={() => onScegli({ tipo: "nessuno" })} className="text-[11px] font-medium text-slate-600 underline-offset-2 hover:underline">{tr("Nessun articolo: lo scelgo dopo")}</button>
      </div>
    </div>
  );
}

export function MaterialiProposti({
  materiali, accesa, setAccese, perFase, nomeFase, articoli, listini, fornitori, mostraPrezzi, onScegliArticolo, onAggiungiAlCatalogo, avvisiCosto, onRettifica, onResetRettifica,
}: {
  materiali: MaterialeCollegato[];
  accesa: (m: MaterialeCollegato) => boolean;
  setAccese: (f: (a: Record<string, boolean>) => Record<string, boolean>) => void;
  perFase: [string, MaterialeCollegato[]][];
  nomeFase: (id: string) => string;
  articoli: ArticoloCatalogo[];
  listini: VoceListino[];
  fornitori: Map<string, string>;
  mostraPrezzi: boolean;
  onScegliArticolo: (chiave: string, s: SceltaArticolo) => void;
  /** Crea l'articolo nel catalogo e ne restituisce l'id (null se non riesce). */
  onAggiungiAlCatalogo?: (m: MaterialeCollegato) => Promise<string | null>;
  /** Materiali (chiave) le cui voci costano meno dei loro materiali: quantità o resa da controllare. */
  avvisiCosto?: Map<string, string>;
  onRettifica?: (chiave: string, valori: ValoriRettifica) => void;
  onResetRettifica?: (chiave: string) => void;
}) {
  const t = useT();
  const [filtro, setFiltro] = useState<FiltroMateriali>("tutti");
  const [aperta, setAperta] = useState<string | null>(null);
  const [chiuse, setChiuse] = useState<Record<string, boolean>>({});
  const conteggi = useMemo(() => Object.fromEntries((Object.keys(ETICHETTE_FILTRO) as FiltroMateriali[])
    .map((f) => [f, materiali.filter((m) => filtraMateriali(m, f, avvisiCosto)).length])) as Record<FiltroMateriali, number>, [materiali, avvisiCosto]);
  const accesi = materiali.filter(accesa);
  const acquistabili = materiali.filter(m => m.quantita_calcolata > 0);
  const tuttiAccesi = !!acquistabili.length && acquistabili.every(accesa);
  const colonne = mostraPrezzi ? 7 : 5;

  return (
    <section aria-label={t("Materiali che entrano")} className="text-sm">
      <div className="sticky top-0 z-10 -mx-5 flex flex-wrap items-center gap-1.5 border-b bg-white/95 px-5 py-2 backdrop-blur">
        <label className="mr-1 flex items-center gap-1.5 text-xs font-medium">
          <input type="checkbox" className="h-3.5 w-3.5 accent-[hsl(var(--primary))]" aria-label={t("Seleziona tutti i materiali")} checked={tuttiAccesi}
            ref={(el) => { if (el) el.indeterminate = accesi.length > 0 && !tuttiAccesi; }}
            onChange={(e) => { const si = e.target.checked; setAccese(() => Object.fromEntries(materiali.map((r) => [r.chiave, si && r.quantita_calcolata > 0]))); }} />
          {accesi.length === materiali.length ? t("{n} materiali", { n: materiali.length }) : t("{accesi} su {totale}", { accesi: accesi.length, totale: materiali.length })}
        </label>
        {(Object.keys(ETICHETTE_FILTRO) as FiltroMateriali[]).filter((f) => f === "tutti" || conteggi[f] > 0)
          .filter((f) => mostraPrezzi || f !== "senza_prezzo")
          .map((f) => (
            <button key={f} type="button" onClick={() => setFiltro(f)} aria-pressed={filtro === f}
              className={cn("rounded-full border px-2 py-0.5 text-[11px] tabular-nums transition-colors",
                filtro === f ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300",
                f === "da_controllare" && filtro !== f && "border-orange-200 bg-orange-50 text-orange-800")}>
              {t(ETICHETTE_FILTRO[f])} {conteggi[f]}
            </button>
          ))}
      </div>

      <TabellaASchede className="w-full text-xs sm:table-fixed max-sm:block">
        <colgroup className="max-sm:hidden">
          <col className="w-7" /><col /><col className="w-28" /><col className="w-56" />
          {mostraPrezzi && <><col className="w-24" /><col className="w-24" /></>}
          <col className="w-28" />
        </colgroup>
        <thead className="max-sm:hidden text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            <th /><th className="py-1.5 text-left font-medium">{t("Materiale")}</th><th className="text-right font-medium">{t("Da ordinare")}</th>
            <th className="pl-3 text-left font-medium">{t("Articolo · fornitore")}</th>
            {mostraPrezzi && <><th className="text-right font-medium">{t("Prezzo")}</th><th className="text-right font-medium">{t("Totale")}</th></>}
            <th className="text-right font-medium" title={t("Fonti e verifiche della proposta")}>{t("Verifica")}</th>
          </tr>
        </thead>
        {perFase.map(([fase, tutte]) => {
          const righe = tutte.filter((m) => filtraMateriali(m, filtro, avvisiCosto));
          if (!righe.length) return null;
          const chiusa = !!chiuse[fase];
          const totaleFase = tutte.filter(accesa).reduce((s, m) => s + (prezzoRiga(m)?.totale ?? 0), 0);
          const collegati = tutte.filter((m) => m.collegamento).length;
          return (
            <tbody key={fase} className="border-t max-sm:block">
              <tr className="bg-slate-50 max-sm:flex max-sm:items-start">
                <td className="py-1.5 pl-1">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-[hsl(var(--primary))]" aria-label={t("Seleziona i materiali di {fase}", { fase: nomeFase(fase) })}
                    checked={tutte.some(r => r.quantita_calcolata > 0) && tutte.filter(r => r.quantita_calcolata > 0).every(accesa)} ref={(el) => { if (el) el.indeterminate = tutte.some(accesa) && !tutte.every(accesa); }}
                    onChange={(e) => { const si = e.target.checked; setAccese((a) => ({ ...a, ...Object.fromEntries(tutte.map((r) => [r.chiave, si && r.quantita_calcolata > 0])) })); }} />
                </td>
                <td colSpan={colonne - 1} className="py-1.5">
                  <button type="button" onClick={() => setChiuse((c) => ({ ...c, [fase]: !chiusa }))} aria-expanded={!chiusa}
                    className="flex w-full flex-wrap items-center gap-2 text-left">
                    <ChevronDown className={cn("h-3.5 w-3.5 text-slate-500 transition-transform", chiusa && "-rotate-90")} aria-hidden />
                    <span className="font-semibold text-slate-900">{nomeFase(fase)}</span>
                    <span className="text-slate-500">· {tutte.some((r) => !accesa(r)) ? t("{accesi} su {totale}", { accesi: tutte.filter(accesa).length, totale: tutte.length }) : tutte.filter(accesa).length}</span>
                    <span className="text-[11px] text-slate-500">· {t("collegati {collegati}/{totale}", { collegati, totale: tutte.length })}</span>
                    {mostraPrezzi && totaleFase > 0 && <span className="ml-auto pr-14 max-sm:pr-0 tabular-nums font-medium text-slate-700">{euro(totaleFase)}</span>}
                  </button>
                </td>
              </tr>
              {!chiusa && righe.map((m) => {
                const p = provenienza(m.origini, t);
                const q = quantitaAcquisto(m);
                const prezzo = prezzoRiga(m);
                const c = m.collegamento ? nomeCollegamento(m.collegamento, fornitori, t) : null;
                const on = accesa(m);
                return (
                  <Fragment key={m.chiave}>
                    <tr className={cn("border-t border-slate-100 align-top hover:bg-slate-50/60 max-sm:grid max-sm:grid-cols-[1.25rem_1fr] max-sm:gap-x-2 max-sm:py-2", !on && "opacity-50")} data-materiale={m.descrizione}>
                      <td className="py-1.5 pl-1 max-sm:row-span-6">
                        <Checkbox disabled={m.quantita_calcolata <= 0 || m.rettifica_fabbisogno?.stato === "sospesa"} checked={on} aria-label={t("Includi {nome}", { nome: m.descrizione })} onCheckedChange={(v) => setAccese((a) => ({ ...a, [m.chiave]: v === true }))} />
                      </td>
                      <td className="min-w-0 py-1.5 pr-2 max-sm:col-start-2 max-sm:pr-0">
                        <p className="truncate max-sm:whitespace-normal max-sm:break-words" title={[m.descrizione, m.specifiche].filter(Boolean).join(" · ")}>
                          <span className="font-medium text-slate-900">{m.descrizione}</span>
                          {m.specifiche && <span className="text-slate-500"> · {m.specifiche}</span>}
                        </p>
                        <p className="truncate text-[11px] text-slate-500" title={p.tutte}>{p.breve}</p>
                        {m.note.map((n) => <p key={n} className="truncate text-[11px] text-slate-500" title={n}>{n}</p>)}
                        <OrigineECalcolo m={m} />
                        {onRettifica && <RettificaMateriale key={JSON.stringify([m.origini, m.rettifica_fabbisogno])} m={m} onApplica={v => onRettifica(m.chiave, v)} onReset={() => onResetRettifica?.(m.chiave)} />}
                        {m.verifica_acquisto?.stato === "da_verificare" && <p className="text-[11px] font-medium text-orange-800">{t("Dati da completare prima dell'acquisto")}</p>}
                        {avvisiCosto?.get(m.chiave) && (
                          <p className="flex items-center gap-1 text-[11px] font-medium text-orange-800" title={avvisiCosto.get(m.chiave)}>
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden /><span className="truncate">{avvisiCosto.get(m.chiave)}</span>
                          </p>
                        )}
                      </td>
                      <td className="py-1.5 text-right tabular-nums max-sm:col-start-2 max-sm:text-left">
                        <span className="mr-1 font-medium sm:hidden">{t("Da ordinare")}:</span>
                        <span className="font-medium text-slate-900">{num(q.quantita)} {q.unita}</span>
                        {m.conversione
                          ? <span className="block text-[11px] text-slate-500" title={m.conversione.comune ? t("Confezione d'uso comune: cambia scegliendo l'articolo") : m.conversione.testo}>{num(m.quantita_calcolata)} {m.unita_misura}{m.conversione.comune ? " · " + t("uso comune") : ""}</span>
                          : m.sfrido ? <span className="block text-[11px] text-slate-400">{t("+{n}% sfrido", { n: m.sfrido })}</span> : null}
                      </td>
                      <td className="min-w-0 py-1.5 pl-3 max-sm:col-start-2 max-sm:pl-0">
                        <button type="button" onClick={() => setAperta(aperta === m.chiave ? null : m.chiave)} aria-expanded={aperta === m.chiave}
                          aria-label={c ? t("Cambia l'articolo di {nome}", { nome: m.descrizione }) : t("Scegli l'articolo di {nome}", { nome: m.descrizione })}
                          className={cn("group flex w-full min-w-0 items-start gap-1 rounded px-1 py-0.5 text-left hover:bg-slate-100",
                            !c && "border border-dashed border-slate-300 text-slate-500")}>
                          {c ? <Link2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" aria-hidden /> : null}
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate", c ? "text-slate-900" : "text-[11px]")}>{c ? c.nome : m.candidati.length ? t("Scegli fra {n} simili", { n: m.candidati.length }) : t("Scegli l'articolo")}</span>
                            {c && <span className="block truncate text-[11px] text-slate-500">{c.sotto}</span>}
                          </span>
                          <ChevronDown className="mt-0.5 h-3 w-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100" aria-hidden />
                        </button>
                        {m.magazzino && (
                          <span className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-emerald-700" title={t("In magazzino: {nome}", { nome: m.magazzino.nome })}>
                            <Box className="h-3 w-3" aria-hidden />{t("In magazzino {quantita} {unita}", { quantita: num(m.magazzino.disponibile), unita: m.magazzino.unita ?? "" })}
                          </span>
                        )}
                      </td>
                      {mostraPrezzi && (
                        <>
                          <td className="py-1.5 text-right tabular-nums text-slate-700 max-sm:col-start-2 max-sm:text-left"><span className="mr-1 sm:hidden">{t("Prezzo")}:</span>{prezzo ? <>{euro(prezzo.unitario)}<span className="block text-[11px] text-slate-400">/{prezzo.unita}</span></> : <span className="text-slate-400">—</span>}</td>
                          <td className="py-1.5 text-right font-medium tabular-nums text-slate-900 max-sm:col-start-2 max-sm:text-left"><span className="mr-1 sm:hidden">{t("Totale")}:</span>{prezzo ? euro(prezzo.totale) : <span className="font-normal text-slate-400">—</span>}</td>
                        </>
                      )}
                      <td className="py-1.5 pr-1 text-right max-sm:col-start-2 max-sm:text-left"><Evidenze m={m} /></td>
                    </tr>
                    {aperta === m.chiave && (
                      <tr className="bg-slate-50/80 max-sm:block">
                        <td />
                        <td colSpan={colonne - 1} className="py-2 pr-2">
                          <SceltaArticoloRiga m={m} articoli={articoli} listini={listini} fornitori={fornitori} mostraPrezzi={mostraPrezzi}
                            onScegli={(s) => { onScegliArticolo(m.chiave, s); setAperta(null); }} onChiudi={() => setAperta(null)}
                            onAggiungiAlCatalogo={onAggiungiAlCatalogo} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          );
        })}
      </TabellaASchede>
      {!materiali.some((m) => filtraMateriali(m, filtro, avvisiCosto)) && <p className="py-6 text-center text-xs text-slate-500">{t("Nessun materiale con questo filtro.")}</p>}
    </section>
  );
}
