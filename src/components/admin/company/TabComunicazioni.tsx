import { CompanyDeliveryHistory } from "./CompanyDeliveryHistory";
import { useMemo, useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { NuovaComunicazioneModal } from "./NuovaComunicazioneModal";
import { useComunicazioniAzienda, type ComunicazioneRow, type NuovaComunicazione } from "@/hooks/useComunicazioniAzienda";
import { useAuth } from "@/contexts/AuthContext";

interface TabComunicazioniProps {
  companyId: string;
}

const TIPO: Record<ComunicazioneRow["tipo"], string> = { email: "Email", sms: "SMS", notifica_inapp: "In-app" };
const STATO: Record<ComunicazioneRow["stato"], { label: string; className?: string }> = {
  inviato: { label: "Inviato" },
  consegnato: { label: "Consegnato", className: "text-emerald-700 dark:text-emerald-400" },
  fallito: { label: "Fallito", className: "font-medium text-destructive" },
  in_coda: { label: "In coda", className: "text-orange-700 dark:text-orange-300" },
};
const stato = (c: ComunicazioneRow) => <span className={STATO[c.stato].className}>{STATO[c.stato].label}</span>;
const quando = (c: ComunicazioneRow) => format(new Date(c.created_at), "dd/MM/yyyy HH:mm", { locale: it });

export function TabComunicazioni({ companyId }: TabComunicazioniProps) {
  const { user, profile } = useAuth();
  // FIX: usa il nome non-typo. Vecchio alias `inviaComuinicazione` ancora
  // disponibile per retrocompat ma il code-path corrente è quello pulito.
  const { comunicazioni, isLoading, isError, inviaComunicazione } =
    useComunicazioniAzienda(companyId);
  const [modalOpen, setModalOpen] = useState(false);
  const [tipoFilter, setTipoFilter] = useState<
    "all" | ComunicazioneRow["tipo"]
  >("all");
  const [statoFilter, setStatoFilter] = useState<
    "all" | ComunicazioneRow["stato"]
  >("all");

  // Nome operatore reale per audit (prima sempre null in DB)
  const operatorName = (() => {
    if (profile?.first_name || profile?.last_name) {
      return `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();
    }
    return user?.email ?? null;
  })();

  // FIX: nuovo signature onSubmit con callbacks separati → reset solo on success
  const handleInvia = (
    data: NuovaComunicazione,
    callbacks: { onSuccess: () => void },
  ) => {
    inviaComunicazione.mutate(
      {
        ...data,
        company_id: companyId,
        inviato_da_nome: data.inviato_da_nome ?? operatorName ?? undefined,
      },
      { onSuccess: callbacks.onSuccess },
    );
  };

  // KPI counts (always sui dati grezzi, indipendenti dai filtri)
  const counts = useMemo(() => {
    const acc = {
      total: comunicazioni.length,
      email: 0,
      sms: 0,
      notifica_inapp: 0,
      consegnato: 0,
      fallito: 0,
      in_coda: 0,
    };
    comunicazioni.forEach((c) => {
      acc[c.tipo]++;
      if (c.stato === "consegnato") acc.consegnato++;
      else if (c.stato === "fallito") acc.fallito++;
      else if (c.stato === "in_coda") acc.in_coda++;
    });
    return acc;
  }, [comunicazioni]);

  const filtered = useMemo(() => {
    return comunicazioni.filter(
      (c) =>
        (tipoFilter === "all" || c.tipo === tipoFilter) &&
        (statoFilter === "all" || c.stato === statoFilter),
    );
  }, [comunicazioni, tipoFilter, statoFilter]);

  const registra = (nome: string) => <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setModalOpen(true)}><Plus />{nome}</Button>;

  return (
    <div className="space-y-3">
      {counts.total > 0 && (
        <NumeriPagina titolo="Comunicazioni annotate" icona={Mail} numeri={[
          { nome: "Totale", valore: counts.total },
          { nome: "Email", valore: counts.email },
          { nome: "SMS", valore: counts.sms },
          { nome: "Falliti", valore: counts.fallito, tono: "critico" },
        ]} />
      )}

      {counts.total > 3 && (
        <BarraElenco label="Filtri delle comunicazioni" sotto={(tipoFilter !== "all" || statoFilter !== "all") && (
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            {filtered.length} di {counts.total}
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => { setTipoFilter("all"); setStatoFilter("all"); }}>Reset filtri</Button>
          </p>
        )}>
          <Select value={tipoFilter} onValueChange={(v) => setTipoFilter(v as "all" | ComunicazioneRow["tipo"])}>
            <SelectTrigger aria-label="Tipo" className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti tipi</SelectItem>
              {Object.entries(TIPO).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={statoFilter} onValueChange={(v) => setStatoFilter(v as "all" | ComunicazioneRow["stato"])}>
            <SelectTrigger aria-label="Stato" className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti stati</SelectItem>
              {Object.entries(STATO).map(([id, { label }]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </BarraElenco>
      )}

      {isError ? <AvvisoScheda tono="errore">Impossibile caricare le comunicazioni</AvvisoScheda> : (
        <Riquadro titolo="Comunicazioni annotate dall’operatore" destra={registra("Registra comunicazione")}
          nota="Registra i contatti già avvenuti via email, SMS o notifica. Questa funzione non invia messaggi.">
          {isLoading ? <SchedaInAttesa /> : comunicazioni.length === 0 ? (
            <StatoVuoto icona={Mail} titolo="Nessuna comunicazione manuale annotata" testo="Gli invii automatici sono riportati qui sotto." azione={registra("Registra il primo contatto")} />
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nessuna comunicazione corrisponde ai filtri correnti</p>
          ) : (
            <TabellaScheda righe={filtered} chiave={(c) => c.id}
              colonne={[
                { nome: "Data", cella: quando },
                { nome: "Tipo", cella: (c) => TIPO[c.tipo] },
                { nome: "Oggetto", cella: (c) => c.oggetto || "—", classe: "max-w-56 truncate font-medium max-lg:max-w-32", title: (c) => c.oggetto ?? undefined },
                { nome: "Testo", cella: (c) => c.corpo, classe: "max-w-md truncate text-muted-foreground max-lg:max-w-40", title: (c) => c.corpo },
                { nome: "Stato", cella: stato },
                { nome: "Da", cella: (c) => [c.inviato_da_nome, c.is_automatica && "Automatica"].filter(Boolean).join(" · ") || "—" },
              ]}
              telefono={(c) => <>
                <p className="flex justify-between gap-2"><span className="truncate font-medium">{c.oggetto || TIPO[c.tipo]}</span><span className="shrink-0 text-xs">{stato(c)}</span></p>
                <p className="line-clamp-2 text-muted-foreground">{c.corpo}</p>
                <p className="text-xs text-muted-foreground">{[TIPO[c.tipo], quando(c), c.inviato_da_nome && `da ${c.inviato_da_nome}`, c.is_automatica && "Automatica"].filter(Boolean).join(" · ")}</p>
              </>} />
          )}
        </Riquadro>
      )}

      <CompanyDeliveryHistory companyId={companyId} />

      <NuovaComunicazioneModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSubmit={handleInvia}
        isLoading={inviaComunicazione.isPending}
      />
    </div>
  );
}
