/**
 * Un'email partita dal gestionale, come si vede nella scheda del contatto e in quella
 * del cliente.
 *
 * Una riga sola deve dire quattro cose, in quest'ordine: che cosa abbiamo mandato
 * («Preventivo da firmare», non `quote_signature`), con quale oggetto, che cosa c'era
 * attaccato e com'è finita. Il PDF vero sta sul documento — nel registro degli invii
 * c'è solo il nome del file — quindi l'allegato porta al documento, che è anche il
 * posto dove riscaricarlo.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ExternalLink, Mail, Paperclip } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";
import { esitoInvio, etichettaInvio, percorsoCollegamento } from "@/lib/email/etichettaInvio";

export function RigaInvioEmail({
  invio,
  mostraGiorno = false,
  className,
}: {
  invio: InvioEmailScheda;
  /** Nella scheda cliente le righe non sono raggruppate per giorno: serve la data intera. */
  mostraGiorno?: boolean;
  className?: string;
}) {
  const [aperto, setAperto] = useState(false);
  const esito = esitoInvio(invio);
  const allegati = (invio.allegati ?? []).filter(Boolean);
  const apre = percorsoCollegamento(invio.collegamento, invio.collegamento_id);
  const quando = new Date(invio.inviata_il);

  return (
    <div
      className={cn(
        "rounded-lg border px-2.5 py-1.5 text-[12px] leading-snug",
        esito.grave ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-slate-50/70",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
        <Mail className={cn("h-3 w-3 shrink-0", esito.grave ? "text-red-500" : "text-blue-500")} />
        <span className="truncate">{etichettaInvio(invio.tipo_invio)}</span>
        {invio.area && (
          <span className="shrink-0 rounded bg-white px-1 text-[10px] font-normal text-slate-500 ring-1 ring-slate-200">
            {invio.area}
          </span>
        )}
        <span
          className={cn(
            "ml-auto shrink-0 text-[10px]",
            esito.rilievo === "grave" && "font-semibold text-red-600",
            esito.rilievo === "aperta" && "rounded bg-emerald-50 px-1 font-semibold text-emerald-700 ring-1 ring-emerald-200",
            esito.rilievo === "normale" && "font-normal text-slate-500",
          )}
        >
          {esito.testo}
        </span>
      </div>

      <p className="mt-0.5 break-words text-slate-900">{invio.oggetto || "(senza oggetto)"}</p>

      {(allegati.length > 0 || apre) && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {allegati.map((nome) => (
            <span
              key={nome}
              className="inline-flex max-w-full items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600 ring-1 ring-slate-200"
            >
              <Paperclip className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{nome}</span>
            </span>
          ))}
          {apre && (
            <Link
              to={apre.percorso}
              className="inline-flex items-center gap-1 rounded px-1 text-[10px] font-medium text-blue-700 hover:underline"
            >
              {apre.testo}
              <ExternalLink className="h-2.5 w-2.5" />
            </Link>
          )}
        </div>
      )}

      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-slate-500">
        {invio.mittente && <span className="truncate">da {invio.mittente}</span>}
        {invio.mittente && invio.destinatario && <span>·</span>}
        {invio.destinatario && <span className="truncate">a {invio.destinatario}</span>}
        <span>·</span>
        <span>{format(quando, mostraGiorno ? "d MMM yyyy, HH:mm" : "HH:mm", { locale: it })}</span>
        {esito.grave && invio.errore && (
          <>
            <span>·</span>
            <span className="text-red-600">{invio.errore}</span>
          </>
        )}
        <button
          type="button"
          onClick={() => setAperto((v) => !v)}
          className="ml-auto shrink-0 font-medium text-slate-600 hover:underline"
        >
          {aperto ? "Chiudi" : "Dettagli"}
        </button>
      </div>

      {/* Il testo del messaggio nel registro degli invii non c'è: ci sono gli orari veri
          della consegna e dell'apertura, il modello usato e il destinatario. Dirlo è meglio
          che lasciare chi guarda a cercare un corpo che non esiste. */}
      {aperto && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 border-t border-slate-200 pt-1 text-[10px] text-slate-600">
          {invio.mittente && (<><dt className="text-slate-400">Da</dt><dd className="break-all">{invio.mittente}</dd></>)}
          {invio.destinatario && (<><dt className="text-slate-400">A</dt><dd className="break-all">{invio.destinatario}</dd></>)}
          <dt className="text-slate-400">Partita</dt>
          <dd>{format(quando, "d MMMM yyyy 'alle' HH:mm", { locale: it })}</dd>
          {invio.consegnata_il && (
            <><dt className="text-slate-400">Consegnata</dt>
            <dd>{format(new Date(invio.consegnata_il), "d MMMM yyyy 'alle' HH:mm", { locale: it })}</dd></>
          )}
          {invio.aperta_il && (
            <><dt className="text-slate-400">Aperta</dt>
            <dd>{format(new Date(invio.aperta_il), "d MMMM yyyy 'alle' HH:mm", { locale: it })}</dd></>
          )}
          {invio.errore && (<><dt className="text-slate-400">Errore</dt><dd className="text-red-600">{invio.errore}</dd></>)}
          {allegati.length > 0 && (<><dt className="text-slate-400">Allegati</dt><dd className="break-all">{allegati.join(", ")}</dd></>)}
          <dt className="text-slate-400">Testo</dt>
          <dd className="text-slate-500">
            {apre
              ? `non è nel registro degli invii: si legge aprendo ${apre.testo.replace("Apri ", "")}`
              : "non è nel registro degli invii"}
          </dd>
        </dl>
      )}
    </div>
  );
}
