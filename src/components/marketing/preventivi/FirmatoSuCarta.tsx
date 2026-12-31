import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { stageCommercialUpload,type CommercialStorageSourceType } from "@/lib/commercial/storage";
/**
 * Il preventivo firmato su carta diventa il contratto (29/10/2026).
 *
 * «Firmato su carta»: l'ufficio carica la scansione, indica il giorno e chi ha
 * firmato; il database (preventivo_firmato_su_carta) controlla che il file ci
 * sia e lo rende «accettata» come la firma digitale. La scansione sta in
 * quote-pdfs/<azienda>/contratti-carta/<preventivo>/ e non si sovrascrive né
 * si cancella.
 *
 * Dal 31/10/2026 anche per i preventivatori (`modulo`): la scansione va in
 * contratti-carta/<chiave>-<progetto>/ e la registra modulo_firmato_su_carta.
 *
 * ContrattoFirmatoCard: come è stato firmato e il documento, da aprire.
 */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileSignature, FileText, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { openAttachmentInTab } from "@/components/orders/filePreviewUtils";
import {
  ACCETTA_SCANSIONE, documentoFirmato, ETICHETTA_FIRMA, modoFirma, percorsoContrattoCarta, scansioneValida,
} from "@/lib/preventivi/contrattoFirmato";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// La funzione nuova non è nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// Il giorno di qui (il database confronta col giorno di Roma).
const oggi = () => new Date().toLocaleDateString("en-CA");

export function FirmatoSuCartaDialog({ open, onOpenChange, quote, modulo, onFirmato }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Per un preventivatore `id` è il progetto e `quote_number` il suo codice. */
  quote: { id: string; company_id: string; client_name?: string | null; quote_number?: string | null };
  /** La chiave del preventivatore (rst, bagni, sr, fv…): assente per il preventivo classico. */
  modulo?: string;
  onFirmato?: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [giorno, setGiorno] = useState(oggi());
  const [firmatario, setFirmatario] = useState(quote.client_name ?? "");
  const [salvando, setSalvando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  const [anteprima, setAnteprima] = useState<string | null>(null);
  useEffect(() => () => { if (anteprima) URL.revokeObjectURL(anteprima); }, [anteprima]);
  // Il file sbagliato si dice subito, non quando si preme «Registra».
  const scegli = (scelto: File | null) => {
    if (!scelto) return;
    const nonValido = scansioneValida(scelto);
    setErrore(nonValido ? t(nonValido) : null);
    setFile(nonValido ? null : scelto);
    setAnteprima(nonValido || !URL.createObjectURL ? null : URL.createObjectURL(scelto));
  };

  const conferma = async () => {
    setErrore(null);
    if (!file) { setErrore(t("Carica la scansione del contratto firmato.")); return; }
    const nonValido = scansioneValida(file);
    if (nonValido) { setErrore(t(nonValido)); return; }
    if (!giorno || giorno > oggi()) { setErrore(t("Indica il giorno della firma (non nel futuro).")); return; }
    if (!firmatario.trim()) { setErrore(t("Indica chi ha firmato.")); return; }
    setSalvando(true);
    try {
      // Prima il controllo (stato, permesso, data, firmatario), poi il file: una scansione caricata
      // non si cancella più, e non deve restare orfana se la firma viene rifiutata.
      const firma = (dati: { p_path: string | null; p_nome: string | null; p_mime: string | null; p_solo_verifica?: boolean }) =>
        modulo
          ? db.rpc("modulo_firmato_su_carta", { p_modulo: modulo, p_progetto_id: quote.id, ...dati, p_firmato_il: giorno, p_firmatario: firmatario.trim() })
          : db.rpc("preventivo_firmato_su_carta", { p_quote: quote.id, ...dati, p_firmato_il: giorno, p_firmatario: firmatario.trim() });
      const { error: verifica } = await firma({ p_path: null, p_nome: null, p_mime: null, p_solo_verifica: true });
      if (verifica) throw verifica;
      const path = percorsoContrattoCarta(quote.company_id, modulo ? `${modulo}-${quote.id}` : quote.id, file.name);
      const moduleSources:Record<string,CommercialStorageSourceType>={fv:"fv_progetti",sr:"sr_progetti",rst:"rst_progetti",bagni:"bgn_progetti",bgn:"bgn_progetti",tetti:"tet_progetti",tet:"tet_progetti",clm:"clm_progetti",ele:"ele_progetti",idr:"idr_progetti",pav:"pav_progetti",pis:"pis_progetti"};
      const sourceType=modulo?moduleSources[modulo]:"quote";if(!sourceType)throw new Error("Modifica non consentita");
      await stageCommercialUpload({companyId:quote.company_id,bucket:"quote-pdfs",path,sourceType,sourceId:quote.id});
      const { error: caricamento } = await supabase.storage.from("quote-pdfs")
        .upload(path, file, { contentType: file.type || undefined, upsert: false });
      if (caricamento) throw caricamento;
      const { error } = await firma({ p_path: path, p_nome: file.name, p_mime: file.type || null });
      if (error) throw error;
      toast.success(quote.quote_number ? t("{numero} è firmato: ora è il contratto.", { numero: quote.quote_number }) : t("Il preventivo è firmato: ora è il contratto."), {
        description: t("Puoi creare la commessa."),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.quotes.detail(quote.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.quotes.all });
      onFirmato?.();
      onOpenChange(false);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Firma non registrata: riprova."));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!salvando) onOpenChange(o); }}>
      <DialogContent struttura="scorrevole" className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Firmato su carta")}</DialogTitle>
          <DialogDescription>
            {t("Carica il preventivo firmato. La scansione resta archiviata come contratto e non può essere sostituita.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className={areaCaricamento(false, "block p-4 text-sm focus-within:ring-2 focus-within:ring-ring")}>
            <input type="file" className="sr-only" accept={ACCETTA_SCANSIONE} aria-label={t("Scansione del contratto firmato")}
              disabled={salvando} onChange={(e) => scegli(e.target.files?.[0] ?? null)} />
            {file ? <span className="flex items-center gap-3 text-left">
              {anteprima && file.type.startsWith("image/") ? <img src={anteprima} alt="" className="h-20 w-16 shrink-0 rounded border object-cover" /> : <FileText className="size-8 shrink-0 text-muted-foreground" aria-hidden />}
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{file.name}</span><span className="text-xs text-blue-700 underline dark:text-blue-300">{t("Cambia file")}</span></span>
            </span> : <>
              <FogliCaricamento className="mx-auto mb-2" />
              <span className="block font-medium">{t("Scegli la scansione o fai una foto")}</span>
              <span className="block text-xs text-muted-foreground">{t("PDF o foto, fino a 20 MB. Tutte le pagine, con la firma.")}</span>
            </>}
          </label>
          {file && <p className="flex flex-wrap items-center gap-x-2 text-sm text-orange-800 dark:text-orange-300">
            {t("Controlla che si leggano tutte le pagine e la firma: dopo non si può sostituire.")}
            {anteprima && <a href={anteprima} target="_blank" rel="noreferrer" className="font-medium underline">{t("Apri il file")}</a>}
          </p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{t("Firmato il")}</span>
              <Input type="date" value={giorno} max={oggi()} onChange={(e) => setGiorno(e.target.value)} aria-label={t("Firmato il")} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{t("Firmato da")}</span>
              <Input value={firmatario} onChange={(e) => setFirmatario(e.target.value)} aria-label={t("Firmato da")} placeholder={t("Nome e cognome")} />
            </label>
          </div>
          {errore && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{errore}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={salvando} onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
          <Button disabled={salvando} onClick={conferma}>
            <FileSignature className="mr-1.5 h-4 w-4" aria-hidden />{salvando ? t("Registro la firma…") : t("Registra la firma")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ContrattoFirmatoCard({ quote }: {
  quote: { firma_modo?: string | null; signed_at?: string | null; signed_by_name?: string | null; signed_by_ip?: string | null; contratto_firmato?: unknown };
}) {
  const t = useT();
  const modo = modoFirma(quote);
  const documento = documentoFirmato(quote.contratto_firmato);
  if (!modo && !documento) return null;
  const giorno = quote.signed_at ? new Date(quote.signed_at).toLocaleDateString(intlCampo()) : null;
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 text-sm">
        <FileSignature className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
        <span className="font-medium text-foreground">{modo ? t(ETICHETTA_FIRMA[modo]) : t("Contratto firmato")}</span>
        <span className="text-muted-foreground">
          {[giorno && t("il {giorno}", { giorno }), quote.signed_by_name && t("da {nome}", { nome: quote.signed_by_name })].filter(Boolean).join(" ")}
        </span>
        {documento && (
          <Button size="sm" variant="outline" className="ml-auto h-8" onClick={() => openAttachmentInTab(documento.path, documento.bucket)}>
            <Paperclip className="mr-1.5 h-3.5 w-3.5" aria-hidden />{t("Apri il contratto firmato")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
