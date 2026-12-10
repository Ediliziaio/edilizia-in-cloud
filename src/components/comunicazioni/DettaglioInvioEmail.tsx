/**
 * Che cosa è uscito davvero: il dettaglio di un'email partita dal gestionale.
 *
 * 01/12/2026 — «cliccando sulla riga devo comunque aprire e vedere la mail, e per le
 * fatture e gli altri allegati mi si deve aprire un popup con l'allegato». Qui c'è
 * tutto quello che il registro degli invii conserva — da, a, oggetto, quando è partita,
 * quando è stata consegnata e aperta, i nomi degli allegati, l'errore — e, quando la
 * riga riguarda un documento, il PDF vero: lo stesso file che il cliente ha ricevuto.
 *
 * Il corpo del messaggio nel registro non c'è: è una tabella di spedizioni, non un
 * archivio di posta. Dove manca si apre il documento, che è anche il posto dove
 * riscaricare l'allegato.
 */
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Link } from "react-router-dom";
import { ExternalLink, Mail, Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AnteprimaPdfDocumento } from "@/components/fatturazione/AnteprimaPdfDocumento";
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";
import { esitoInvio, etichettaInvio, percorsoCollegamento } from "@/lib/email/etichettaInvio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const quando = (v: string | null | undefined) =>
  v ? format(new Date(v), "d MMMM yyyy 'alle' HH:mm", { locale: it }) : null;

export function DettaglioInvioEmail({
  invio,
  onChiudi,
}: {
  invio: InvioEmailScheda | null;
  onChiudi: () => void;
}) {
  const t = useT();
  if (!invio) return null;
  const esito = esitoInvio(invio);
  const allegati = (invio.allegati ?? []).filter(Boolean);
  const apre = percorsoCollegamento(invio.collegamento, invio.collegamento_id);
  const righe: Array<[string, string | null]> = [
    [t("Da"), invio.mittente],
    [t("A"), invio.destinatario],
    [t("Partita"), quando(invio.inviata_il)],
    [t("Consegnata"), quando(invio.consegnata_il)],
    [t("Aperta dal cliente"), quando(invio.aperta_il)],
    [t("Non consegnata"), invio.errore],
  ];

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Mail className={esito.grave ? "h-4 w-4 text-red-500" : "h-4 w-4 text-blue-500"} />
            {t(etichettaInvio(invio.tipo_invio))}
            {invio.area && (
              <span className="rounded bg-muted px-1.5 text-[11px] font-normal text-muted-foreground">{invio.area}</span>
            )}
            <span className={esito.grave ? "ml-auto text-xs font-semibold text-red-600" : "ml-auto text-xs font-normal text-muted-foreground"}>
              {t(esito.testo)}
            </span>
          </DialogTitle>
        </DialogHeader>

        <p className="-mt-1 break-words text-sm font-medium">{invio.oggetto || t("(senza oggetto)")}</p>

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 border-y py-2 text-xs">
          {righe.filter(([, v]) => !!v).map(([etichetta, valore]) => (
            <div key={etichetta} className="contents">
              <dt className="text-muted-foreground">{etichetta}</dt>
              <dd className={etichetta === t("Non consegnata") ? "break-all text-red-600" : "break-all"}>{valore}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-1.5">
          {allegati.length > 0 ? (
            allegati.map((nome) => (
              <span key={nome} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-[11px]">
                <Paperclip className="h-3 w-3 shrink-0" />
                {nome}
              </span>
            ))
          ) : (
            <span className="text-[11px] text-muted-foreground">{t("Nessun allegato registrato")}</span>
          )}
          {apre && (
            <Button asChild size="sm" variant="outline" className="ml-auto h-7 gap-1 text-xs">
              <Link to={apre.percorso}>{t(apre.testo)}<ExternalLink className="h-3 w-3" /></Link>
            </Button>
          )}
        </div>

        {/* Il PDF vero del documento: quello che il cliente ha ricevuto in allegato. */}
        {invio.collegamento === "documento" && invio.collegamento_id ? (
          <div className="mt-1 overflow-hidden rounded-lg border bg-muted/30">
            <AnteprimaPdfDocumento documentoId={invio.collegamento_id} />
          </div>
        ) : (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {apre
              ? t("Il testo del messaggio non è nel registro degli invii: si legge aprendo il documento collegato.")
              : t("Il testo del messaggio non è nel registro degli invii, che conserva oggetto, esito e allegati.")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
