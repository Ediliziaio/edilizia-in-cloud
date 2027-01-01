import { confronto, simula } from "@/lib/finance/controlliTesoreria";
import { AnteprimaBanca, MemoriaDocumento, GuidaEdile } from "./ControlliBanca";
import { StrumentiQuote, type ContestoQuote } from "./StrumentiQuote";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { coincideImporto, combinazioneEsatta, fmtEur, leggiImporto } from "@/lib/finance/reconciliationAnalysis";
import { TendinaRicerca } from "./TendinaRicerca";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface CandidatoRipartizione {
  key: string;
  tipo: "documento" | "invoice" | "scadenza" | "rata_fornitore" | "ricevuta" | "prova_fattura";
  id: string;
  titolo: string;
  sottotitolo?: string;
  residuo: number;
  etichetta?: string;
  motivi?: string[];
  punteggio?: number;
  affine?: boolean;
}

export interface RigaRipartizione {
  tipo: CandidatoRipartizione["tipo"];
  id: string;
  importo: number;
}

/** Righe mostrate subito negli elenchi dentro la finestra, che non hanno uno scorrimento loro. */
export const RIGHE_SUBITO = 8;

/** Il server scrive le date come 2026-12-19: a schermo vanno all'italiana. */
export const dateItaliane = (testo?: string) => testo?.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3/$2/$1");

const inTesto = (n: number) => n.toFixed(2).replace(".", ",");

/**
 * Un movimento su uno o più documenti: si spunta, l'importo si propone da solo
 * (il residuo del documento, fino a esaurire il movimento) e si può cambiare per
 * registrare un acconto. Quel che avanza si abbina dopo.
 */
export function RipartizioneMovimento({
  resto,
  candidati: iniziali,
  contesto,
  inCorso,
  bloccato = false,
  etichettaDocumenti,
  onConferma,
  onSearch,
  caricando = false,
  onModificata,
  altre,
  avvisi,
}: {
  /** Quanto del movimento è ancora da abbinare. */
  resto: number;
  candidati: CandidatoRipartizione[];
  contesto?: ContestoQuote;
  inCorso: boolean;
  bloccato?: boolean;
  etichettaDocumenti: string;
  onConferma: (righe: RigaRipartizione[], nota: string, titoli: string[]) => void;
  onSearch?: (value: string) => void;
  caricando?: boolean;
  /** Dice a chi sta sopra se c'è una bozza (scelte o nota) che si perderebbe chiudendo. */
  onModificata?: (modificata: boolean) => void;
  /** Il pulsante che chiede al server la pagina successiva: sta in fondo alla tendina. */
  altre?: ReactNode;
  /** Cosa non torna nei documenti scelti: sta sotto le righe, prima di «Conferma». */
  avvisi?: (scelti: CandidatoRipartizione[]) => ReactNode;
}) {
  const tr = useT();
  const [importi, setImporti] = useState<Record<string, { candidato: CandidatoRipartizione; testo: string }>>({});
  const [commessa, setCommessa] = useState<CandidatoRipartizione[]>([]);
  const [compatibili,setCompatibili]=useState(false);
  const candidati=commessa.length?commessa:iniziali;
  const [cerca, setCerca] = useState("");
  const [nota, setNota] = useState("");

  // Conserva solo le righe selezionate fra pagine. I residui appena riletti hanno precedenza.
  const perChiave = new Map(Object.values(importi).map(({ candidato }) => [candidato.key, candidato] as const));
  candidati.forEach(c => perChiave.set(c.key, c));
  const cambiaQuota = (c: CandidatoRipartizione, testo: string) =>
    setImporti(p => ({ ...p, [c.key]: { candidato: c, testo } }));
  const scelti = Object.keys(importi);

  const righe = scelti.map((key) => ({ candidato: perChiave.get(key)!, valore: leggiImporto(importi[key].testo) }));
  const somma = Math.round(righe.reduce((t, r) => t + (r.valore ?? 0), 0) * 100) / 100;
  const avanza = Math.round((resto - somma) * 100) / 100;
  const erroreRiga = righe.find((r) => r.valore === null || r.valore <= 0 || r.valore > r.candidato.residuo + 0.004);
  const troppo = avanza < 0;
  const valido = righe.length > 0 && !erroreRiga && !troppo;
  const modificata = scelti.length > 0 || nota.trim() !== "";
  useEffect(() => { onModificata?.(modificata); }, [modificata, onModificata]);
  useEffect(() => () => onModificata?.(false), [onModificata]);

  const combinazione = useMemo(
    () => combinazioneEsatta(resto, candidati.map((c) => ({ key: c.key, residuo: c.residuo, affine: c.affine }))),
    [resto, candidati],
  );

  const visibili = useMemo(() => {
    const q = onSearch ? "" : cerca.trim().toLowerCase();
    const elenco=compatibili?candidati.filter(d=>Math.round(d.residuo*100)===Math.round(resto*100)):candidati;
    if (!q) return elenco;
    return elenco.filter((c) =>
      c.titolo.toLowerCase().includes(q) || (c.sottotitolo ?? "").toLowerCase().includes(q)
      || coincideImporto(q, c.residuo));
  }, [candidati, cerca, onSearch, compatibili, resto]);
  // Una scelta che la nuova ricerca non trova resta in cima alla tendina, con la sua spunta.
  const inTendina = [...scelti.filter((k) => !visibili.some((c) => c.key === k)).map((k) => perChiave.get(k)!).filter(Boolean), ...visibili];

  const attiva = (c: CandidatoRipartizione) => {
    if (inCorso || bloccato) return;
    setImporti((prima) => {
      if (c.key in prima) {
        const { [c.key]: _tolto, ...resta } = prima;
        return resta;
      }
      const usato = Object.values(prima).reduce((t, v) => t + (leggiImporto(v.testo) ?? 0), 0);
      const proposta = Math.max(0, Math.min(c.residuo, Math.round((resto - usato) * 100) / 100));
      return { ...prima, [c.key]: { candidato: c, testo: inTesto(proposta) } };
    });
  };

  const applicaCombinazione = () => {
    if (!combinazione || scelti.length || inCorso || bloccato) return;
    setImporti(Object.fromEntries(combinazione.map((k) => {
      const candidato = perChiave.get(k)!;
      return [k, { candidato, testo: inTesto(candidato.residuo) }];
    })));
  };

  const anteprima = valido ? simula(resto, righe.map(({candidato:c,valore})=>({
    importo:valore!,residuo:c.residuo,prova:c.tipo==="prova_fattura",
  }))) : null;
  const applica = (scelte:RigaRipartizione[])=>{
    if(inCorso||bloccato||scelti.length)return;
    const voci:typeof importi={};
    for (const r of scelte) {
      const c=candidati.find(d=>d.tipo===r.tipo&&d.id===r.id);
      if(!c||!Number.isFinite(r.importo)||r.importo<=0||r.importo>c.residuo||voci[c.key]){
        throw new Error(tr("Controlla importi e documenti. Carica anche le pagine mancanti prima di riprovare."));
      }
      voci[c.key]={candidato:c,testo:inTesto(r.importo)};
    }
    setImporti(prima=>Object.keys(prima).length?prima:voci);
  };
  const conferma = () => {
    if (!valido || inCorso || bloccato) return;
    onConferma(righe.map((r) => ({ tipo: r.candidato.tipo, id: r.candidato.id, importo: r.valore! })), nota.trim(), righe.map(r => r.candidato.titolo));
  };

  return (
    <div className="space-y-3">
      {contesto && <StrumentiQuote ctx={contesto} docs={candidati} applica={applica}
        aggiungi={setCommessa} compatibili={compatibili} filtra={setCompatibili} bloccato={inCorso||bloccato||!!scelti.length&&!valido}
        scelte={righe.map(({candidato:c,valore})=>({id:c.id,tipo:c.tipo,importo:valore??0}))}/>}
      <div className={cn("grid min-w-0 gap-4",contesto&&"lg:grid-cols-2")}>
      <div className="min-w-0 space-y-3">
      {combinazione && !scelti.length && !inCorso && !bloccato && (
        <button
          type="button"
          onClick={applicaCombinazione}
          className="flex w-full items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-xs text-emerald-800 hover:bg-emerald-100"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>
            {tr("{n} {documenti} fanno esattamente {importo}:", { n: combinazione.length, documenti: tr(etichettaDocumenti), importo: fmtEur(resto) })}{" "}
            <strong>{combinazione.map((k) => perChiave.get(k)!.titolo.split(" — ")[0]).join(", ")}</strong>{tr(". Clicca per sceglierle.")}
          </span>
        </button>
      )}

      <TendinaRicerca testo={tr("Cerca numero, nome o importo…")} etichettaCampo={tr("Cerca documenti da collegare")} segnaposto={tr("Cerca numero, nome o importo…")}
        cerca={cerca} onCerca={(v) => { setCommessa([]); setCerca(v); onSearch?.(v); }} caricando={caricando}
        piede={righe.length > 0 && <p className={cn("text-xs tabular-nums", troppo ? "text-destructive" : "text-muted-foreground")}>{tr("{n} selezionati", { n: righe.length })} · {fmtEur(somma)} / {fmtEur(resto)}</p>}>
        {!caricando && inTendina.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{tr("Nessun risultato.")}</p>}
        {inTendina.map((c) => {
          const scelto = c.key in importi;
          return (
            <div key={c.key} className={cn("flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted", scelto && "bg-primary/5")}>
              <Checkbox disabled={inCorso || bloccato} checked={scelto} onCheckedChange={() => attiva(c)} aria-label={tr("Scegli {titolo}", { titolo: String(c.titolo ?? "") })} className="mt-0.5" />
              <button type="button" tabIndex={-1} onClick={() => attiva(c)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{c.titolo}</span>
                    {c.etichetta && <Badge variant="outline" className="shrink-0 text-[10px] font-normal text-muted-foreground">{c.etichetta}</Badge>}
                    {c.punteggio !== undefined && c.punteggio >= 60 && (
                      <Badge variant="outline" className="shrink-0 text-[10px] font-normal">{Math.min(c.punteggio, 100)}%</Badge>
                    )}
                  </span>
                  {(c.sottotitolo || c.motivi?.length) && (
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {[dateItaliane(c.sottotitolo), ...(c.motivi ?? [])].filter(Boolean).join(" · ")}
                    </span>
                  )}
                  {c.tipo === "prova_fattura" && <span className="block text-xs text-muted-foreground">{tr("Importo ancora da documentare in banca")}</span>}
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{fmtEur(c.residuo)}</span>
              </button>
            </div>
          );
        })}
        {!commessa.length && altre && <div className="p-2">{altre}</div>}
      </TendinaRicerca>
      </div>
      <div className="min-w-0 space-y-3">
      {contesto && <GuidaEdile m={contesto.m} n={righe.length}/>}
      {contesto && !righe.length && <p className="text-sm text-muted-foreground">{tr("Seleziona i documenti per simulare pagamenti e residui.")}</p>}

      {righe.length > 0 && (
        <ul className="divide-y rounded-lg border bg-background">
          {righe.map(({ candidato: c, valore }) => {
            const prove=contesto?confronto(contesto.m,c):null;
            const disponibile = Math.max(0, Math.min(Math.round(c.residuo * 100),
              Math.round(avanza * 100) + Math.round((valore ?? 0) * 100))) / 100;
            const dopo = Math.round((c.residuo - (valore ?? 0)) * 100) / 100;
            const fuori = valore === null || valore <= 0 || valore > c.residuo + 0.004;
            return (
              <li key={c.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-[10rem] flex-1">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{c.titolo}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{tr("Residuo")} {fmtEur(c.residuo)}</p>
                  {!fuori && <p className="text-xs font-medium tabular-nums">
                    {c.tipo === "prova_fattura" ? tr("Solo prova bancaria, nessun nuovo incasso")
                      : dopo === 0 ? tr("Saldo completo") : tr("Resta da pagare sul documento {valore}", { valore: fmtEur(dopo) })}
                  </p>}
                  {disponibile > 0 && disponibile !== valore && <button type="button" disabled={inCorso || bloccato}
                    className="min-h-9 text-xs font-medium text-primary underline"
                    aria-label={tr("Usa {valore} per {titolo}", { valore: fmtEur(disponibile), titolo: c.titolo })}
                    onClick={() => cambiaQuota(c, inTesto(disponibile))}>
                    {tr("Usa {valore}", { valore: fmtEur(disponibile) })}
                  </button>}
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <Input disabled={inCorso || bloccato} value={importi[c.key].testo} onChange={(e) => cambiaQuota(c, e.target.value)} inputMode="decimal"
                    aria-label={tr("Importo per {titolo}", { titolo: String(c.titolo ?? "") })} aria-invalid={fuori}
                    className={cn("h-9 w-28 text-right tabular-nums", fuori && "border-destructive")} />
                  <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground" disabled={inCorso} onClick={() => attiva(c)}
                    aria-label={tr("Rimuovi {nome}", { nome: String(c.titolo ?? "") })}><X className="h-4 w-4" /></Button>
                </div>
                {contesto&&prove&&<div className="w-full min-w-0 space-y-2">
                  <p className="text-xs">{prove.soggetto==="uguale"?tr("Nome coincidente"):prove.soggetto==="diverso"?tr("Intestatario diverso"):tr("Nome da verificare")} · {prove.citato?tr("Numero citato"):tr("Numero non rilevato")} · {prove.importo?tr("Importo coincidente"):tr("Importi diversi")}</p>
                  <AnteprimaBanca company={contesto.company} doc={c}/>
                  <MemoriaDocumento company={contesto.company} doc={c} m={contesto.m}/>
                </div>}
              </li>
            );
          })}
        </ul>
      )}

      {contesto&&anteprima&&<section aria-label={tr("Simulazione")} className="rounded-lg border bg-muted/40 p-3 text-sm">
        <h4 className="font-semibold">{tr("Dopo la conferma")}</h4>
        <dl>{[[contesto.m.amount>0?tr("Nuovi incassi"):tr("Nuovi pagamenti"),anteprima.pagamenti],[tr("Prove di pagamenti esistenti"),anteprima.prove],[tr("Residuo documenti selezionati"),anteprima.aperto],[tr("Residuo in banca"),anteprima.banca]].map(([k,v])=>
          <div className="flex justify-between gap-2" key={k}><dt>{k}</dt><dd className="tabular-nums">{fmtEur(Number(v))}</dd></div>)}</dl>
        <small>{tr("Simulazione delle quote, senza registrazioni.")}</small>
      </section>}
      </div></div>
      {righe.length > 0 && avvisi?.(righe.map((r) => r.candidato))}

      {modificata && <div>
        <Label className="text-xs" htmlFor="nota-ripartizione">{tr("Nota (opzionale)")}</Label>
        <Textarea disabled={inCorso || bloccato} id="nota-ripartizione" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} className="text-sm" />
      </div>}

      {/* Ferma in fondo alla finestra: mentre si scorre l'elenco si vedono sempre il totale e «Conferma». */}
      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 border-t bg-background py-2">
        <p role="status" aria-label={tr("Riepilogo delle quote")} aria-atomic="true" className={cn("text-xs", troppo || erroreRiga ? "text-destructive" : "text-muted-foreground")}>
          {erroreRiga
            ? erroreRiga.valore === null
              ? tr("Scrivi un importo valido, per esempio 1.234,50.")
              : tr("Importo non valido su {valore}: al massimo {residuo}.", { valore: String(erroreRiga.candidato.titolo.split(" — ")[0] ?? ""), residuo: fmtEur(erroreRiga.candidato.residuo) })
            : troppo
              ? tr("Stai abbinando {valore} più del movimento.", { valore: fmtEur(-avanza) })
              : righe.length === 0
                ? tr("Da abbinare: {resto}", { resto: fmtEur(resto) })
                : avanza > 0
                  ? tr("Abbinati {somma} · restano {avanza} da abbinare dopo", { somma: fmtEur(somma), avanza: fmtEur(avanza) })
                  : tr("Abbinati {somma} · movimento coperto", { somma: fmtEur(somma) })}
        </p>
        <Button size="sm" onClick={conferma} disabled={!valido || inCorso || bloccato}>
          {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {tr("Conferma")}
        </Button>
      </div>
    </div>
  );
}
