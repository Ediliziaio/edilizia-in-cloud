/**
 * «Invia a tutte» (26/12/2026): le bozze scelte, un'email per ditta, un pulsante solo.
 *
 * Prima ogni bozza si apriva e si spediva da sola: tre ditte, tre composizioni. Qui l'email che manca si scrive nella
 * riga e resta nella scheda della ditta. Le email partono una alla volta: se una non va, le altre sì, e si riprova
 * solo quella. Una richiesta già spedita non riparte mai, nemmeno se resta da aggiornare il suo stato.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { AziendaDocumento } from "@/lib/documentiOperativi/modello";
import { htmlToPlainText } from "@/lib/emailTemplates";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { emailValida, inviaRichiestaEmail, LINK_IN_ANTEPRIMA, testoEmailRichiesta, type TracciaInvio } from "@/lib/subappaltatori/invioRichieste";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";
import { OfficeSelect } from "./OfficeSelect";

type Esito = { stato: "invio" | "inviata" | "errore"; motivo?: string };

export function InviaRichiesteDialog({ richieste, azienda, utenteId, tracce, creaLink, segnaInviata, onOccupato, onChiudi }: {
  richieste: readonly RichiestaDaLavorazioni[]; azienda: AziendaDocumento; utenteId: string;
  /** Vive fuori dal riquadro: chiuderlo e riaprirlo non fa dimenticare cosa è già partito. */
  tracce: Map<string, TracciaInvio>;
  creaLink?: (id: string) => Promise<string | null>;
  segnaInviata: (id: string) => Promise<unknown>;
  onOccupato?: (si: boolean) => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  // Quelle di quando si è aperto: una richiesta appena inviata esce dalle bozze ma qui deve restare a vista.
  const [elenco] = useState(() => [...richieste]);
  const [scritte, setScritte] = useState<Record<string, string>>({});
  const [escluse, setEscluse] = useState<ReadonlySet<string>>(new Set());
  const [esiti, setEsiti] = useState<Record<string, Esito>>({});
  const [casellaScelta, setCasella] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const idDitte = [...new Set(elenco.map((r) => r.dittaId))].sort();

  const contatti = useQuery({
    queryKey: ["contatti-richieste-subappalto", azienda.id, idDitte.join(",")],
    staleTime: 0,
    queryFn: async () => {
      const [ditte, schede] = await Promise.all([
        supabase.from("subappaltatori").select("id, email").eq("company_id", azienda.id).in("id", idDitte),
        supabase.from("subappaltatori_sicurezza").select("campo_subappaltatore_id, email").eq("company_id", azienda.id).in("campo_subappaltatore_id", idDitte),
      ]);
      if (ditte.error) throw ditte.error;
      const anagrafica = new Map((ditte.data ?? []).map((d) => [d.id, d.email?.trim() || ""]));
      const proposte = new Map(anagrafica);
      for (const s of schede.data ?? []) if (s.campo_subappaltatore_id && s.email?.trim() && !proposte.get(s.campo_subappaltatore_id)) proposte.set(s.campo_subappaltatore_id, s.email.trim());
      return { anagrafica, proposte };
    },
  });
  const caselle = useQuery({
    queryKey: ["email-compose-accounts", utenteId, azienda.id],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("v_email_oauth_connections_meta").select("id, provider, email_address, status")
        .eq("company_id", azienda.id).eq("user_id", utenteId).eq("status", "active");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; provider: string; email_address: string; status: string }>;
    },
  });
  const prima = elenco[0];
  const testo = useQuery({
    queryKey: ["testo-richiesta-subappalto", prima?.id],
    enabled: !!prima,
    queryFn: () => testoEmailRichiesta(prima, azienda, creaLink ? LINK_IN_ANTEPRIMA : null),
  });

  const casella = caselle.data?.find((c) => c.id === casellaScelta) ?? caselle.data?.[0];
  const emailDi = (r: RichiestaDaLavorazioni) => scritte[r.id] ?? contatti.data?.proposte.get(r.dittaId) ?? "";
  const fatta = (r: RichiestaDaLavorazioni) => esiti[r.id]?.stato === "inviata";
  const daInviare = elenco.filter((r) => !fatta(r) && !escluse.has(r.id));
  const senzaEmail = daInviare.filter((r) => !emailValida(emailDi(r)));
  const finito = elenco.every(fatta);
  const segna = (id: string, esito: Esito) => setEsiti((e) => ({ ...e, [id]: esito }));

  const invia = async () => {
    if (inCorso || !casella || !daInviare.length || senzaEmail.length) return;
    setInCorso(true);
    onOccupato?.(true);
    let partite = 0;
    let senzaScheda = 0;
    try {
      for (const r of daInviare) {
        segna(r.id, { stato: "invio" });
        const traccia = tracce.get(r.id) ?? {};
        tracce.set(r.id, traccia);
        const destinatario = emailDi(r).trim();
        try {
          await inviaRichiestaEmail({ richiesta: r, destinatario, azienda, utenteId, casellaId: casella.id, traccia, creaLink: creaLink && (() => creaLink(r.id)) });
        } catch (e) {
          segna(r.id, { stato: "errore", motivo: e instanceof Error ? t(e.message) : t("Invio fallito") });
          continue;
        }
        partite++;
        if (!contatti.data?.anagrafica.get(r.dittaId)) {
          const { data, error } = await supabase.from("subappaltatori").update({ email: destinatario })
            .eq("company_id", azienda.id).eq("id", r.dittaId).select("id");
          if (error || !data?.length) senzaScheda++;
        }
        try {
          await segnaInviata(r.id);
          segna(r.id, { stato: "inviata" });
        } catch {
          segna(r.id, { stato: "errore", motivo: t("Email partita, ma la richiesta risulta ancora in bozza. Riprova: l’email non viene rispedita.") });
        }
      }
    } finally {
      setInCorso(false);
      onOccupato?.(false);
    }
    if (partite) toast.success(t(partite === 1 ? "1 richiesta inviata." : "{n} richieste inviate.", { n: partite }));
    if (senzaScheda) toast.warning(t("L’email scritta qui non è stata salvata nella scheda della ditta."));
    if (partite) void qc.invalidateQueries({ queryKey: ["subappaltatori-per-affidare", azienda.id] });
  };

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !inCorso) onChiudi(); }}>
    <DialogContent className="flex max-h-[92dvh] flex-col gap-3 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{t(elenco.length === 1 ? "Invia la richiesta" : "Invia {n} richieste", { n: elenco.length })}</DialogTitle>
        <DialogDescription>{t("Ogni ditta riceve la propria email con il link per rispondere online, il PDF e il foglio Excel. Le ditte non si vedono tra loro.")}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        {caselle.isError && <p role="alert" className="text-sm text-destructive">{t("Impossibile caricare le caselle email.")} <Button variant="link" size="sm" onClick={() => void caselle.refetch()}>{t("Riprova")}</Button></p>}
        {caselle.data?.length === 0 && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          {t("Devi collegare almeno un account email per inviare messaggi.")}
          <Button asChild size="sm" variant="outline"><Link to="/azienda/impostazioni/mio-profilo?tab=email" onClick={onChiudi}>{t("Collega la casella")}</Link></Button>
        </div>}
        {contatti.isError && <p role="alert" className="text-sm text-destructive">{t("Ditte non disponibili.")} <Button variant="link" size="sm" onClick={() => void contatti.refetch()}>{t("Riprova")}</Button></p>}
        {casella && (caselle.data!.length > 1
          ? <div><p className="mb-1 text-xs font-medium">{t("Da")}</p><OfficeSelect label={t("Da")} className="h-9" value={casella.id} onValueChange={setCasella}
            options={caselle.data!.map((c) => ({ value: c.id, label: c.email_address }))} /></div>
          : <p className="text-sm"><span className="text-muted-foreground">{t("Da")}</span> {casella.email_address}</p>)}
        <ul className="divide-y rounded-lg border" aria-label={t("Ditte destinatarie")}>
          {elenco.map((r) => {
            const esito = esiti[r.id];
            const email = emailDi(r);
            const inclusa = !escluse.has(r.id);
            const errata = !!email.trim() && !emailValida(email);
            return <li key={r.id} className="grid gap-x-3 gap-y-1.5 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center">
              <label className="flex min-w-0 items-center gap-2">
                {elenco.length > 1 && <input type="checkbox" className="accent-primary" aria-label={t("Invia a {ditta}", { ditta: r.ditta })} checked={inclusa} disabled={inCorso || fatta(r)}
                  onChange={() => setEscluse((s) => { const n = new Set(s); if (inclusa) n.add(r.id); else n.delete(r.id); return n; })} />}
                <span className="min-w-0"><span className="block truncate font-medium" title={r.ditta}>{r.ditta}</span>
                  <span className="block text-xs text-muted-foreground">{t(r.righe.length === 1 ? "{n} voce" : "{n} voci", { n: r.righe.length })}</span></span>
              </label>
              {esito?.stato === "inviata"
                ? <p className="flex min-w-0 items-center gap-1.5 text-emerald-700"><CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /><span className="truncate">{t("Inviata a {email}", { email })}</span></p>
                : <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Input type="email" className="h-9" aria-label={t("Email di {ditta}", { ditta: r.ditta })} placeholder={contatti.isPending ? t("Caricamento…") : t("Scrivi l’email della ditta")}
                      value={email} disabled={inCorso || !inclusa || contatti.isPending || !!tracce.get(r.id)?.spedita} aria-invalid={errata || undefined}
                      onChange={(e) => setScritte((s) => ({ ...s, [r.id]: e.target.value }))} />
                    {esito?.stato === "invio" && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t("Invio in corso")} />}
                  </div>
                  {errata && <p className="mt-1 text-xs text-destructive">{t("Controlla l’indirizzo email.")}</p>}
                  {esito?.stato === "errore" && <p role="alert" className="mt-1 text-xs text-destructive">{esito.motivo}</p>}
                </div>}
            </li>;
          })}
        </ul>
        {contatti.data && elenco.some((r) => !contatti.data.anagrafica.get(r.dittaId)) && !finito &&
          <p className="text-xs text-muted-foreground">{t("Le email che mancavano restano salvate nella scheda della ditta.")}</p>}
        {testo.data && <details className="rounded-lg border text-sm">
          <summary className="cursor-pointer px-3 py-2 font-medium">{t("Leggi il testo dell’email")}</summary>
          <div className="space-y-2 border-t px-3 py-2">
            <p className="font-medium">{testo.data.oggetto}</p>
            <p className="whitespace-pre-line text-muted-foreground">{htmlToPlainText(testo.data.corpoHtml)}</p>
          </div>
        </details>}
      </div>
      <DialogFooter className="items-center gap-2 border-t pt-3">
        {!finito && senzaEmail.length > 0 && !contatti.isPending && <p className="mr-auto text-xs text-orange-800">{t(senzaEmail.length === 1 ? "Manca 1 email valida." : "Mancano {n} email valide.", { n: senzaEmail.length })}</p>}
        <Button variant={finito ? "default" : "outline"} disabled={inCorso} onClick={onChiudi}>{finito ? t("Fatto") : t("Più tardi")}</Button>
        {!finito && <Button disabled={inCorso || !casella || !contatti.data || !daInviare.length || senzaEmail.length > 0} onClick={() => void invia()}>
          {inCorso ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
          {t(daInviare.length === 1 ? "Invia a 1 ditta" : "Invia a {n} ditte", { n: daInviare.length })}
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
