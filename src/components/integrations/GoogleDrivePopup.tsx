/** Il popup di «Google Drive» in Integrazioni (22/12/2026): collega, quanto è stato copiato, quali cartelle copiare. */
import { useEffect } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAzioniGoogleDrive, useGoogleDrive } from "@/hooks/useGoogleDrive";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { CARTELLE_CLIENTE } from "@/lib/driveClienti";

// Ordini e richieste d'offerta sono pagine del gestionale, non file: non c'è niente da copiare.
const COPIABILI = CARTELLE_CLIENTE.filter((c) => c.chiave !== "ordini_acquisto" && c.chiave !== "richieste_offerta");
const messaggio = (e: unknown) => (e instanceof Error ? e.message : "Riprova tra qualche secondo.");

export function GoogleDrivePopup() {
  const t = useT();
  const { data, isLoading, error, refetch } = useGoogleDrive(true);
  const { collega, scollega, scegli, aggiorna } = useAzioniGoogleDrive();

  useEffect(() => {
    const ascolta = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin || ev.data?.source !== "google-drive") return;
      if (ev.data.status === "ok") toast.success(t("Google Drive collegato")); else toast.error(t("Collegamento non riuscito"), { description: ev.data.message ? t(String(ev.data.message)) : undefined });
      void aggiorna();
    };
    window.addEventListener("message", ascolta);
    return () => window.removeEventListener("message", ascolta);
  }); // `aggiorna` cambia a ogni disegno: l'ascolto si rinnova con lei.

  if (isLoading) return <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (error || !data) return (
    <div role="alert" className="flex items-center justify-between gap-3 text-sm"><p>{t(messaggio(error))}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button></div>
  );
  const apri = () => collega.mutate(undefined, { onError: (e) => toast.error(t("Collegamento non riuscito"), { description: t(messaggio(e)) }) });
  const avviso = <p className="text-xs text-muted-foreground">{t("Chi apre questa cartella su Google vede tutti i documenti copiati, anche quelli riservati: condividila solo con chi può vederli.")}</p>;

  if (!data.collegato) return (
    <div className="space-y-4 text-sm">
      <p>{t("Il gestionale crea su Google Drive una cartella per ogni cliente e commessa e ci copia i documenti da solo. Una volta a settimana salva anche clienti, commesse, preventivi e fatture in file che si aprono con Excel.")}</p>
      <p className="text-muted-foreground">{t("Vede solo le cartelle che crea lui, non il resto del tuo Drive. Se cancelli un file su Google, nel gestionale resta.")}</p>
      {avviso}
      {data.disponibile
        ? <Button disabled={collega.isPending} onClick={apri}>{collega.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}{t("Collega Google Drive")}</Button>
        : <p role="status" className="rounded-lg bg-muted px-3 py-2 font-medium">{t("In arrivo: stiamo completando l'attivazione con Google.")}</p>}
    </div>
  );

  const totale = data.totale ?? 0, copiati = data.copiati ?? 0;
  const escluse: string[] = data.escluse ?? [];
  const cambia = (chiave: string, copia: boolean) => scegli.mutate(copia ? escluse.filter((x) => x !== chiave) : [...escluse, chiave], { onError: (e) => toast.error(t("Non salvato"), { description: t(messaggio(e)) }) });
  const giorno = (d: string) => new Date(d).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate font-medium">{data.email}</p>
        {data.radice && data.stato === "collegato" && (
          <Button asChild size="sm" variant="outline"><a data-guide-id="integrazioni-drive-cartella" href={`https://drive.google.com/drive/folders/${encodeURIComponent(data.radice)}`} target="_blank" rel="noopener noreferrer">{t("Apri la cartella")}<ExternalLink className="ml-1.5 size-3.5" /></a></Button>
        )}
      </div>
      {data.errore && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{t(data.errore)}</p>}
      {data.stato === "da_ricollegare"
        ? <Button data-guide-id="integrazioni-drive-ricollega" disabled={collega.isPending} onClick={apri}>{t("Ricollega")}</Button>
        : (
          <div>
            <div data-guide-id="integrazioni-drive-avanzamento" className="flex justify-between text-xs"><span>{copiati >= totale ? t("Tutti i documenti sono copiati") : t("Copio i documenti…")}</span><span className="tabular-nums">{copiati.toLocaleString(intlCampo())} / {totale.toLocaleString(intlCampo())}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full bg-emerald-600" style={{ width: `${totale ? Math.min(100, (copiati / totale) * 100) : 100}%` }} /></div>
            {!!data.con_errore && <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{t("{n} file non copiati: riprovo da solo.", { n: data.con_errore })}</p>}
            {data.ultima_copia_dati && <p className="mt-1 text-xs text-muted-foreground">{t("Copia dei dati: {data}", { data: giorno(data.ultima_copia_dati) })}</p>}
          </div>
        )}
      <fieldset data-guide-id="integrazioni-drive-categorie" disabled={scegli.isPending}>
        <legend className="mb-1.5 font-medium">{t("Cosa copiare")}</legend>
        <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {COPIABILI.map((c) => (
            <label key={c.chiave} className="flex items-center gap-2"><Checkbox checked={!escluse.includes(c.chiave)} onCheckedChange={(v) => cambia(c.chiave, v === true)} />{t(c.nome)}</label>
          ))}
        </div>
      </fieldset>
      {avviso}
      <Button data-guide-id="integrazioni-drive-scollega" size="sm" variant="ghost" className="-ml-2 text-destructive" disabled={scollega.isPending}
        onClick={() => { if (window.confirm(t("Scollegare Google Drive? I file già copiati restano su Google."))) scollega.mutate(undefined, { onError: (e) => toast.error(t("Non salvato"), { description: t(messaggio(e)) }) }); }}>
        {t("Scollega")}
      </Button>
    </div>
  );
}
