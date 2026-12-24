import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { FiltriAttivi } from "@/components/admin/FiltriAttivi";
import { PULSANTE_BARRA } from "@/components/admin/vistePronteStile";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { Button } from "@/components/ui/button";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { UniformSelect } from "@/components/ui/uniform-select";
import { CompanyPicker } from "@/components/admin/users/CompanyPicker";
import { useIsMobile } from "@/hooks/use-mobile";
import { nomeRuolo, SENZA_AZIENDA, type FiltriDirectory } from "@/lib/admin/userDirectory";
import type { AccountsOverview, CompanyGroup } from "@/hooks/superadmin/useCompanyGroups";

const SELECT = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function UserFilters({ filtri, ricerca, onRicerca, overview, groups, onChange, onAzzera, viste, destra, conteggio }: {
  filtri: FiltriDirectory;
  ricerca: string;
  onRicerca: (testo: string) => void;
  overview: AccountsOverview | undefined;
  groups: CompanyGroup[];
  onChange: (modifica: { q?: string; azienda?: string; ruolo?: string; gruppo?: string }) => void;
  onAzzera: () => void;
  viste: ReactNode;
  /** Colonne, in fondo alla barra. */
  destra: ReactNode;
  /** Quante persone restano coi filtri scelti. */
  conteggio: string;
}) {
  const telefono = useIsMobile(640);
  const { azienda, ruolo, gruppo } = filtri;
  const attivi = [azienda, ruolo, gruppo].filter(Boolean).length;
  const companies = (overview?.companies ?? [])
    .flatMap((c) => (c.id ? [{ id: c.id, name: c.name }] : []))
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
  // Un valore arrivato dall'indirizzo resta selezionabile anche se l'elenco non è arrivato.
  const ruoli = [...new Set([...(overview?.roles ?? []), ...(ruolo ? [ruolo] : [])])];
  const gruppi = gruppo && !groups.some((g) => g.name === gruppo) ? [...groups, { name: gruppo, companyIds: [] }] : groups;

  const campi = (
    <div className="space-y-3">
      <div className="space-y-1 text-xs font-medium">
        <p aria-hidden="true">Azienda accessibile</p>
        <CompanyPicker value={azienda} companies={companies} onChange={(id) => onChange({ azienda: id, gruppo: "" })} />
      </div>
      <label className="flex flex-col gap-1 text-xs font-medium">Ruolo
        <UniformSelect aria-label="Ruolo" className={SELECT} value={ruolo} onChange={(e) => onChange({ ruolo: e.target.value })}>
          <option value="">Tutti i ruoli</option>
          {ruoli.map((r) => <option key={r} value={r}>{nomeRuolo(r)}</option>)}
        </UniformSelect>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">Gruppo aziendale
        <UniformSelect aria-label="Gruppo aziendale" className={SELECT} value={gruppo} onChange={(e) => onChange({ gruppo: e.target.value, azienda: "" })}>
          <option value="">Tutti i gruppi</option>
          {gruppi.map((g) => <option key={g.name} value={g.name}>{g.companyIds.length ? `${g.name} · ${g.companyIds.length} aziende` : g.name}</option>)}
        </UniformSelect>
      </label>
    </div>
  );

  const apri = (
    <Button type="button" variant="outline" className={PULSANTE_BARRA} aria-label={`Filtri utenti${attivi ? `, ${attivi} attivi` : ""}`}>
      <SlidersHorizontal aria-hidden="true" />Filtri
      {attivi > 0 && <span className="rounded-full bg-orange-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{attivi}</span>}
    </Button>
  );

  const chip = [
    filtri.q && { chiave: "q", testo: `Ricerca: ${filtri.q}`, togli: () => onChange({ q: "" }) },
    azienda && {
      chiave: "azienda",
      testo: azienda === SENZA_AZIENDA ? "Senza azienda principale" : `Azienda: ${companies.find((c) => c.id === azienda)?.name ?? "selezionata"}`,
      togli: () => onChange({ azienda: "" }),
    },
    ruolo && { chiave: "ruolo", testo: `Ruolo: ${nomeRuolo(ruolo)}`, togli: () => onChange({ ruolo: "" }) },
    gruppo && { chiave: "gruppo", testo: `Gruppo: ${gruppo}`, togli: () => onChange({ gruppo: "" }) },
  ].filter(Boolean) as Array<{ chiave: string; testo: string; togli: () => void }>;

  return (
    <BarraElenco label="Ricerca e filtri utenti" classeFiltri={FILTRI_A_CAPO} destra={destra}
      sotto={chip.length > 0 && <FiltriAttivi conteggio={conteggio} filtri={chip} onAzzera={onAzzera} />}>
      <CampoRicerca rigaIntera etichetta="Cerca utenti" placeholder="Nome, email, telefono o ID…" valore={ricerca} onCambia={onRicerca} />
      {viste}
      {telefono ? (
        <Sheet>
          <SheetTrigger asChild>{apri}</SheetTrigger>
          <SheetContent side="bottom" className="flex flex-col">
            <SheetHeader>
              <SheetTitle>Filtri utenti</SheetTitle>
              <SheetDescription className="sr-only">Azienda, ruolo e gruppo aziendale</SheetDescription>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto">{campi}</div>
            <SheetFooter className="flex-row gap-2">
              <Button type="button" variant="outline" className="h-11 flex-1" onClick={onAzzera}>Azzera</Button>
              <SheetClose asChild><Button type="button" className="h-11 flex-1">Mostra risultati</Button></SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      ) : (
        <Popover>
          <PopoverTrigger asChild>{apri}</PopoverTrigger>
          <PopoverContent align="start" aria-label="Filtri utenti" className="max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto">
            {campi}
            <div className="flex items-center justify-between border-t pt-3">
              <Button type="button" variant="ghost" size="sm" onClick={onAzzera}>Azzera ricerca e filtri</Button>
              <PopoverClose asChild><Button type="button" size="sm">Mostra risultati</Button></PopoverClose>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </BarraElenco>
  );
}
