/**
 * Demo Azienda 2: le comunicazioni della scheda, area per area e ruolo per ruolo
 * (solo in sviluppo).
 *
 * Le righe segnate «dal database» sono gli invii veri di Demo Azienda 2, letti con
 * `scheda_email_inviate`; quelle segnate «esempio» servono a far vedere le aree che
 * in Demo 2 non sono mai state usate (fatture, cantiere, marketing, appuntamenti).
 *
 * Il filtro per ruolo qui è una DIMOSTRAZIONE: quello vero sta nel database
 * (`email_aree_invio` + `scheda_email_inviate`), dove nessuno lo può aggirare.
 */
import { useState } from "react";
import { RigaInvioEmail } from "@/components/comunicazioni/RigaInvioEmail";
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";
import { cn } from "@/lib/utils";

type Riga = InvioEmailScheda & { fonte: "dal database" | "esempio"; cliente: string };

const vuoto: Pick<InvioEmailScheda, "stato" | "consegnata_il" | "aperta_il" | "errore" | "allegati" | "collegamento" | "collegamento_id" | "mittente"> = {
  stato: "sent", consegnata_il: null, aperta_il: null, errore: null,
  allegati: [] as string[], collegamento: null, collegamento_id: null,
  mittente: "no-reply@notifiche.ediliziaincloud.it",
};

const INVII: Riga[] = [
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "e0c4416d", inviata_il: "2026-11-11T07:20:51Z", destinatario: "demo2@azienda.srl", oggetto: "Firmato: Contratto di subappalto PROVA-FIRMA/S02 da Florin Andriciuc", tipo_invio: "fea_firma_avvenuta_azienda", area: "Preventivi" },
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "2a114635", inviata_il: "2026-11-11T06:40:22Z", destinatario: "demo2@azienda.srl", oggetto: "Firmato: Contratto di subappalto PROVA-FIRMA/S01 da Florin Andriciuc", tipo_invio: "fea_firma_avvenuta_azienda", area: "Preventivi" },
  { ...vuoto, fonte: "dal database", cliente: "Laura Gialli", id: "dc19d1e7", inviata_il: "2026-09-09T07:00:13Z", destinatario: "laura.gialli+d2@esempio.it", oggetto: "Rata Saldo 70% a fine lavori di 31.598,00 € scaduta il 8 settembre 2026", tipo_invio: "cliente_notifica", area: "Assistenza" },
  { ...vuoto, fonte: "dal database", cliente: "Mario Bianchi", id: "6f6d5614", inviata_il: "2026-09-06T09:55:27Z", destinatario: "mario.bianchi+d2@esempio.it", oggetto: "#0314C567: In Produzione", tipo_invio: "cliente_notifica", area: "Assistenza" },
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "23ce618e", inviata_il: "2026-09-05T18:54:32Z", destinatario: "demo2@azienda.srl", oggetto: "Copia del documento firmato", tipo_invio: "fea_firma_completata", area: "Preventivi" },
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "7099dc76", inviata_il: "2026-09-05T18:50:39Z", destinatario: "demo2@azienda.srl", oggetto: "Codice OTP per la firma — Demo Azienda 2 S.r.l.", tipo_invio: "fea_otp", area: "Preventivi" },
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "c02cfa57", inviata_il: "2026-09-05T18:48:40Z", destinatario: "demo2@azienda.srl", oggetto: "Offerta PREV-2026-0003 — Demo Azienda 2 S.r.l.", tipo_invio: "quote_signature", area: "Preventivi", collegamento: "preventivo", collegamento_id: "2ed32e78-34cd-7a0a-ed79-86c49c9c4f56" },
  { ...vuoto, fonte: "dal database", cliente: "Florin Andriciuc", id: "1d399da4", inviata_il: "2026-09-05T12:46:53Z", destinatario: "demo2@azienda.srl", oggetto: "Offerta PRV/2026/109 — Demo Azienda 2 S.r.l.", tipo_invio: "quote_signature", area: "Preventivi", collegamento: "preventivo", collegamento_id: "783d82af-16c2-4f5d-956e-1e89f3fb49f9" },
  { ...vuoto, fonte: "esempio", cliente: "Mario Bianchi", id: "x1", inviata_il: "2026-11-28T15:00:00Z", destinatario: "mario.bianchi+d2@esempio.it", oggetto: "Fattura 2026/120 — Demo Azienda 2 S.r.l.", tipo_invio: "documento_send", area: "Fatturazione", allegati: ["Fattura_2026_120.pdf", "IT01234567890_00001.xml"], collegamento: "documento", collegamento_id: "00000000-0000-4000-a000-000000000011", consegnata_il: "2026-11-28T15:01:00Z" },
  { ...vuoto, fonte: "esempio", cliente: "Mario Bianchi", id: "x2", inviata_il: "2026-11-25T08:00:00Z", destinatario: "mario.bianchi+d2@esempio.it", oggetto: "Sollecito — ORD-2026-C02", tipo_invio: "documento_send", area: "Fatturazione", stato: "bounced", errore: "casella inesistente" },
  { ...vuoto, fonte: "esempio", cliente: "Laura Gialli", id: "x3", inviata_il: "2026-11-24T09:30:00Z", destinatario: "laura.gialli+d2@esempio.it", oggetto: "Lavori ripresi: posa pavimenti da lunedì", tipo_invio: "commesse_generali_avvisi", area: "Commesse", collegamento: "commessa", collegamento_id: "00000000-0000-4000-a000-000000000022" },
  { ...vuoto, fonte: "esempio", cliente: "Laura Gialli", id: "x4", inviata_il: "2026-11-23T17:00:00Z", destinatario: "laura.gialli+d2@esempio.it", oggetto: "Promemoria: sopralluogo di domani alle 9:30", tipo_invio: "appuntamento_promemoria_24h", area: "Appuntamenti" },
  { ...vuoto, fonte: "esempio", cliente: "Mario Bianchi", id: "x5", inviata_il: "2026-11-19T12:00:00Z", destinatario: "mario.bianchi+d2@esempio.it", oggetto: "Due parole sul cantiere", tipo_invio: null, area: "Marketing" },
];

/** Le stesse coppie area → permesso della tabella `email_aree_invio`. */
const PERMESSO_DI: Record<string, string | null> = {
  Fatturazione: "can_view_billing",
  Preventivi: "can_view_preventivi",
  Commesse: "can_view_orders",
  Marketing: "can_view_marketing_contacts",
  Assistenza: "can_view_tickets",
  Appuntamenti: null,
  Generale: null,
};

const RUOLI: Array<{ nome: string; descrizione: string; tutto?: boolean; permessi?: string[] }> = [
  { nome: "Titolare", descrizione: "amministratore: vede tutte le aree", tutto: true },
  { nome: "Amministrativa", descrizione: "Fatturazione", permessi: ["can_view_billing"] },
  { nome: "Commerciale", descrizione: "Preventivi", permessi: ["can_view_preventivi"] },
  { nome: "Capocantiere", descrizione: "Commesse", permessi: ["can_view_orders"] },
  { nome: "Marketing", descrizione: "Contatti marketing", permessi: ["can_view_marketing_contacts"] },
  { nome: "Assistenza", descrizione: "Ticket", permessi: ["can_view_tickets"] },
];

export default function ComunicazioniSchedaAnteprima() {
  const [ruolo, setRuolo] = useState(RUOLI[0]);
  const vede = (r: Riga) => {
    const permesso = PERMESSO_DI[r.area ?? "Generale"] ?? null;
    return ruolo.tutto || permesso === null || (ruolo.permessi ?? []).includes(permesso);
  };
  const viste = INVII.filter(vede);
  const nascoste = INVII.length - viste.length;
  const aree = Array.from(new Set(viste.map((r) => r.area))).sort();

  return (
    <div className="mx-auto max-w-3xl space-y-3 p-6">
      <div>
        <h1 className="text-base font-semibold">Demo Azienda 2 S.r.l. — le comunicazioni delle schede</h1>
        <p className="text-xs text-muted-foreground">
          Chi apre la scheda vede solo le aree che può vedere. Scegli il ruolo e guarda che cosa resta.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {RUOLI.map((r) => (
          <button
            key={r.nome}
            type="button"
            onClick={() => setRuolo(r)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs",
              r.nome === ruolo.nome ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {r.nome}
            <span className={cn("ml-1 text-[10px]", r.nome === ruolo.nome ? "opacity-80" : "text-muted-foreground")}>
              {r.descrizione}
            </span>
          </button>
        ))}
      </div>

      <div className="rounded-md border bg-slate-50 px-3 py-2 text-xs">
        <span className="font-medium">{ruolo.nome}</span> vede <span className="font-medium">{viste.length}</span> comunicazioni
        su {INVII.length} — aree: {aree.join(", ") || "nessuna"}.
        {nascoste > 0 && <span className="text-muted-foreground"> {nascoste} nascoste dal permesso.</span>}
      </div>

      <div className="space-y-1.5">
        {viste.map((r) => (
          <div key={r.id} className="flex items-start gap-2">
            <span
              className={cn(
                "mt-1 shrink-0 rounded px-1 text-[10px] ring-1",
                r.fonte === "dal database"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-amber-50 text-amber-700 ring-amber-200",
              )}
            >
              {r.fonte}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] text-muted-foreground">scheda di {r.cliente}</p>
              <RigaInvioEmail invio={r} mostraGiorno />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
