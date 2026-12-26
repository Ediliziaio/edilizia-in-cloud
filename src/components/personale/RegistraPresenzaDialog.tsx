import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { UniformSelect } from "@/components/ui/uniform-select";
import { HrMensileRettifica } from "./HrMensileRettifica";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useGiornate } from "@/hooks/useGiornate";
import { useDailyHours } from "@/hooks/useDailyHours";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { giornoPresenzeValido } from "@/lib/personale/presenze";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import { RegistraAssenzaPresenze } from "./RegistraAssenzaPresenze";

type Persona = { id: string; employee_id: string | null; nome: string; cognome: string; reparto: string | null; attivo: boolean | null; data_assunzione: string | null; data_cessazione: string | null };
export function RegistraPresenzaDialog({ dataIniziale, oggi, onClose, onSaved, modoIniziale = "presenza", personaIniziale = "", orari }: {
  /** Entrata e uscita già timbrate in quel giorno: si correggono, non si riscrivono. */
  orari?: { entrata: string | null; uscita: string | null };
  modoIniziale?: "presenza" | "assenza"; personaIniziale?: string;
  dataIniziale: string; oggi: string; onClose: () => void; onSaved: (giorno: string) => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  const allowed = !!companyId && !permissions.isLoading && !permissions.solaLettura && permissions.canEditPersone;
  const [giorno, setGiorno] = useState(dataIniziale > oggi ? oggi : dataIniziale);
  const [persona, setPersona] = useState(personaIniziale);
  const [modo, setModo] = useState(modoIniziale);
  const [pending, setPending] = useState(false);
  const valida = giornoPresenzeValido(giorno) && giorno <= oggi;
  const profili = useQuery({
    queryKey: ["hr-profili-all", companyId, "registrazione-manuale"], enabled: allowed,
    queryFn: ({ signal }) => readAllPages<Persona>((from, to) => supabase.from("hr_profili")
      .select("id,employee_id,nome,cognome,reparto,attivo,data_assunzione,data_cessazione")
      .eq("company_id", companyId!).order("cognome").order("nome").order("id").range(from, to).abortSignal(signal)),
  });
  const giornate = useGiornate(valida ? giorno : oggi, valida ? giorno : oggi, { enabled: allowed && valida, refetchOnMount: "always" });
  const periodo = useMemo(() => ({ da: giorno, a: giorno }), [giorno]);
  // Le ore dei rapportini di quel giorno, per chi può vederle: si correggono insieme alla presenza.
  const cantiere = useDailyHours(undefined, periodo, { enabled: allowed && valida });
  const cantieri = useMemo(() => ({ nomi: new Map((cantiere.data?.orders ?? []).map(o => [o.id, o.name])), modificabili: cantiere.canEdit }), [cantiere.data?.orders, cantiere.canEdit]);
  const esistente = giornate.data?.find(g => g.profilo_id === persona);
  const disponibili = (profili.data ?? []).filter(p => giornate.data?.some(g => g.profilo_id === p.id) ||
    ((p.attivo || !!p.data_cessazione) && (!p.data_assunzione || p.data_assunzione <= giorno) && (!p.data_cessazione || p.data_cessazione >= giorno)));
  const scelta = disponibili.find(p => p.id === persona);
  const selezionata = !!scelta;
  const timbrature = orari && giorno === dataIniziale && persona === personaIniziale
    ? (["entrata", "uscita"] as const).flatMap((tipo) => orari[tipo] ? [{ id: tipo, profilo_id: persona, data_evento: giorno, tipo, ora_evento: orari[tipo], fonte: null as string | null }] : []) : [];
  const oreCantiere = scelta?.employee_id ? (cantiere.data?.lines ?? []).filter(r => r.employeeId === scelta.employee_id && r.day === giorno) : [];
  if (!allowed) return null;
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{t(modo === "assenza" ? "Ferie e permessi" : "Registra presenza")}</DialogTitle>
        <DialogDescription>{t("Ore per persona e giorno")}</DialogDescription>
      </DialogHeader>
      <div className="flex gap-2" role="group" aria-label={t("Tipo di registrazione")}>
        <Button variant={modo === "presenza" ? "secondary" : "ghost"} disabled={pending} onClick={() => setModo("presenza")}>{t("Presenza")}</Button>
        <Button variant={modo === "assenza" ? "secondary" : "ghost"} disabled={pending} onClick={() => setModo("assenza")}>{t("Ferie e permessi")}</Button>
      </div>
      <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="presenza-data">{t("Data")}</Label>
          <Input id="presenza-data" type="date" min="1900-01-01" max={oggi} value={giorno} onChange={e => setGiorno(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="presenza-persona">{t("Persona")}</Label>
          <UniformSelect id="presenza-persona" value={selezionata ? persona : ""} onChange={e => setPersona(e.target.value)} disabled={!valida || profili.isPending || giornate.isPending}>
            <option value="">{t("Seleziona persona")}</option>
            {disponibili.map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}{p.reparto ? ` · ${p.reparto}` : ""}</option>)}
          </UniformSelect></div>
      </fieldset>
      {!valida && <p role="alert">{t("Data non valida")}</p>}
      {profili.isError || giornate.isError ? <div role="alert"><p>{t("Impossibile caricare le presenze")}</p>
        <Button variant="outline" onClick={() => { void profili.refetch(); void giornate.refetch(); }}>{t("Riprova")}</Button></div>
        : profili.isPending || giornate.isPending || (cantiere.allowed && cantiere.loading) && valida ? <p role="status">{t("Caricamento delle presenze…")}</p>
        : valida && selezionata && (modo === "assenza" ? <RegistraAssenzaPresenze key={`${companyId}:${persona}:${giorno}`} company={companyId!} persona={persona} giorno={giorno} oggi={oggi} onPendingChange={setPending} onSaved={() => onSaved(giorno)} /> : <HrMensileRettifica key={`${companyId}:${persona}:${giorno}:${esistente?.updated_at ?? "nuova"}`}
          profiloId={persona} giorno={giorno} cella={{ giornata: esistente, timbrature, richieste: [], oreCantiere }} cantieri={cantieri}
          inizialmenteAperto onPendingChange={setPending} onCancel={onClose} onSaved={() => onSaved(giorno)} />)}
    </DialogContent>
  </Dialog>;
}
