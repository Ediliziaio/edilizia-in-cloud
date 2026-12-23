import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Loader2, Search, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { accessiCollegamenti, caricaContestoCollegamenti, cercaCollegamentiPianta } from "@/lib/planimetrie/collegamenti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Tipo = "commessa" | "cliente";

/** «Per chi è?»: il collegamento si sceglie prima di disegnare e la pianta nasce già al suo posto. */
export function ContestoNuovaPianta({ companyId, commessa, cliente, onCambia }: {
  companyId: string; commessa: string | null; cliente: string | null; onCambia: (tipo: Tipo, id: string | null) => void;
}) {
  const t = useT();
  const accessi = accessiCollegamenti(usePermissions());
  const [apri, setApri] = useState<Tipo | null>(null);
  const { data: mappa } = useQuery({
    queryKey: ["planimetrie", "contesto-nuova", companyId, commessa, cliente, accessi.commessa, accessi.cliente],
    queryFn: () => caricaContestoCollegamenti(companyId, {
      ...(commessa ? { commessa: { id: commessa, nome: "" } } : {}), ...(cliente ? { cliente: { id: cliente, nome: "" } } : {}),
    }, accessi),
    enabled: !!(commessa || cliente),
    staleTime: 60_000,
  });
  const voci = ([
    { tipo: "commessa", id: commessa, titolo: t("Commessa"), collega: t("Collega una commessa"), togli: t("Togli la commessa"), icona: ClipboardList },
    { tipo: "cliente", id: cliente, titolo: t("Cliente"), collega: t("Collega un cliente"), togli: t("Togli il cliente"), icona: Users },
  ] as const).filter((v) => accessi[v.tipo] || v.id);
  if (!voci.length) return null;
  return <section aria-label={t("Per chi è?")} className="flex flex-wrap items-center gap-2">
    {voci.map(({ tipo, id, titolo, collega, togli, icona: Icona }) => id
      ? <span key={tipo} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 py-1 pl-2.5 pr-1 text-sm">
        <Icona className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate"><span className="text-muted-foreground">{titolo}</span> {mappa?.[tipo][id]?.nome ?? ""}</span>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={togli} onClick={() => onCambia(tipo, null)}><X className="h-3.5 w-3.5" /></Button>
      </span>
      : <Button key={tipo} type="button" variant="outline" size="sm" className="gap-1.5 max-md:px-2 max-md:text-xs" onClick={() => setApri(tipo)}><Icona className="h-4 w-4" aria-hidden="true" />{collega}</Button>)}
    {apri && <ScegliScheda companyId={companyId} tipo={apri} onChiudi={() => setApri(null)} onScelta={(id) => { onCambia(apri, id); setApri(null); }} />}
  </section>;
}

function ScegliScheda({ companyId, tipo, onChiudi, onScelta }: { companyId: string; tipo: Tipo; onChiudi: () => void; onScelta: (id: string) => void }) {
  const t = useT();
  const [testo, setTesto] = useState("");
  const ricerca = useDebounce(testo, 250);
  const { data = [], isFetching, isError, refetch } = useQuery({
    queryKey: ["planimetrie-scelta-collegamento", companyId, tipo, ricerca, null],
    queryFn: () => cercaCollegamentiPianta(companyId, tipo, ricerca),
    staleTime: 30_000,
    retry: 1,
  });
  const cercando = isFetching || testo !== ricerca;
  const segnaposto = tipo === "commessa" ? t("Cerca per codice o descrizione della commessa…") : t("Cerca per nome, ragione sociale o email…");
  return <Dialog open onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
    <DialogContent className="flex max-h-[85dvh] w-[calc(100%-1rem)] max-w-md flex-col gap-3 rounded-2xl p-5">
      <DialogHeader className="text-left">
        <DialogTitle>{tipo === "commessa" ? t("Scegli la commessa") : t("Scegli il cliente")}</DialogTitle>
        <DialogDescription>{t("La pianta si salva già collegata.")}</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input autoFocus aria-label={segnaposto} placeholder={segnaposto} value={testo} onChange={(e) => setTesto(e.target.value)} className="h-10 pl-9" />
      </div>
      <div className="min-h-40 flex-1 overflow-y-auto" aria-busy={cercando}>
        {cercando ? <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 motion-safe:animate-spin" />{t("Cerco le schede esistenti…")}</p>
          : isError ? <div role="alert" className="space-y-2 py-4 text-sm"><p>{t("La ricerca non è disponibile in questo momento.")}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button></div>
            : !data.length ? <p className="py-6 text-sm text-muted-foreground">{t("Nessuna scheda trovata")}</p>
              : <ul className="divide-y">{data.map((s) => <li key={s.id}>
                <button type="button" onClick={() => onScelta(s.id)} className="w-full rounded-md px-2 py-2.5 text-left hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="block text-sm font-medium">{s.titolo ?? s.nome}</span>
                  {s.sottotitolo && <span className="line-clamp-1 block text-xs text-muted-foreground">{s.sottotitolo}</span>}
                </button>
              </li>)}</ul>}
      </div>
    </DialogContent>
  </Dialog>;
}
