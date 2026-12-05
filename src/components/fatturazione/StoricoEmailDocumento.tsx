import { usePermissions } from "@/hooks/usePermissions";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Loader2, Mail, MailCheck, MailOpen, Paperclip } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * «C'è un modo per vedere le fatture inviate tramite mail?» (titolare, 30/11/2026).
 *
 * Le email partite per questo documento: quando, a chi, con quali allegati e com'è
 * andata. Finché non c'era, chi spediva una fattura non sapeva più se l'aveva già
 * spedita né a quale indirizzo, e l'unica traccia stava in un registro tecnico in
 * Impostazioni. Le righe arrivano da `documento_email_storico` (o
 * `fattura_importata_email_storico` per le fatture importate da un altro gestionale):
 * la tabella delle email resta chiusa, la funzione filtra a monte.
 */

export interface InvioEmailDocumento {
  inviata_il: string;
  destinatario: string | null;
  oggetto: string | null;
  stato: string | null;
  consegnata_il: string | null;
  aperta_il: string | null;
  errore: string | null;
  allegati: string[] | null;
}

const ESITO: Record<string, { testo: string; variante: "secondary" | "destructive" | "outline" }> = {
  sent: { testo: "Inviata", variante: "secondary" },
  delivered: { testo: "Consegnata", variante: "secondary" },
  bounced: { testo: "Respinta", variante: "destructive" },
  failed: { testo: "Non partita", variante: "destructive" },
  complained: { testo: "Segnalata come spam", variante: "destructive" },
};

function useGrantedDocumentHistory() {
  const p = usePermissions();
  return !p.isAdmin && p.actionPolicy?.actions["email_documenti.3"]?.decision === "allow";
}

export function useStoricoEmailDocumento(id: string | null | undefined, importata = false, attivo = true) {
  const canRead = useNativeEmailAction("email_documenti.3");
  const grantedHistory = useGrantedDocumentHistory();
  const query = useQuery({
    queryKey: ["documento-email-storico", id, importata, grantedHistory],
    enabled: canRead && attivo && !!id,
    queryFn: async (): Promise<InvioEmailDocumento[]> => {
      const { data, error } = await (supabase as any).rpc(
        grantedHistory ? "authorization_document_email_history" : importata ? "fattura_importata_email_storico" : "documento_email_storico",
        grantedHistory ? { _kind: importata ? "invoice" : "fiscal", _document: id } : importata ? { p_fattura: id } : { p_documento: id },
      );
      if (error) throw error;
      return (data ?? []) as InvioEmailDocumento[];
    },
    // Lo storico non è il cuore della pagina: se la funzione non c'è (permesso
    // mancante) il pannello sparisce invece di riprovare.
    retry: false,
  });
  return { ...query, data: canRead ? query.data : undefined };
}

const quando = (d: string | null) => (d ? format(new Date(d), "d MMM yyyy 'alle' HH:mm", { locale: it }) : "");

export function StoricoEmailDocumento({ id, importata = false }: { id: string | null | undefined; importata?: boolean }) {
  const t = useT();
  const { data: invii, isLoading, isError } = useStoricoEmailDocumento(id, importata);

  if (!id || isError) return null;
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {t("Controllo gli invii precedenti…")}
      </div>
    );
  }
  if (!invii || invii.length === 0) return null;

  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium">
        <MailCheck className="h-3.5 w-3.5 text-emerald-600" />
        {invii.length === 1
          ? t("Già inviata una volta")
          : t("Già inviata {n} volte", { n: String(invii.length) })}
      </div>
      <ul className="space-y-1.5">
        {invii.map((invio, i) => {
          const esito = ESITO[String(invio.stato ?? "")] ?? { testo: invio.stato ?? "—", variante: "outline" as const };
          const allegati = invio.allegati ?? [];
          return (
            <li key={`${invio.inviata_il}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="tabular-nums text-muted-foreground">{quando(invio.inviata_il)}</span>
              <span className="font-medium">{invio.destinatario || "—"}</span>
              <Badge variant={esito.variante} className="h-4 px-1.5 text-[10px]">{t(esito.testo)}</Badge>
              {invio.aperta_il && (
                <span className="text-muted-foreground">{t("aperta {quando}", { quando: quando(invio.aperta_il) })}</span>
              )}
              {allegati.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Paperclip className="h-3 w-3" />
                  {allegati.join(", ")}
                </span>
              ) : (
                <span className="text-amber-600">{t("senza allegato")}</span>
              )}
              {invio.errore && <span className="text-destructive">{invio.errore}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─── L'ultimo invio, per la colonna «Email» degli elenchi ────────────────────

/**
 * Una sola andata per tutta la pagina: gli id delle righe visibili entrano in
 * `documenti_email_ultimo_invio`, e ogni cella legge il suo dal contesto. Una query
 * per riga, su un elenco da cento fatture, sarebbe cento chiamate.
 */
export interface UltimoInvio {
  documento_id: string;
  inviata_il: string;
  destinatario: string | null;
  stato: string | null;
  invii: number;
}

const ContestoInvii = createContext<Map<string, UltimoInvio>>(new Map());

export function InviiEmailDocumenti({ ids, children }: { ids: string[]; children: ReactNode }) {
  // La chiave cambia solo quando cambia l'insieme, non a ogni render.
  const canRead = useNativeEmailAction("email_documenti.3");
  const grantedHistory = useGrantedDocumentHistory();
  const chiave = useMemo(() => [...new Set(ids)].sort().join(","), [ids]);
  const { data } = useQuery({
    queryKey: ["documenti-email-ultimo-invio", chiave, grantedHistory],
    enabled: canRead && chiave.length > 0,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<UltimoInvio[]> => {
      const { data, error } = await (supabase as any).rpc(grantedHistory ? "authorization_document_email_latest" : "documenti_email_ultimo_invio", grantedHistory ? {
        _kinds: ["fiscal"], _documents: chiave.split(","),
      } : { p_documenti: chiave.split(",") });
      if (error) throw error;
      return (data ?? []) as UltimoInvio[];
    },
  });
  const mappa = useMemo(
    () => new Map((canRead ? data ?? [] : []).map((r) => [r.documento_id, r])),
    [canRead, data],
  );
  return <ContestoInvii.Provider value={mappa}>{children}</ContestoInvii.Provider>;
}

/** L'ultimo invio di questo documento, se la pagina l'ha chiesto. */
export function useUltimoInvio(id: string): UltimoInvio | undefined {
  return useContext(ContestoInvii).get(id);
}

/** La cella: «30/11 · a nome@cliente.it», oppure un trattino se non è mai partita. */
export function EmailInviataCella({ id }: { id: string }) {
  const t = useT();
  const invio = useUltimoInvio(id);
  if (!invio) return <span className="text-muted-foreground">—</span>;
  const respinta = invio.stato === "bounced" || invio.stato === "failed";
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs ${respinta ? "text-destructive" : ""}`}
      title={t("Ultimo invio a {destinatario}{altri}", {
        destinatario: String(invio.destinatario ?? ""),
        altri: invio.invii > 1 ? t(" · {n} invii in tutto", { n: String(invio.invii) }) : "",
      })}
    >
      <MailCheck className="h-3.5 w-3.5" />
      {format(new Date(invio.inviata_il), "d MMM", { locale: it })}
      {invio.invii > 1 && <span className="text-muted-foreground">×{invio.invii}</span>}
    </span>
  );
}

// ─── Lo storico delle mail di un cliente, nella sua scheda ───────────────────

/**
 * «Se vado nella pagina del cliente devo vedere anche lo storico delle mail inviate»
 * (titolare, 30/11/2026). Le conversazioni della casella stanno già nella scheda Email;
 * qui ci sono le email PARTITE dall'azienda verso quell'indirizzo — fatture e documenti
 * compresi, con l'allegato e com'è andata. Le dà `cliente_email_storico`.
 */
export interface InvioEmailCliente extends InvioEmailDocumento {
  documento_id: string | null;
  documento: string | null;
}

export function StoricoEmailCliente({ email, limite = 20 }: { email: string | null | undefined; limite?: number }) {
  const t = useT();
  const canRead = useNativeEmailAction("email_documenti.3");
  const { data: invii, isLoading, isError } = useQuery({
    queryKey: ["cliente-email-storico", email, limite],
    enabled: canRead && !!email,
    retry: false,
    queryFn: async (): Promise<InvioEmailCliente[]> => {
      const { data, error } = await (supabase as any).rpc("cliente_email_storico", {
        p_email: email,
        p_limite: limite,
      });
      if (error) throw error;
      return (data ?? []) as InvioEmailCliente[];
    },
  });

  if (!canRead || !email || isError) return null;
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {t("Carico i documenti inviati…")}
      </div>
    );
  }
  if (!invii || invii.length === 0) return null;

  return (
    <section className="rounded-lg border">
      <header className="flex items-center gap-2 border-b bg-muted/30 px-3 py-2">
        <MailCheck className="h-4 w-4 text-emerald-600" />
        <h3 className="text-sm font-medium">{t("Documenti inviati per email")}</h3>
        <span className="text-xs text-muted-foreground">{t("{n} invii", { n: String(invii.length) })}</span>
      </header>
      <ul className="divide-y">
        {invii.map((invio, i) => {
          const esito = ESITO[String(invio.stato ?? "")] ?? { testo: invio.stato ?? "—", variante: "outline" as const };
          const allegati = invio.allegati ?? [];
          return (
            <li key={`${invio.inviata_il}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs">
              <span className="tabular-nums text-muted-foreground">{quando(invio.inviata_il)}</span>
              <span className="font-medium">{invio.documento || invio.oggetto || "—"}</span>
              <Badge variant={esito.variante} className="h-4 px-1.5 text-[10px]">{t(esito.testo)}</Badge>
              {invio.aperta_il && <span className="text-muted-foreground">{t("aperta")}</span>}
              {allegati.length > 0 && (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Paperclip className="h-3 w-3" />{allegati.join(", ")}
                </span>
              )}
              {invio.errore && <span className="text-destructive">{invio.errore}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ─── Lo scadenzario: il cliente l'ha almeno aperta? ──────────────────────────

/**
 * «Non ha pagato» e «non l'ha nemmeno aperta» sono due solleciti diversi (30/11/2026).
 * Qui, per le fatture visibili nello scadenzario, l'ultimo invio e se è stato aperto:
 * una sola andata per pagina, letta dalle celle attraverso il contesto.
 */
export interface InvioFattura {
  fattura_id: string;
  inviata_il: string;
  aperta_il: string | null;
  destinatario: string | null;
  stato: string | null;
}

const ContestoFatture = createContext<Map<string, InvioFattura>>(new Map());

export function InviiEmailFatture({ ids, children }: { ids: (string | null | undefined)[]; children: ReactNode }) {
  const canRead = useNativeEmailAction("email_documenti.3");
  const grantedHistory = useGrantedDocumentHistory();
  const chiave = useMemo(
    () => [...new Set(ids.filter((i): i is string => !!i))].sort().join(","),
    [ids],
  );
  const { data } = useQuery({
    queryKey: ["fatture-email-ultimo-invio", chiave, grantedHistory],
    enabled: canRead && chiave.length > 0,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<InvioFattura[]> => {
      const { data, error } = await (supabase as any).rpc(grantedHistory ? "authorization_document_email_latest" : "fatture_email_ultimo_invio", grantedHistory ? {
        _kinds: ["invoice","fiscal"], _documents: chiave.split(","),
      } : { p_fatture: chiave.split(",") });
      if (error) throw error;
      return (data ?? []) as InvioFattura[];
    },
  });
  const mappa = useMemo(() => new Map((canRead ? data ?? [] : []).map((r) => [r.fattura_id, r])), [canRead, data]);
  return <ContestoFatture.Provider value={mappa}>{children}</ContestoFatture.Provider>;
}

/** L'icona accanto al documento: busta aperta se il cliente l'ha letta, chiusa se no. */
export function EmailAlCliente({ fatturaId }: { fatturaId: string | null | undefined }) {
  const t = useT();
  const invio = useContext(ContestoFatture).get(fatturaId ?? "");
  if (!invio) return null;
  const aperta = !!invio.aperta_il;
  return (
    <span
      className={`ml-1 inline-flex align-middle ${aperta ? "text-emerald-600" : "text-muted-foreground"}`}
      title={aperta
        ? t("Mandata per email il {quando} a {destinatario}, e aperta dal cliente", {
            quando: quando(invio.inviata_il), destinatario: String(invio.destinatario ?? ""),
          })
        : t("Mandata per email il {quando} a {destinatario}, non ancora aperta", {
            quando: quando(invio.inviata_il), destinatario: String(invio.destinatario ?? ""),
          })}
      aria-label={aperta ? t("Aperta dal cliente") : t("Inviata, non ancora aperta")}
    >
      {aperta ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
    </span>
  );
}
