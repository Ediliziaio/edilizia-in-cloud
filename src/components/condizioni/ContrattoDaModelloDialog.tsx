/**
 * Il contratto di manutenzione e quello di lavoro (22/12/2026): il testo dell'azienda, scelto fra i suoi modelli,
 * coi dati che il gestionale conosce già. Si guarda e si scarica; qui non si salva e non si manda niente.
 */
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { UniformSelect } from "@/components/ui/uniform-select";
import { DatiDelContratto } from "@/components/condizioni/DatiDelContratto";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";
import { PAGINA_CONDIZIONI } from "@/lib/condizioni/indirizzi";
import { articoliDelModello } from "@/lib/condizioni/articoliDelModello";
import { leggiModelliPerDocumento } from "@/lib/condizioni/perDocumento";
import type { DatiAutomatici } from "@/lib/condizioni/campi";
import { impresaDa, type DatiContrattoCliente } from "@/lib/contratti/contrattoCliente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type DocumentoDaModello = Pick<DatiContrattoCliente, "titolo" | "sottotitolo" | "etichettaImpresa" | "etichettaControparte" | "committente" | "cantiere" | "economico" | "firme">;

export default function ContrattoDaModelloDialog({ onChiudi, ambito, documento, dati, noti, iniziali, nomeFile }: {
  onChiudi: () => void; ambito: "manutenzione" | "lavoro"; documento: DocumentoDaModello;
  /** Per i campi automatici ({{cliente.nome_completo}}…). */
  dati: DatiAutomatici;
  /** Quello che la scheda sa già, coi nomi di `valoriNoti` (codice fiscale…). */
  noti?: Record<string, unknown>;
  /** I campi {{contratto.…}} che la scheda sa già riempire: si trovano scritti e si possono correggere. */
  iniziali?: Record<string, string>;
  nomeFile: string;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const azienda = effectiveCompany?.id;
  const { data: modelli = [], isPending, isError, refetch } = useQuery({
    queryKey: ["condizioni-per-documento", azienda, ambito],
    enabled: !!azienda,
    queryFn: () => leggiModelliPerDocumento(azienda!, ambito),
  });
  const { data: societari = null } = useQuery({
    queryKey: ["dati-societari-contratto", azienda],
    enabled: !!azienda,
    queryFn: () => caricaDatiSocietari(supabase, azienda!),
  });
  const [scelto, setScelto] = useState("");
  const [valori, setValori] = useState<Record<string, string>>(iniziali ?? {});
  const modello = modelli.find((m) => m.id === scelto) ?? modelli[0] ?? null;
  const contratto = useMemo((): DatiContrattoCliente | null => modello ? {
    ...documento, ...articoliDelModello(modello, { dati: { ...dati, company: (effectiveCompany ?? undefined) as unknown as Record<string, unknown> | undefined }, valori, noti }),
    numero: null, impresa: impresaDa(societari), societarie: righeSocietarie(societari), companyId: azienda, elenco: [], titoloElenco: "", sottoElenco: "",
  } : null, [modello, documento, dati, valori, noti, societari, azienda, effectiveCompany]);
  const disegna = useCallback(async () => {
    const { contrattoClienteBlob } = await import("@/components/contratti/ContrattoClientePDF");
    return URL.createObjectURL(await contrattoClienteBlob(contratto!));
  }, [contratto]);

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{documento.titolo}</DialogTitle>
          <DialogDescription>{t("Il testo è quello di «Contratti e condizioni». Controllalo, scaricalo e fallo firmare: qui non si salva niente.")}</DialogDescription>
        </DialogHeader>
        {isPending ? <p role="status" className="text-sm text-muted-foreground">{t("Apro il modello…")}</p>
          : isError ? <p role="alert" className="text-sm">{t("Le condizioni contrattuali non si leggono in questo momento: riprova.")} <Button variant="link" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button></p>
          : !modello ? (
            <p className="text-sm text-muted-foreground">
              {t("L'azienda non ha ancora scritto un modello per questo contratto.")}{" "}
              {(permessi.isAdmin || permessi.canManageCondizioni) && <Link className="underline" to={`${PAGINA_CONDIZIONI}/modello/nuovo?ambito=${ambito}`}>{t("Scrivilo in Contratti e condizioni")}</Link>}
            </p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <div className="space-y-3">
                {modelli.length > 1 && (
                  <UniformSelect aria-label={t("Quale contratto usare")} className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={modello.id} onChange={(e) => setScelto(e.target.value)}>
                    {modelli.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                  </UniformSelect>
                )}
                <div className="rounded-lg border [&>section]:border-t-0">
                  <DatiDelContratto testo={modello.clausole.map((c) => c.testo).join("\n")} valori={valori} preventivo={noti} onChange={setValori} />
                </div>
              </div>
              <div className="h-[65dvh] min-h-[380px]">
                <PdfBlobLivePreviewPanel renderBlobUrl={disegna} depsKey={JSON.stringify(contratto)} debounceMs={500} enabled={!!contratto}
                  downloadFileName={`${nomeFile.replace(/[^\p{L}\p{N}_-]+/gu, "-")}.pdf`} headerLabel={t("Anteprima")} />
              </div>
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}
