// src/components/orders/generali/contratto/LetteraTrasmissione.tsx
// La lettera che accompagna il SAL all'ente: a sinistra dati e testo (editor), a destra la lettera
// come uscirà. Gli importi non si scrivono: vengono dal SAL e dal contratto, sempre uguali al verbale.
// Escono la stampa (e da lì il PDF) e un file Word da ritoccare fuori dall'app.
import { useEffect, useMemo, useState } from "react";
import { FileDown, Loader2, Mail, Printer, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale as DialogContent } from "@/components/orders/generali/design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useAziendaLettera, useClienteLettera, useLettereGenerale, useSalvaLettera } from "@/hooks/useLetteraSal";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { oggiIso, valoreContratto, type DatiContratto, type SalContratto } from "@/lib/orders/generali/contratto";
import {
  completaLettera, htmlLettera, letteraPredefinita, nomeFileLettera, numeriLettera, testiPredefiniti,
  type CommessaLettera, type ContrattoLettera, type LetteraTrasmissione as Lettera, type SalLettera,
} from "@/lib/orders/generali/letteraTrasmissione";
import { Campo, CampoNumero } from "./campi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il SAL di contratto della generale: i dati del contratto vengono dalla scheda Contratto. */
export function BottoneLettera({ generaleId, sal, dati, commessa, puoModificare }: {
  generaleId: string; sal: SalContratto; dati: DatiContratto; commessa: CommessaLettera; puoModificare: boolean;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAperta(true)}>
        <Mail className="mr-1.5 h-3.5 w-3.5" /> {t("Lettera di trasmissione")}
      </Button>
      <LetteraSalContratto generaleId={generaleId} sal={aperta ? sal : null} dati={dati} commessa={commessa}
        puoModificare={puoModificare} onChiusa={() => setAperta(false)} />
    </>
  );
}

/** La lettera del SAL di contratto, aperta finché `sal` non è null (anche subito dopo la creazione). */
export function LetteraSalContratto({ generaleId, sal, dati, commessa, puoModificare, onChiusa }: {
  generaleId: string; sal: SalContratto | null; dati: DatiContratto; commessa: CommessaLettera; puoModificare: boolean; onChiusa: () => void;
}) {
  const valore = useMemo(() => valoreContratto(dati.contratto, dati.atti)?.aggiornato ?? null, [dati.contratto, dati.atti]);
  const perLettera = useMemo(() => (sal ? { ...sal, bozza: sal.stato === "bozza" } : null), [sal]);
  if (!sal || !perLettera) return null;
  return (
    <DialogLettera
      aperta onChiusa={onChiusa}
      orderId={generaleId} salId={sal.id} sal={perLettera} contratto={dati.contratto} valoreContratto={valore}
      splitPayment={!!dati.contratto?.splitPayment} pubblico commessa={commessa} puoModificare={puoModificare}
    />
  );
}

export interface PropsLettera {
  orderId: string;
  salId: string;
  sal: SalLettera;
  contratto: ContrattoLettera | null;
  /** Valore del contratto senza IVA, atti compresi: la base del quadro. null = niente quadro. */
  valoreContratto: number | null;
  splitPayment: boolean;
  pubblico: boolean;
  commessa: CommessaLettera;
  puoModificare: boolean;
}

/** La finestra della lettera, per il SAL di qualsiasi commessa. */
export function DialogLettera({ aperta, onChiusa, ...props }: PropsLettera & { aperta: boolean; onChiusa: () => void }) {
  const t = useT();
  const confirm = useConfirm();
  // Esc, clic fuori e la X passano di qui: con modifiche non salvate si chiede prima di buttarle.
  const [modificata, setModificata] = useState(false);
  const chiudi = async (chiedi: boolean) => {
    if (chiedi && modificata && props.puoModificare && !(await confirm({
      title: t("Chiudere senza salvare?"),
      description: t("Le modifiche alla lettera andranno perse."),
      confirmLabel: t("Chiudi senza salvare"),
      variant: "destructive",
    }))) return;
    setModificata(false);
    onChiusa();
  };
  return (
    <Dialog open={aperta} onOpenChange={(o) => { if (!o) void chiudi(true); }}>
      {/* Testata e pulsanti restano fermi, scorre solo il centro: prima «Salva» e «Stampa o PDF» finivano sotto il bordo. */}
      <DialogContent ampiezza="spazio" struttura="contenuta" className="max-w-[min(96vw,1400px)] lg:h-[92dvh]">
        {aperta && <EditorLettera {...props} chiudi={() => void chiudi(true)} onModificata={setModificata} />}
      </DialogContent>
    </Dialog>
  );
}

function EditorLettera({ orderId, salId, sal, contratto, valoreContratto: valore, splitPayment, pubblico, commessa, puoModificare, chiudi, onModificata }: PropsLettera & {
  chiudi: () => void; onModificata: (v: boolean) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const lettere = useLettereGenerale(orderId, true);
  const azienda = useAziendaLettera(companyId);
  // La scheda del committente serve solo se la commessa non ne ha il nome; se non si legge, «Spett.le» e basta.
  const cliente = useClienteLettera(orderId, !commessa.cliente?.trim());
  const salva = useSalvaLettera(orderId);
  const [lettera, setLettera] = useState<Lettera | null>(null);
  const [modificata, setModificata] = useState(false);
  const [stampa, setStampa] = useState(false);
  useEffect(() => { onModificata(modificata); }, [modificata, onModificata]);

  // La prima stesura arriva quando ci sono la lettera salvata (se c'è) e la sede dell'azienda.
  // Si imposta durante il render (non in un effetto): React rifà subito il render con la lettera.
  if (!lettera && !lettere.isLoading && !azienda.isLoading && !cliente.isLoading) {
    const salvata = lettere.data?.perSal.get(salId) ?? null;
    const partenza = letteraPredefinita({
      sal, contratto, commessa, azienda: azienda.data ?? null,
      precedente: lettere.data?.ultima ?? null, oggi: oggiIso(), pubblico, cliente: cliente.data ?? null,
    });
    setLettera(completaLettera(salvata, partenza));
  }

  const numeri = useMemo(() => lettera ? numeriLettera(sal, valore, lettera.precedentiEsterni) : null, [sal, valore, lettera]);
  const html = useMemo(
    () => lettera && numeri ? htmlLettera(lettera, numeri, azienda.data ?? null, { splitPayment, pubblico }) : "",
    [lettera, numeri, azienda.data, splitPayment, pubblico],
  );

  if (lettere.isError) {
    return (
      <DialogHeader>
        <DialogTitle>{t("Lettera di trasmissione del SAL n. {numero}", { numero: sal.numero })}</DialogTitle>
        <DialogDescription role="alert">{t("Non riesco a leggere la lettera di questo SAL.")}</DialogDescription>
      </DialogHeader>
    );
  }
  if (!lettera || !numeri) {
    return (
      <DialogHeader>
        <DialogTitle>{t("Lettera di trasmissione del SAL n. {numero}", { numero: sal.numero })}</DialogTitle>
        <DialogDescription className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {t("Preparo la lettera…")}</DialogDescription>
      </DialogHeader>
    );
  }

  const cambia = <K extends keyof Lettera>(campo: K, valore: Lettera[K]) => {
    setLettera((l) => (l ? { ...l, [campo]: valore } : l));
    setModificata(true);
  };

  const rigenera = async () => {
    if (!(await confirm({
      title: t("Rifare il testo della lettera?"),
      description: t("Oggetto, testo e allegati tornano quelli standard, con i dati di adesso. Destinatario, firmatario e contabilità precedenti restano come sono."),
      confirmLabel: t("Rifai il testo"),
    }))) return;
    setLettera((l) => l ? { ...l, ...testiPredefiniti({ sal, contratto, commessa, precedentiEsterni: l.precedentiEsterni, data: l.data, pubblico }) } : l);
    setModificata(true);
  };

  const salvaLettera = () => {
    if (!companyId) return;
    salva.mutate({ salId, companyId, lettera }, {
      onSuccess: () => { setModificata(false); toast.success(t("Lettera salvata")); },
      onError: () => toast.error(t("La lettera non è stata salvata. Riprova.")),
    });
  };

  const scaricaWord = async () => {
    const doc = htmlLettera(lettera, numeri, azienda.data ?? null, { formato: "word", splitPayment, pubblico });
    const blob = new Blob(["﻿", doc], { type: "application/msword" });
    await salvaDocumento(blob, `${nomeFileLettera(sal.numero, commessa.codice)}.doc`);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("Lettera di trasmissione del SAL n. {numero}", { numero: sal.numero })}</DialogTitle>
        <DialogDescription>
          {t("Gli importi vengono dal SAL e dal contratto: sono sempre quelli del verbale. Il testo lo scrivi tu; destinatario e firmatario passano da soli alla lettera del SAL successivo.")}
        </DialogDescription>
      </DialogHeader>
      {sal.bozza && (
        <p role="status" className="rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          {t("Il SAL è ancora in bozza: se cambi il verbale, gli importi della lettera cambiano con lui. Spediscila dopo averlo emesso.")}
        </p>
      )}

      <DialogBody className="lg:overflow-hidden">
      <div className="grid min-h-0 gap-4 lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <fieldset disabled={!puoModificare} className="min-w-0 space-y-3 lg:overflow-y-auto lg:pr-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etichetta={t("Luogo")}>{(id) => <Input id={id} value={lettera.luogo} onChange={(e) => cambia("luogo", e.target.value)} />}</Campo>
            <Campo etichetta={t("Data della lettera")}>{(id) => <Input id={id} type="date" value={lettera.data} onChange={(e) => cambia("data", e.target.value)} />}</Campo>
          </div>
          <Campo etichetta={t("Destinatario")} aiuto={t("Una riga per riga: ente, ufficio, PEC, alla cortese attenzione di…")}>
            {(id) => <Textarea id={id} rows={5} value={lettera.destinatario} onChange={(e) => cambia("destinatario", e.target.value)} />}
          </Campo>
          <Campo etichetta={t("Oggetto")}>{(id) => <Textarea id={id} rows={2} value={lettera.oggetto} onChange={(e) => cambia("oggetto", e.target.value)} />}</Campo>
          <Campo etichetta={t("Testo prima degli importi")}>
            {() => <RichTextEditor value={lettera.apertura} onChange={(v) => cambia("apertura", v)} minHeight={110} senzaFont readOnly={!puoModificare} />}
          </Campo>

          <div className="space-y-2 rounded-md border p-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>{t("Quadro economico del contratto")}</span>
              <Switch checked={lettera.mostraQuadro} onCheckedChange={(v) => cambia("mostraQuadro", v)} aria-label={t("Quadro economico del contratto")} />
            </label>
            {lettera.mostraQuadro && (
              <CampoNumero
                etichetta={t("Contabilità precedenti fuori dal gestionale")}
                aiuto={t("SAL emessi prima di usare il gestionale: entrano nelle contabilità precedenti del quadro. Il verbale del SAL non li conosce.")}
                valore={lettera.precedentiEsterni}
                onChange={(v) => cambia("precedentiEsterni", v ?? 0)}
                suffisso="€"
              />
            )}
            {lettera.mostraQuadro && numeri.contratto === null && (
              <p className="text-xs text-muted-foreground">{t("Il quadro compare quando il contratto ha l'importo dei lavori.")}</p>
            )}
          </div>

          <Campo etichetta={t("Testo dopo gli importi")}>
            {() => <RichTextEditor value={lettera.chiusura} onChange={(v) => cambia("chiusura", v)} minHeight={90} senzaFont readOnly={!puoModificare} />}
          </Campo>
          <Campo etichetta={t("Allegati")} aiuto={t("Lascia vuoto per non mettere la sezione degli allegati.")}>
            {() => <RichTextEditor value={lettera.allegati} onChange={(v) => cambia("allegati", v)} minHeight={60} senzaFont readOnly={!puoModificare} />}
          </Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etichetta={t("Chi firma")}>{(id) => <Input id={id} value={lettera.firmatario} onChange={(e) => cambia("firmatario", e.target.value)} />}</Campo>
            <Campo etichetta={t("Ruolo di chi firma")}>{(id) => <Input id={id} value={lettera.ruoloFirmatario} onChange={(e) => cambia("ruoloFirmatario", e.target.value)} />}</Campo>
          </div>
        </fieldset>

        <div className="flex min-h-0 min-w-0 flex-col">
          <p className="mb-1 text-xs text-muted-foreground">{t("Anteprima")}</p>
          <iframe
            title={t("Anteprima della lettera")}
            srcDoc={html}
            sandbox=""
            className="h-[80vh] w-full rounded-md border bg-white lg:h-auto lg:min-h-0 lg:flex-1"
          />
        </div>
      </div>
      </DialogBody>

      <DialogFooter className="flex-wrap gap-2 sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {puoModificare && (
            <Button type="button" variant="ghost" onClick={() => void rigenera()}>
              <RotateCcw className="mr-1.5 h-4 w-4" /> {t("Rifai il testo")}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" onClick={chiudi}>{t("Chiudi")}</Button>
          <Button type="button" variant="outline" onClick={() => void scaricaWord()}>
            <FileDown className="mr-1.5 h-4 w-4" /> {t("Word")}
          </Button>
          <Button type="button" variant="outline" onClick={() => setStampa(true)}>
            <Printer className="mr-1.5 h-4 w-4" /> {t("Stampa o PDF")}
          </Button>
          {puoModificare && (
            <Button type="button" onClick={salvaLettera} disabled={salva.isPending || !companyId}>
              {salva.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} {t("Salva")}
            </Button>
          )}
        </div>
      </DialogFooter>

      {stampa && (
        <PrintPreviewModal
          htmlContent={html}
          fileName={nomeFileLettera(sal.numero, commessa.codice)}
          title={t("Lettera di trasmissione del SAL n. {numero}", { numero: sal.numero })}
          open={stampa}
          onOpenChange={setStampa}
          soloPdf
        />
      )}
    </>
  );
}
