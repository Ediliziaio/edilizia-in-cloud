import type { ReactNode } from "react";
import { Filter, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { UniformSelect } from "@/components/ui/uniform-select";
import { CompanyPicker } from "@/components/admin/users/CompanyPicker";
import { useIsMobile } from "@/hooks/use-mobile";
import { nomeRuolo, SENZA_AZIENDA, type FiltriDirectory } from "@/lib/admin/userDirectory";
import type { AccountsOverview, CompanyGroup } from "@/hooks/superadmin/useCompanyGroups";

const SELECT = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function UserFilters({ filtri, ricerca, onRicerca, overview, groups, onChange, onAzzera, viste, riepilogo }: {
  filtri: FiltriDirectory;
  ricerca: string;
  onRicerca: (testo: string) => void;
  overview: AccountsOverview | undefined;
  groups: CompanyGroup[];
  onChange: (modifica: { q?: string; azienda?: string; ruolo?: string; gruppo?: string }) => void;
  onAzzera: () => void;
  viste: ReactNode;
  riepilogo: ReactNode;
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
    <Button type="button" variant="outline" className="h-9 shrink-0 gap-2 px-3 max-sm:gap-1" aria-label={`Filtri utenti${attivi ? `, ${attivi} attivi` : ""}`}>
      <Filter aria-hidden="true" className="h-4 w-4" />Filtri
      {attivi > 0 && <Badge variant="secondary">{attivi}</Badge>}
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
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
      {viste}
      <div className="flex min-w-full flex-1 gap-2 sm:min-w-[380px]">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={ricerca} onChange={(e) => onRicerca(e.target.value)} aria-label="Cerca utenti"
            placeholder="Nome, email, telefono o ID…" className="h-9 pl-10" />
        </div>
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
            <PopoverContent align="end" aria-label="Filtri utenti" className="max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto">
              {campi}
              <div className="flex items-center justify-between border-t pt-3">
                <Button type="button" variant="ghost" size="sm" onClick={onAzzera}>Azzera ricerca e filtri</Button>
                <PopoverClose asChild><Button type="button" size="sm">Mostra risultati</Button></PopoverClose>
              </div>
            </PopoverContent>
          </Popover>
        )}
        {riepilogo}
      </div>
      </div>
      {chip.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chip.map((c) => (
            <Button key={c.chiave} type="button" variant="outline" size="sm" className="h-7 max-w-full gap-1 rounded-full border-blue-200 bg-blue-50 text-xs text-blue-900 hover:bg-blue-100 hover:text-blue-900"
              aria-label={`Rimuovi filtro ${c.testo}`} title={c.testo} onClick={c.togli}>
              <span className="truncate">{c.testo}</span><X aria-hidden="true" className="h-3 w-3 shrink-0" />
            </Button>
          ))}
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={onAzzera}>Azzera filtri</Button>
        </div>
      )}
    </div>
  );
}
