import { Button } from "@/components/ui/button";
import { clientView, type ClientView } from "@/lib/admin/clientNavigation";

export function ClientListViews({ params, onChange }: { params: URLSearchParams; onChange: (view: ClientView) => void }) {
  const selected = clientView(params);
  return <div className="space-y-2">
    <nav aria-label="Viste clienti" className="flex items-center gap-1 border-b pb-2">
      {([{ id: "all", label: "Tutti" }, { id: "follow", label: "Da seguire" }, { id: "trial", label: "Trial" }] as const).map(view =>
        <Button key={view.id} type="button" size="sm" variant={selected === view.id ? "secondary" : "ghost"} aria-pressed={selected === view.id} onClick={() => onChange(view.id)}>{view.label}</Button>)}
      {selected === null && <span className="ml-2 text-xs text-muted-foreground">Vista personalizzata</span>}
    </nav>
    {selected === "follow" && <p className="text-xs text-muted-foreground">Clienti con valutazione a rischio o critica. Ricerca e altri filtri restano applicati.</p>}
  </div>;
}
