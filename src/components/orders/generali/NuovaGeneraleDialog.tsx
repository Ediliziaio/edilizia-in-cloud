// src/components/orders/generali/NuovaGeneraleDialog.tsx
// Appalto, sviluppo e compravendita: solo quello che serve a far nascere la commessa generale
// (25/12/2026). Il tipo si sceglie prima, in «Nuova commessa»; qui ci sono i suoi campi. Incassi e
// costi stimati non si chiedono più: all'inizio sono numeri tirati a indovinare che poi sembrano veri.
// Si scrivono nel Piano economico, che riparte dalle date e dal prezzo d'acquisto salvati da qui.
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { CampoCreazione, RiquadroCreazione, SiCompilaDopo, TipoScelto } from "@/components/orders/generali/creazione/ElementiCreazione";
import { Label } from "@/components/ui/label";
import { ScegliCliente } from "@/components/orders/generali/ScegliCliente";
import { useAvviaGenerale } from "@/hooks/useAvviaGenerale";
import { usePermissions } from "@/hooks/usePermissions";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { leggiQuanteUnita, unitaDiPartenza } from "@/lib/orders/generali/avvio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";
import { DEFINIZIONI_MODELLI, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";
import { CreaDaDocumenti } from "@/components/orders/generali/daDocumenti/CreaDaDocumenti";
import { tipoDaDocumenti } from "@/lib/orders/generali/daDocumenti/catalogo";
import { ACCEPT_INPUT, MAX_MB_PER_FILE, problemaFile } from "@/lib/commesse/documentiCommessa";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Il tipo scelto nella finestra precedente. */
  iniziale: ModelloGenerale | null;
  /** Torna alla scelta del tipo. */
  onCambiaTipo?: () => void;
}

export function NuovaGeneraleDialog({ open, iniziale, ...resto }: Props) {
  return open && iniziale ? <DialogAperto modello={iniziale} {...resto} /> : null;
}

function DialogAperto({ onOpenChange, modello, onCambiaTipo }: Omit<Props, "open" | "iniziale"> & { modello: ModelloGenerale }) {
  const crea = useAvviaGenerale();
  return (
    <Dialog open onOpenChange={o => { if (!crea.isPending) onOpenChange(o); }}>
      <DialogContent ampiezza="modulo" struttura="contenuta">
        {/* Il modulo nasce a ogni apertura: si riparte sempre da campi vuoti. */}
        <Modulo onOpenChange={onOpenChange} modello={modello} onCambiaTipo={onCambiaTipo} crea={crea} />
      </DialogContent>
    </Dialog>
  );
}

function Modulo({ onOpenChange, modello, onCambiaTipo, crea }: { onOpenChange: (o: boolean) => void; modello: ModelloGenerale; onCambiaTipo?: () => void; crea: ReturnType<typeof useAvviaGenerale> }) {
  const navigate = useNavigate();
  const tr = useT();
  const fileContrattoRef = useRef<HTMLInputElement>(null);
  // Il piano è dentro il permesso sui margini: a chi non lo ha non si dice di compilarlo.
  const permessi = usePermissions();
  const vedePiano = !!permessi.canViewMargins || !!permessi.isAdmin;
  const [codice, setCodice] = useState("");
  const [nome, setNome] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [valoreTesto, setValoreTesto] = useState("");
  const [quanteTesto, setQuanteTesto] = useState("");
  const [fileContratto, setFileContratto] = useState<File | null>(null);
  const [erroreContratto, setErroreContratto] = useState<string | null>(null);
  const [tipoAppalto, setTipoAppalto] = useState<"" | "Pubblico" | "Privato">("");
  const [indirizzo, setIndirizzo] = useState("");
  const [inizio, setInizio] = useState("");
  const [prezzoTesto, setPrezzoTesto] = useState("");
  const [rogito, setRogito] = useState("");
  // Commessa generale dai documenti (docs/piano-commessa-generale-da-documenti.md): con
  // ?prova-lettura=1 c'è anche la lettura di prova, con documenti e cifre inventati.
  const [cercaParametri] = useSearchParams();
  const provaLettura = cercaParametri.get("prova-lettura") === "1";

  const def = DEFINIZIONI_MODELLI[modello];
  const appalto = modello === "appalto";
  const compravendita = modello === "compravendita";
  const conUnita = modello === "sviluppo" || compravendita;
  const valore = valoreTesto.trim() === "" ? null : leggiImporto(valoreTesto);
  const valoreSbagliato = valoreTesto.trim() !== "" && (valore === null || valore < 0);
  const quante = conUnita ? leggiQuanteUnita(quanteTesto) : 0;
  const prezzo = prezzoTesto.trim() === "" ? null : leggiImporto(prezzoTesto);
  const prezzoSbagliato = prezzoTesto.trim() !== "" && (prezzo === null || prezzo < 0);
  // Un appalto senza committente non si fattura: lo chiede il modello (DEFINIZIONI_MODELLI).
  const mancano = [
    ...(nome.trim() ? [] : [tr("il nome")]),
    ...(appalto && !clienteId ? [tr("il committente")] : []),
  ];
  const daCorreggere = valoreSbagliato || prezzoSbagliato || quante === null || (appalto && !!erroreContratto);
  const puoCreare = mancano.length === 0 && !daCorreggere && !crea.isPending;

  /** I dati chiesti qui vanno nella scheda «Dati»: solo quelli scritti. */
  const datiIniziali = (): Record<string, unknown> => {
    const d: Record<string, unknown> = {};
    if (indirizzo.trim()) d.indirizzo = indirizzo.trim();
    if (inizio) d.inizio = inizio;
    if (appalto && tipoAppalto) d.appalto = { tipo: tipoAppalto };
    if (compravendita && (indirizzo.trim() || prezzo || rogito)) {
      d.immobile = { indirizzo: indirizzo.trim() || null, prezzo: prezzo || null, data_rogito: rogito || null };
    }
    return d;
  };

  const conferma = () => {
    if (!puoCreare) return;
    crea.mutate(
      {
        nuova: { modello, ...(codice.trim() ? { codice: codice.trim() } : {}), nome: nome.trim(), clienteId, valore: appalto ? valore : null },
        unita: unitaDiPartenza(quante ?? 0),
        voci: null,
        dati: datiIniziali(),
        ...(appalto && fileContratto ? { contratto: fileContratto } : {}),
      },
      {
        onSuccess: ({ id, rimasti }) => {
          if (rimasti.length > 0) {
            toast.warning(tr("Commessa generale creata"), { description: tr("Non sono riuscito a preparare {cosa}: completa dalla sua pagina, senza creare un'altra commessa.", { cosa: rimasti.map((x) => (x === "unita" ? tr("le unità") : x === "piano" ? tr("il piano") : x === "contratto" ? tr("il documento del contratto") : tr("i dati"))).join(` ${tr("e")} `) }) });
          } else {
            toast.success(tr("Commessa generale creata"));
          }
          onOpenChange(false);
          navigate(`/azienda/ordini/${id}${appalto && fileContratto ? "?scheda=contratto" : ""}`);
        },
        onError: (e) => toast.error(messaggioGenerale(e, "la commessa generale")),
      },
    );
  };

  const facoltativo = tr("(facoltativo)");
  const campoCliente = (
    <CampoCreazione id="generale-cliente" etichetta={tr(def.cliente.etichetta)} obbligatorio={appalto}
      aiuto={appalto ? tr("Non c'è in anagrafica? Crealo con «Nuovo».") : tr("Se l'operazione è della tua azienda, lascia vuoto.")}>
      <ScegliCliente id="generale-cliente" valore={clienteId} onCambia={setClienteId} consentiNuovo />
    </CampoCreazione>
  );
  const campoCodice = (
    <CampoCreazione id="generale-codice" etichetta={tr("Codice commessa")}>
      <Input id="generale-codice" value={codice} onChange={(e) => setCodice(e.target.value)} placeholder={tr("Automatico")} />
    </CampoCreazione>
  );
  const campoInizio = (etichetta: string) => (
    <CampoCreazione id="generale-inizio" etichetta={etichetta}>
      <Input id="generale-inizio" type="date" value={inizio} onChange={(e) => setInizio(e.target.value)} />
    </CampoCreazione>
  );
  const dopo: [string, string][] = appalto
    ? [[tr("Contratto"), tr("ribasso, SAL, garanzie e lettura con l'AI")], ...(vedePiano ? [[tr("Piano economico"), tr("budget dei costi, anche da Excel")] as [string, string]] : []), [tr("Dati"), tr("CIG, CUP, RUP e referenti")]]
    : [...(vedePiano ? [[tr("Piano economico"), tr("incassi e costi previsti, anche da Excel")] as [string, string]] : []), [tr("Unità e vendite"), tr("nomi, superfici e prezzi")], [tr("Dati"), compravendita ? tr("catasto, lavori, tecnici e rivendita") : tr("acquisto, titolo edilizio e tecnici")]];

  return (
    <>
      <DialogHeader>
        <DialogTitle>{tr("Nuova commessa generale")}</DialogTitle>
        <DialogDescription className="sr-only">{tr("Bastano pochi dati: il resto si completa dalla sua pagina.")}</DialogDescription>
      </DialogHeader>

      <form className="commessa-modal-form" aria-busy={crea.isPending} onSubmit={(e) => { e.preventDefault(); conferma(); }}>
        <DialogBody>
          <fieldset disabled={crea.isPending} className="min-w-0 space-y-4">
            <TipoScelto modello={modello} onCambia={onCambiaTipo} disabled={crea.isPending} />
            <div className="grid items-start gap-4 md:grid-cols-2">
              <RiquadroCreazione titolo={tr("Dati principali")}>
                <CampoCreazione id="generale-nome" etichetta={tr("Nome")} obbligatorio>
                  <Input id="generale-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tr(def.esempio)} autoFocus />
                </CampoCreazione>
                {appalto && campoCliente}
                <CampoCreazione id="generale-indirizzo"
                  etichetta={compravendita ? tr("Indirizzo dell'immobile") : appalto ? tr("Indirizzo del cantiere") : tr("Indirizzo dell'area")}>
                  <CampoIndirizzo id="generale-indirizzo" value={indirizzo} onChange={setIndirizzo} placeholder={tr("Via, numero, comune")} />
                </CampoCreazione>
                {appalto && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label id="generale-tipo-appalto">{tr("Tipo di appalto")}</Label>
                      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-labelledby="generale-tipo-appalto">
                        {(["Pubblico", "Privato"] as const).map((x) => (
                          <button key={x} type="button" role="radio" aria-checked={tipoAppalto === x} onClick={() => setTipoAppalto(tipoAppalto === x ? "" : x)}
                            className={cn("h-10 rounded-md border px-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", tipoAppalto === x ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground hover:border-primary/50")}>
                            {x === "Pubblico" ? tr("Pubblico") : tr("Privato")}
                          </button>
                        ))}
                      </div>
                    </div>
                    {campoInizio(tr("Consegna lavori"))}
                  </div>
                )}
                {conUnita && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <CampoCreazione id="generale-quante"
                      etichetta={tr("Quante unità?")}
                      errore={quante === null ? tr("Scrivi un numero da 1 a 100.") : null}
                      aiuto={quante === 1 ? tr("Prepariamo l'unità A1.")
                        : quante ? tr("Prepariamo le unità A1…A{n}.", { n: quante })
                          : compravendita ? tr("1 se lo rivendi intero.") : tr("Puoi aggiungerle dopo.")}>
                      <Input id="generale-quante" inputMode="numeric" value={quanteTesto} onChange={(e) => setQuanteTesto(e.target.value)}
                        placeholder={compravendita ? tr("es. 2") : tr("es. 6")} aria-invalid={quante === null || undefined} aria-describedby="generale-quante-aiuto" />
                    </CampoCreazione>
                    {compravendita ? campoCodice : campoInizio(tr("Inizio lavori"))}
                  </div>
                )}
                {compravendita && campoCliente}
              </RiquadroCreazione>

              <div className="min-w-0 space-y-4">
                {appalto && (
                  <RiquadroCreazione titolo={tr("Contratto")} nota={facoltativo}>
                    <CampoCreazione id="generale-valore" etichetta={tr(def.valore.etichetta)} nota={tr("(al netto dell'IVA)")}
                      errore={valoreSbagliato ? tr("Scrivi un importo, ad esempio 3.000.000 o 2500,50.") : null}
                      aiuto={tr("Se non lo sai ancora, lascia vuoto.")}>
                      <Input id="generale-valore" inputMode="decimal" value={valoreTesto} onChange={(e) => setValoreTesto(e.target.value)}
                        placeholder={tr("es. 3.000.000")} aria-invalid={valoreSbagliato || undefined} aria-describedby="generale-valore-aiuto" />
                    </CampoCreazione>
                    <CampoCreazione id="generale-file-contratto" etichetta={tr("Contratto d’appalto originale")} errore={erroreContratto}
                      aiuto={tr("PDF, firmati e altri formati, fino a {mb} MB.", { mb: MAX_MB_PER_FILE })}>
                      <div className="flex gap-1.5">
                        <Input ref={fileContrattoRef} id="generale-file-contratto" type="file" accept={ACCEPT_INPUT} className="min-w-0 flex-1" aria-describedby="generale-file-contratto-aiuto" aria-invalid={!!erroreContratto} onChange={e => {
                          const file = e.target.files?.[0] ?? null;
                          const errore = file ? problemaFile(file) : null;
                          setErroreContratto(errore); setFileContratto(errore ? null : file);
                        }} />
                        {(fileContratto || erroreContratto) && <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={tr("Rimuovi file selezionato")} onClick={() => { setFileContratto(null); setErroreContratto(null); if (fileContrattoRef.current) fileContrattoRef.current.value = ""; }}><X className="h-4 w-4" aria-hidden="true" /></Button>}
                      </div>
                    </CampoCreazione>
                    {campoCodice}
                  </RiquadroCreazione>
                )}
                {compravendita && (
                  <RiquadroCreazione titolo={tr("Acquisto e lavori")} nota={facoltativo}>
                    <CampoCreazione id="generale-prezzo" etichetta={tr("Prezzo d'acquisto")} nota={tr("(al netto dell'IVA)")}
                      errore={prezzoSbagliato ? tr("Scrivi un importo, ad esempio 185.000.") : null} aiuto={vedePiano ? tr("Diventa la voce d'acquisto del piano.") : ""}>
                      <Input id="generale-prezzo" inputMode="decimal" value={prezzoTesto} onChange={(e) => setPrezzoTesto(e.target.value)} placeholder={tr("es. 185.000")} aria-invalid={prezzoSbagliato || undefined} aria-describedby="generale-prezzo-aiuto" />
                    </CampoCreazione>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <CampoCreazione id="generale-rogito" etichetta={tr("Rogito d'acquisto")}>
                        <Input id="generale-rogito" type="date" value={rogito} onChange={(e) => setRogito(e.target.value)} />
                      </CampoCreazione>
                      <CampoCreazione id="generale-inizio" etichetta={tr("Inizio lavori")}>
                        <Input id="generale-inizio" type="date" value={inizio} onChange={(e) => setInizio(e.target.value)} />
                      </CampoCreazione>
                    </div>
                  </RiquadroCreazione>
                )}
                {modello === "sviluppo" && <RiquadroCreazione titolo={tr("Società e codice")} nota={facoltativo}>{campoCliente}{campoCodice}</RiquadroCreazione>}
                <SiCompilaDopo voci={dopo} />
              </div>
            </div>
            {/* Condominio e manutenzioni non hanno documenti da leggere: il catalogo ne prevede solo per questi tre. */}
            {(appalto || conUnita) && <CreaDaDocumenti tipo={tipoDaDocumenti(modello, tipoAppalto)} prova={provaLettura} onCreata={() => onOpenChange(false)} />}
          </fieldset>
        </DialogBody>
        <DialogFooter className="gap-2">
          <p role="status" className="mr-auto min-h-5 self-center text-sm text-muted-foreground">
            {crea.isPending ? (fileContratto ? tr("Creazione della commessa e archiviazione del contratto originale in corso…") : "")
              : mancano.length > 0 ? tr("Per creare manca {cosa}.", { cosa: mancano.join(` ${tr("e")} `) }) : ""}
          </p>
          <Button type="button" variant="outline" disabled={crea.isPending} onClick={() => onOpenChange(false)}>{tr("Annulla")}</Button>
          <Button type="submit" disabled={!puoCreare}>
            {crea.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {tr("Crea commessa generale")}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
