import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { pagatoSal, residuoSal } from "@/lib/subappaltatori/importiSal";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useState, useRef, type ReactNode } from "react";
import { format, parseISO, differenceInCalendarDays } from "date-fns";
import { ArrowUpRight, FileText, ShieldCheck, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { euroSub } from "@/lib/subappaltatori/lavoriMisure";
import type {
  SALSubappaltatore,
  RitenutaGaranzia,
  StatoSALSub,
} from "@/types/subappaltatori";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";


/** Telefono: pulsanti su due colonne, il principale in basso a destra (da solo, a tutta larghezza). */
const AZIONI_FINESTRA = "max-sm:grid max-sm:grid-cols-2 sm:justify-between";
const GRUPPO_AZIONI = "flex flex-wrap gap-2 max-sm:contents max-sm:[&>*:last-child:nth-child(even)]:col-span-2";

const statiSAL: Record<StatoSALSub, string> = {
  ricevuto: "Ricevuto",
  verificato: "Verificato",
  pagato: "Pagato",
  contestato: "Contestato",
};
const originiSAL = {
  preparato_impresa: "Preparato dalla nostra impresa",
  ricevuto_dalla_ditta: "Ricevuto dalla ditta",
  da_misure: "Calcolato dalle misure verificate",
};
/** «Ricevuto» su un SAL scritto da noi direbbe che l'ha mandato la ditta. */
const nomeStato = (s: SALSubappaltatore) =>
  s.stato === "ricevuto" && s.origine === "preparato_impresa" ? "Preparato da noi · da verificare" : statiSAL[s.stato];
const statiRitenuta = {
  trattenuta: "Trattenuta",
  svincolata: "Svincolata",
  persa: "Persa",
  annullata: "Annullata",
};
const data = (valore: string | null) =>
  valore
    ? format(parseISO(valore), "dd MMM yyyy", { locale: dateFnsCampo() })
    : "Da indicare";

function Stato({ stato, children }: { stato: string; children: ReactNode }) {
  return (
    <Badge
      variant="outline"
      className={`shrink-0 ${stato === "pagato" || stato === "svincolata" ? "border-green-200 bg-green-50 text-green-800" : stato === "contestato" || stato === "persa" ? "border-red-200 bg-red-50 text-red-800" : "bg-muted/50"}`}
    >
      {children}
    </Badge>
  );
}

function Importo({
  titolo,
  valore,
  nota,
}: {
  titolo: string;
  valore: number;
  nota?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border bg-background p-3">
      <p className="text-xs text-muted-foreground">{titolo}</p>
      <p className="mt-1 break-words text-lg font-semibold tabular-nums">
        {euroSub(valore)}
      </p>
      {nota && <p className="mt-1 text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}

function Numero({ titolo, valore, nota, evidenza }: { titolo: string; valore: number; nota?: string; evidenza?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{titolo}{nota && <span className="sr-only"> ({nota})</span>}</dt>
      <dd className={`mt-1 break-words text-sm font-semibold tabular-nums ${evidenza && valore > 0.005 ? "text-amber-700" : ""}`}>{euroSub(valore)}</dd>
    </div>
  );
}

function Filtri({
  ricerca,
  onRicerca,
  stato,
  onStato,
  stati,
}: {
  ricerca: string;
  onRicerca: (v: string) => void;
  stato: string;
  onStato: (v: string) => void;
  stati: Record<string, string>;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-background p-3 sm:flex-row">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          aria-label={t("Cerca nella contabilità")}
          placeholder={t("Cerca numero, data o note…")}
          className="pl-9"
          value={ricerca}
          onChange={(e) => onRicerca(e.target.value)}
        />
      </div>
      <UniformSelect
        aria-label={t("Filtra per stato")}
        className="h-10 rounded-md border bg-background px-3 text-sm"
        value={stato}
        onChange={(e) => onStato(e.target.value)}
      >
        <option value="tutti">{t("Tutti gli stati")}</option>
        {Object.entries(stati).map(([v, label]) => (
          <option key={v} value={v}>
            {t(label)}
          </option>
        ))}
      </UniformSelect>
    </div>
  );
}

function NessunRisultato({ onReset }: { onReset: () => void }) {
  const t = useT();
  return (
    <div className="rounded-lg border border-dashed p-8 text-center">
      <p className="text-sm text-muted-foreground">
        {t("Nessun risultato con questi filtri.")}
      </p>
      <Button variant="link" onClick={onReset}>
        {t("Reimposta filtri")}
      </Button>
    </div>
  );
}

export function SALContabilita({
  sal,
  contratto,
  canWrite,
  approvazioneInCorso,
  contrattoInBozza = false,
  onApriContratto,
  onVerbale,
  onApprova,
  onContesta,
  onPagamento,
}: {
  sal: SALSubappaltatore[];
  contratto: string;
  canWrite: boolean;
  approvazioneInCorso: boolean;
  /** Contratto in bozza e non firmato: il SAL si legge e si contesta, ma non si approva. */
  contrattoInBozza?: boolean;
  onApriContratto?: () => void;
  onVerbale: (sal: SALSubappaltatore) => void;
  onApprova: (sal: SALSubappaltatore) => void;
  onContesta: (sal: SALSubappaltatore) => void;
  onPagamento: (sal: SALSubappaltatore) => void;
}) {
  const t = useT();
  const [selezionato, setSelezionato] = useState<string | null>(null);
  const apertura = useRef<HTMLButtonElement | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [stato, setStato] = useState("tutti");
  const corrente = sal.find((s) => s.id === selezionato);
  const validi = sal.filter((s) => s.stato !== "contestato");
  const somma = (
    righe: SALSubappaltatore[],
    campo: "importo_lordo" | "ritenuta_importo" | "importo_netto",
  ) => righe.reduce((acc, r) => acc + Number(r[campo] || 0), 0);
  const filtrati = sal
    .filter(
      (s) =>
        (stato === "tutti" || s.stato === stato) &&
        `${s.numero_sal} ${s.data_emissione} ${data(s.data_emissione)} ${s.note ?? ""}`
          .toLowerCase()
          .includes(ricerca.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        b.data_emissione.localeCompare(a.data_emissione) ||
        b.numero_sal - a.numero_sal,
    );
  return (
    <div className="space-y-4">
      <FasciaNumeri>
      <Dato nome={t("Lordo SAL")} valore={euroSub(somma(validi,"importo_lordo"))} />
      <Dato nome={t("Ritenute")} valore={euroSub(somma(validi,"ritenuta_importo"))} />
      <Dato nome={t("Pagato")} valore={euroSub(validi.reduce((sum,s)=>sum+pagatoSal(s),0))} />
      <Dato nome={t("Da pagare")} valore={euroSub(validi.reduce((sum,s)=>sum+residuoSal(s),0))} tono="fare" />
      </FasciaNumeri>
      <div className="rounded-xl border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span>{t("Totali del contratto")}</span>
          {Object.entries(statiSAL).map(([v,label])=>{
            const n=sal.filter(x=>x.stato===v).length;
            if(!n)return null;
            return <button type="button" key={v} aria-pressed={stato===v}
              className="rounded-md border px-2.5 py-1.5 font-medium text-foreground hover:bg-muted aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-primary/10 aria-pressed:text-primary"
              onClick={()=>{setStato(stato===v?"tutti":v);setRicerca("")}}>
              {/* «Ricevuto» vale solo se li ha mandati tutti la ditta. */}
              {v==="ricevuto"&&sal.some(x=>x.stato===v&&x.origine&&x.origine!=="ricevuto_dalla_ditta")?t("Da verificare"):t(label)} · {n}
            </button>
          })}
          {sal.length!==validi.length&&<span>{t("I SAL contestati sono esclusi dai totali.")}</span>}
          {stato!=="tutti"&&<Button size="sm" variant="link" onClick={()=>setStato("tutti")}>{t("Tutti gli stati")}</Button>}
        </div>
      </div>
      {/* Con uno o due SAL cercare non serve: si leggono a colpo d'occhio. */}
      {sal.length > 2 && <>
        <Filtri
          ricerca={ricerca}
          onRicerca={setRicerca}
          stato={stato}
          onStato={setStato}
          stati={statiSAL}
        />
        <p className="text-xs text-muted-foreground">{t("{n} di {n2} SAL", { n: filtrati.length, n2: sal.length })}</p>
      </>}
      {filtrati.length === 0 ? (
        <NessunRisultato
          onReset={() => {
            setRicerca("");
            setStato("tutti");
          }}
        />
      ) : (
        <ul aria-label={t("SAL del contratto")} className="space-y-3">
          {filtrati.map(s=>{
            const residuo=residuoSal(s),pagato=pagatoSal(s);
            const parziale=s.stato==="verificato"&&pagato>0&&residuo>0;
            return <li key={s.id} className="min-w-0 overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button type="button" aria-label={t("Apri SAL {numero_sal}",{numero_sal:String(s.numero_sal)})} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    onClick={event=>{apertura.current=event.currentTarget;setSelezionato(s.id)}}>
                    {t("SAL #{numero_sal}",{numero_sal:String(s.numero_sal)})}<ArrowUpRight className="size-4" aria-hidden="true"/>
                  </button>
                  <span className="text-sm text-muted-foreground">{data(s.data_emissione)}</span>
                  <Stato stato={s.stato}>{parziale?t("Pagamento parziale"):t(nomeStato(s))}</Stato>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" aria-label={t("Verbale del SAL {numero_sal}",{numero_sal:String(s.numero_sal)})} onClick={()=>onVerbale(s)}><FileText className="mr-1.5 size-4"/>{t("Verbale")}</Button>
                  {canWrite&&s.stato==="verificato"&&residuo>0&&<Button size="sm" onClick={()=>onPagamento(s)}>{t("Registra versamento")}</Button>}
                  <Button size="sm" variant={canWrite&&s.stato==="ricevuto"?"default":"outline"} onClick={e=>{apertura.current=e.currentTarget;setSelezionato(s.id)}}>{canWrite&&s.stato==="ricevuto"?t("Verifica SAL"):t("Dettagli")}</Button>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t bg-muted/25 px-4 py-3 md:grid-cols-5">
                <Numero titolo={t("Lordo")} valore={Number(s.importo_lordo)}/>
                <Numero titolo={t("Ritenuta")+" ("+s.ritenuta_pct+"%)"} valore={Number(s.ritenuta_importo)}/>
                <Numero titolo={t("Netto")} valore={Number(s.importo_netto)}/>
                <Numero titolo={t("Pagato")} valore={pagato}/>
                {s.stato==="contestato"?<div><dt className="text-xs text-muted-foreground">{t("Da pagare")}</dt><dd>—</dd></div>:<Numero titolo={t("Da pagare")} valore={residuo} evidenza/>}
              </dl>
              {s.stato==="ricevuto"&&<p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("In attesa di verifica. Il pagamento si registra dopo l’approvazione.")}</p>}
              {s.stato==="contestato"&&s.note&&<p className="line-clamp-2 break-words border-t px-4 py-2 text-sm">{s.note}</p>}
            </li>
          })}
        </ul>
      )}
      <Dialog
        open={!!corrente}
        onOpenChange={(open) => {
          if (!open) setSelezionato(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            apertura.current?.focus();
          }}
          struttura="contenuta"
          className="flex max-h-[90dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0"
        >
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("SAL #{numero_sal}", { numero_sal: String(corrente?.numero_sal ?? "") })}</DialogTitle>
            <DialogDescription>
              {contratto} · {corrente && data(corrente.data_emissione)}
            </DialogDescription>
          </DialogHeader>
          {corrente && (
            <>
              <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2"><Stato stato={corrente.stato}>{t(nomeStato(corrente))}</Stato>{corrente.origine&&<span className="text-sm text-muted-foreground">{t(originiSAL[corrente.origine])}</span>}</div>
                  {corrente.stato!=="contestato"&&<strong className="text-sm tabular-nums">{t("Da pagare")} · {euroSub(residuoSal(corrente))}</strong>}
                </div>
                {corrente.stato==="ricevuto"&&(contrattoInBozza
                  ? <div role="note" id="sal-contratto-in-bozza" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      <p className="min-w-0 flex-1 basis-56">{t("Il contratto con la ditta è ancora in bozza: fallo firmare, poi approva il SAL.")}</p>
                      {onApriContratto&&<Button size="sm" variant="outline" onClick={onApriContratto}>{t("Apri contratto")}</Button>}
                    </div>
                  : <p className="text-sm">{t("Controlla importi, note e verbale. Puoi approvare il SAL oppure contestarlo indicando il motivo.")}</p>)}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Importo
                    titolo={t("Lordo")}
                    valore={Number(corrente.importo_lordo)}
                  />
                  <Importo
                    titolo={t("Ritenuta di garanzia ({ritenuta_pct}%)", { ritenuta_pct: String(corrente.ritenuta_pct ?? "") })}
                    valore={Number(corrente.ritenuta_importo)}
                  />
                  <Importo
                    titolo={t("Netto SAL")}
                    valore={Number(corrente.importo_netto)}
                  />
                </div>
                {pagatoSal(corrente)>0 && corrente.stato!=="pagato" && <p className="rounded-lg border bg-blue-50 p-3 text-sm">{t("Pagato {valore} · Residuo {valore2}", { valore: euroSub(pagatoSal(corrente)), valore2: euroSub(residuoSal(corrente)) })}</p>}
                {corrente.stato === "pagato" ? (
                  <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
                    <p className="font-medium">{t("Pagamento registrato · {data_pagamento}", { data_pagamento: String(data(corrente.data_pagamento) ?? "") })}</p>
                    <dl className="mt-3 space-y-2">
                      <div>
                        <dt className="text-xs">{t("Modalità")}</dt>
                        <dd>
                          {corrente.payment_method?.replaceAll("_", " ") ||
                            t("Non indicata")}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs">{t("Riferimento")}</dt>
                        <dd className="break-words">
                          {corrente.payment_reference || t("Non indicato")}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
                    {corrente.stato === "contestato"
                      ? t("SAL contestato: escluso dai totali del maturato e del netto non pagato.")
                      : t("Il netto SAL è distinto da fatture, esigibilità e pagamento. Registra soltanto pagamenti già eseguiti.")}
                  </p>
                )}
                {corrente.note && (
                  <section>
                    <h3 className="text-sm font-medium">{t("Note")}</h3>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {corrente.note}
                    </p>
                  </section>
                )}
              </div>
              <DialogFooter className={AZIONI_FINESTRA}>
                <Button variant="outline" onClick={() => setSelezionato(null)}>
                  {t("Torna ai SAL")}
                </Button>
                <div className={GRUPPO_AZIONI}>
                  <Button variant="outline" onClick={() => onVerbale(corrente)}>
                    <FileText className="mr-2 h-4 w-4" />
                    {t("Verbale e allegati")}
                  </Button>
                  {canWrite && corrente.stato === "ricevuto" && (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => onContesta(corrente)}
                      >
                        {t("Contesta")}
                      </Button>
                      <Button
                        disabled={approvazioneInCorso || contrattoInBozza}
                        aria-describedby={contrattoInBozza ? "sal-contratto-in-bozza" : undefined}
                        onClick={() => onApprova(corrente)}
                      >
                        {approvazioneInCorso ? t("Verifica…") : t("Approva SAL")}
                      </Button>
                    </>
                  )}
                  {canWrite && corrente.stato === "verificato" && residuoSal(corrente)>0 && (
                    <Button onClick={() => onPagamento(corrente)}>
                      {t("Registra pagamento")}
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RitenuteContabilita({
  ritenute,
  sal,
  contratto,
  canRelease,
  onSvincola,
  onVerbale,
}: {
  ritenute: RitenutaGaranzia[];
  sal: SALSubappaltatore[];
  contratto: string;
  canRelease: boolean;
  onSvincola: (id: string) => void;
  onVerbale: (sal: SALSubappaltatore) => void;
}) {
  const t = useT();
  const [selezionato, setSelezionato] = useState<string | null>(null);
  const apertura = useRef<HTMLButtonElement | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [stato, setStato] = useState("tutti");
  const corrente = ritenute.find((r) => r.id === selezionato);
  const salCollegato = corrente && sal.find((s) => s.id === corrente.sal_id);
  const trattenute = ritenute.filter((r) => r.stato === "trattenuta");
  const imminenti = trattenute.filter(
    (r) =>
      r.data_svincolo_prevista &&
      differenceInCalendarDays(
        parseISO(r.data_svincolo_prevista),
        new Date(),
      ) <= 30,
  );
  const filtrate = ritenute.filter(
    (r) =>
      (stato === "tutti" || r.stato === stato) &&
      `${sal.find((s) => s.id === r.sal_id)?.numero_sal ?? ""} ${r.data_svincolo_prevista ?? ""} ${r.note ?? ""} ${euroSub(Number(r.importo))}`
        .toLowerCase()
        .includes(ricerca.trim().toLowerCase()),
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Importo
          titolo={t("Registro: trattenute")}
          valore={trattenute.reduce((a, r) => a + Number(r.importo), 0)}
          nota={t("{n} registrazioni", { n: trattenute.length })}
        />
        <Importo
          titolo={t("Registro: svincolate")}
          valore={ritenute
            .filter((r) => r.stato === "svincolata")
            .reduce((a, r) => a + Number(r.importo), 0)}
          nota={t("Lo svincolo non è un pagamento")}
        />
        <div className="rounded-lg border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("Date previste da verificare")}
          </p>
          <p className="mt-1 text-lg font-semibold">{imminenti.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("Entro 30 giorni o già trascorse · nessun automatismo")}
          </p>
        </div>
      </div>
      <Filtri
        ricerca={ricerca}
        onRicerca={setRicerca}
        stato={stato}
        onStato={setStato}
        stati={statiRitenuta}
      />
      <p className="text-xs text-muted-foreground">{t("{n} di {n2} registrazioni · seleziona una ritenuta per i dettagli", { n: filtrate.length, n2: ritenute.length })}</p>
      {filtrate.length === 0 ? (
        <NessunRisultato
          onReset={() => {
            setRicerca("");
            setStato("tutti");
          }}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtrate.map((r) => {
            const collegato = sal.find((s) => s.id === r.sal_id);
            const scaduta =
              r.stato === "trattenuta" &&
              r.data_svincolo_prevista &&
              differenceInCalendarDays(
                parseISO(r.data_svincolo_prevista),
                new Date(),
              ) < 0;
            return (
              <button
                type="button"
                key={r.id}
                aria-label={t("Apri ritenuta {rif}", { rif: collegato ? `SAL ${collegato.numero_sal}` : euroSub(Number(r.importo)) })}
                onClick={(event) => {
                  apertura.current = event.currentTarget;
                  setSelezionato(r.id);
                }}
                className="rounded-xl border bg-background p-4 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-lg font-semibold tabular-nums">
                    {euroSub(Number(r.importo))}
                  </p>
                  <Stato stato={r.stato}>{t(statiRitenuta[r.stato])}</Stato>
                </div>
                <p className="mt-2 text-sm">
                  {collegato
                    ? t("SAL #{numero_sal} · {data_emissione}", { numero_sal: String(collegato.numero_sal ?? ""), data_emissione: String(data(collegato.data_emissione) ?? "") })
                    : t("SAL di origine non disponibile")}
                </p>
                <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3 text-xs">
                  <span
                    className={
                      scaduta ? "text-amber-800" : "text-muted-foreground"
                    }
                  >
                    {r.stato === "svincolata"
                      ? t("Svincolata · {data_svincolo_effettiva}", { data_svincolo_effettiva: String(data(r.data_svincolo_effettiva) ?? "") })
                      : `${t("Data prevista · {data}", { data: data(r.data_svincolo_prevista) })}${scaduta ? ` ${t("· da verificare")}` : ""}`}
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0" />
                </div>
              </button>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!corrente}
        onOpenChange={(open) => {
          if (!open) setSelezionato(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            apertura.current?.focus();
          }}
          struttura="contenuta"
          className="flex max-h-[90dvh] max-w-xl flex-col gap-0 overflow-hidden p-0"
        >
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("Ritenuta di garanzia")}</DialogTitle>
            <DialogDescription>
              {contratto}
              {salCollegato ? ` ${t("· SAL #{numero_sal}", { numero_sal: String(salCollegato.numero_sal ?? "") })}` : ""}
            </DialogDescription>
          </DialogHeader>
          {corrente && (
            <>
              <div className="space-y-4 overflow-y-auto p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-2xl font-semibold tabular-nums">
                    {euroSub(Number(corrente.importo))}
                  </p>
                  <Stato stato={corrente.stato}>
                    {t(statiRitenuta[corrente.stato])}
                  </Stato>
                </div>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("Data di svincolo prevista")}
                    </dt>
                    <dd className="mt-1 text-sm">
                      {data(corrente.data_svincolo_prevista)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("Data di svincolo effettiva")}
                    </dt>
                    <dd className="mt-1 text-sm">
                      {data(corrente.data_svincolo_effettiva)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("Registrata il")}
                    </dt>
                    <dd className="mt-1 text-sm">
                      {data(corrente.created_at)}
                    </dd>
                  </div>
                </dl>
                {corrente.note && (
                  <section>
                    <h3 className="text-sm font-medium">{t("Note e riferimenti")}</h3>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {corrente.note}
                    </p>
                  </section>
                )}
                <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
                  {t("Lo svincolo richiede la verifica dei presupposti e un riferimento documentale. La data prevista non autorizza lo svincolo e non registra un pagamento.")}
                </p>
              </div>
              <DialogFooter className={AZIONI_FINESTRA}>
                <Button variant="outline" onClick={() => setSelezionato(null)}>
                  {t("Torna alle ritenute")}
                </Button>
                <div className={GRUPPO_AZIONI}>
                  {salCollegato && (
                    <Button
                      variant="outline"
                      onClick={() => onVerbale(salCollegato)}
                    >
                      <FileText className="mr-2 h-4 w-4" />
                      {t("Verbale SAL")}
                    </Button>
                  )}
                  {canRelease && corrente.stato === "trattenuta" && (
                    <Button onClick={() => onSvincola(corrente.id)}>
                      <ShieldCheck className="mr-2 h-4 w-4" />
                      {t("Gestisci svincolo")}
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
