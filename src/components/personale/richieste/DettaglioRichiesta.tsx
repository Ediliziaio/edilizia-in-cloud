import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { CheckCircle2, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SaldoRichiestaBox } from "@/components/personale/SaldoRichiestaBox";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { useCollegaRichiesta, useUpdateRichiestaStato, type RichiestaWithProfilo } from "@/hooks/useRichieste";
import { useRegoleRichieste } from "@/hooks/useRichiesteEstese";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { workingDates } from "@/lib/personale/calendarioLavorativo";
import { inizialiRichiedente, nomeRichiedente, type AssenzaCollega } from "@/lib/personale/richieste";
import { conSaldo } from "@/lib/personale/saldoRichiesta";
import { eAssenza, nomeTipoRichiesta, siPropongonoAltreDate } from "@/lib/personale/tipiRichiesta";
import type { HrProfilo, RichiestaStato } from "@/types/hr";
import { ProponiDate, StatoProposta } from "./AltreDate";
import { ChiManca } from "./ChiManca";
import { DocumentoRichiesta } from "./DocumentoRichiesta";
import { durataRichiesta, orariRettifica, periodoRichiesta, STATO_RICHIESTA } from "./testiRichiesta";

/** Richiesta arrivata senza scheda del personale: chi approva sceglie di chi è, poi può decidere. */
export function CollegaPersona({ richiesta: r, profili, abilitato }: { richiesta: RichiestaWithProfilo; profili: HrProfilo[]; abilitato: boolean }) {
  const t = useT();
  const collega = useCollegaRichiesta();
  // Se chi l'ha mandata ha già una scheda, è proposta lei.
  const [scelta, setScelta] = useState(r.profilo?.id || "");
  return (
    <div className="space-y-2 rounded-lg border border-orange-200 bg-orange-50 p-3">
      <p className="text-sm">{t("Questa richiesta non è collegata a una scheda del personale. Scegli di chi è, poi potrai approvarla o rifiutarla.")}</p>
      {abilitato && (
        <div className="flex gap-2">
          <Select value={scelta} onValueChange={setScelta}>
            <SelectTrigger className="min-w-0 flex-1 bg-white" aria-label={t("Persona")}><SelectValue placeholder={t("Seleziona persona…")} /></SelectTrigger>
            <SelectContent>
              {profili.filter((p) => p.attivo || p.id === scelta).map((p) => <SelectItem key={p.id} value={p.id}>{p.cognome} {p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button disabled={!scelta || collega.isPending} onClick={() => collega.mutate({ richiesta: r, profiloId: scelta })}>{t("Collega")}</Button>
        </div>
      )}
    </div>
  );
}

function useNomeUtente(id: string | null | undefined) {
  return useQuery({
    queryKey: ["hr-richiesta-decisa-da", id],
    enabled: !!id,
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("first_name,last_name").eq("id", id!).maybeSingle();
      return [data?.first_name, data?.last_name].filter(Boolean).join(" ") || null;
    },
  }).data ?? null;
}

const giornoOra = (iso: string) => format(new Date(iso), "d MMM yyyy, HH:mm", { locale: dateFnsCampo() });

/** Tutto quello che serve per decidere, in un posto solo. Su computer sta accanto all'elenco, su telefono in un pannello. */
export function DettaglioRichiesta({ richiesta: r, profili, assenti, puoDecidere, onDecisa }: {
  richiesta: RichiestaWithProfilo; profili: HrProfilo[]; assenti: AssenzaCollega[]; puoDecidere: boolean; onDecisa: () => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const festivita = useHrFestivita();
  const update = useUpdateRichiestaStato();
  const { disponibile, regole } = useRegoleRichieste(companyId);
  const [altreDate, setAltreDate] = useState(false);
  const [nota, setNota] = useState("");
  const decisaDa = useNomeUtente(r.approvata_da);
  const persona = profili.find((p) => p.id === r.profilo_id);
  const st = STATO_RICHIESTA[r.stato] ?? STATO_RICHIESTA.in_attesa;
  const attesa = r.stato === "in_attesa";
  const assenza = eAssenza(r.tipo);
  // Registrando un'assenza da Presenze motivo e risposta sono lo stesso testo: una volta basta.
  const risposta = r.note_risposta !== r.motivo ? r.note_risposta : null;

  const orari = orariRettifica(r, t);
  let lavorativi: string[] | null = null;
  if (assenza && !r.ore_richieste && r.data_inizio !== r.data_fine && persona?.giorni_lavorativi?.length && festivita.data) {
    try { lavorativi = workingDates(r.data_inizio, r.data_fine, persona.giorni_lavorativi, festivita.data); } catch { lavorativi = null; }
  }

  const decidi = (stato: RichiestaStato) => {
    if (!puoDecidere || !r.profilo_id) return;
    update.mutate({ id: r.id, stato, note_risposta: nota.trim() || r.note_risposta || undefined }, { onSuccess: onDecisa });
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
          style={{ backgroundColor: r.profilo?.colore_avatar || "hsl(var(--primary))" }}>{inizialiRichiedente(r)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold leading-tight">{r.profilo ? nomeRichiedente(r) : t(nomeRichiedente(r))}</h3>
          {(r.profilo?.mansione || r.profilo?.reparto) && <p className="truncate text-xs text-muted-foreground">{[r.profilo.mansione, r.profilo.reparto].filter(Boolean).join(" · ")}</p>}
          {r.profilo_id && <Link className="text-xs text-primary hover:underline max-sm:hidden" to={`/azienda/personale?tab=profili&hr_profilo=${r.profilo_id}`}>{t("Apri la scheda")}</Link>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${st.className}`}>{t(st.label)}</span>
      </div>

      <div>
        <p className="text-base font-semibold">{t(nomeTipoRichiesta(r.tipo))}</p>
        <p>{periodoRichiesta(r)} · {durataRichiesta(r, t)}
          {lavorativi != null && <span className="text-muted-foreground"> ({lavorativi.length === 1 ? t("1 di lavoro") : t("{n} di lavoro", { n: lavorativi.length })})</span>}</p>
        {orari && <p className="font-medium">{orari}</p>}
        <p className="text-xs text-muted-foreground">{t("Inviata il {data}", { data: giornoOra(r.created_at) })}</p>
      </div>

      {r.motivo && <blockquote dir="auto" className="whitespace-pre-line break-words rounded-lg bg-muted px-3 py-2">{r.motivo}</blockquote>}
      {disponibile && <DocumentoRichiesta richiesta={r} puoAggiungere={puoDecidere} />}

      {!r.profilo_id && <CollegaPersona key={r.id} richiesta={r} profili={profili} abilitato={puoDecidere && attesa} />}

      {attesa && persona && companyId && conSaldo(r.tipo) && <SaldoRichiestaBox companyId={companyId} persona={persona} richiesta={{ ...r, tipo: r.tipo }} />}
      {attesa && assenza && !conSaldo(r.tipo) && <p className="text-xs text-muted-foreground">{t("Non scala ferie, permessi o ROL.")}</p>}
      {attesa && assenza && <ChiManca dal={r.data_inizio} al={r.data_fine} assenti={assenti} giorni={lavorativi?.length ? lavorativi : null} />}
      {attesa && <StatoProposta richiesta={r} />}
      {attesa && r.tipo === "rettifica_timbratura" && (
        <p className="text-xs text-muted-foreground">{orari ? t("Approvando, la timbratura si corregge da sola.") : t("Approvare non cambia le timbrature.")}{" "}
          <Link className="text-primary underline" to={`/azienda/personale?tab=timbrature&hr_giorno=${r.data_inizio}${r.profilo_id ? `&hr_profilo=${r.profilo_id}` : ""}`}>{orari ? t("Vedi la giornata") : t("Correggile qui")}</Link>
        </p>
      )}

      {!attesa && (r.approvata_il || risposta) && (
        <div className="space-y-1 rounded-lg border px-3 py-2">
          {r.approvata_il && <p className="text-xs text-muted-foreground">{decisaDa
            ? t("Approvata il {data} da {nome}", { data: giornoOra(r.approvata_il), nome: decisaDa })
            : t("Approvata il {data}", { data: giornoOra(r.approvata_il) })}</p>}
          {risposta && <p dir="auto" className="break-words"><span className="text-muted-foreground">{t("Risposta:")}</span> {risposta}</p>}
        </div>
      )}

      {attesa && r.profilo_id && (puoDecidere ? altreDate ? <ProponiDate richiesta={r} onChiudi={() => setAltreDate(false)} onInviata={() => setAltreDate(false)} /> : (
        <div className="space-y-3 border-t pt-4">
          <div className="space-y-1.5">
            <Label htmlFor={`risposta-${r.id}`}>{t("Risposta (facoltativa)")}</Label>
            <Textarea id={`risposta-${r.id}`} rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={t("La legge chi ha fatto la richiesta")} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="text-red-700 hover:text-red-800" disabled={update.isPending} onClick={() => decidi("rifiutata")}><XCircle className="mr-1.5 size-4" />{t("Rifiuta")}</Button>
            <Button disabled={update.isPending} onClick={() => decidi("approvata")}><CheckCircle2 className="mr-1.5 size-4" />{t("Approva")}</Button>
          </div>
          {/* Senza accesso all'app nessuno potrebbe rispondere. */}
          {disponibile && persona?.user_id && siPropongonoAltreDate(r.tipo) && <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setAltreDate(true)}>{t("Proponi altre date")}</Button>}
        </div>
      ) : <p className="border-t pt-3 text-xs text-muted-foreground">{regole.responsabile_ufficio || regole.responsabile_squadra ? t("Decide un amministratore o il responsabile.") : t("Decide un amministratore dell'azienda.")}</p>)}

      {r.stato === "approvata" && r.profilo_id && puoDecidere && (
        <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={update.isPending}>{t("Annulla approvazione")}</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("Annullare l'approvazione?")}</AlertDialogTitle>
              <AlertDialogDescription>
                {orari ? t("Le timbrature tornano com'erano prima, se nessuno le ha cambiate dopo.") : conSaldo(r.tipo) ? t("Le ore o i giorni tornano nel saldo e la giornata in Presenze si aggiorna. La richiesta resta nello storico come revocata.")
                  : assenza || ["smart_working", "trasferta"].includes(r.tipo) ? t("La giornata in Presenze si aggiorna. La richiesta resta nello storico come revocata.") : t("La richiesta resta nello storico come revocata.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Chiudi")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => decidi("revocata")}>{t("Annulla approvazione")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
