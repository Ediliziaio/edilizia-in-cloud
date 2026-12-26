import { UniformSelect } from "@/components/ui/uniform-select";
import { ConfrontoDocumentiLayout, PannelloDocumento } from "@/components/shared/ConfrontoDocumentiLayout";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowLeftRight,
  AlertTriangle,
  CheckCircle2,
  Package,
  Plus,
  X,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RigaApribile } from "@/components/ui/riga-apribile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OriginaliConfronto } from "@/components/fatturazione/OriginaliConfronto";
import { useOriginaliConfronto } from "@/hooks/useConfrontoFattura";
import { useControlloOrdiniDDT } from "@/hooks/useControlloOrdiniDDT";
import { useConsegneDDT } from "@/hooks/useConsegneDDT";
import { useDDTRighe, type DDTRicezione } from "@/hooks/useDDTRicezione";
import { usePermissions } from "@/hooks/usePermissions";
import {
  avvisoSenzaConfronto,
  controllaOrdini,
  progressoOrdine,
} from "@/lib/ddt/controlloOrdini";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { conSigla } from "@/lib/orders/conSigla";
import { ProposteOrdiniDDT } from "./ProposteOrdiniDDT";
import { CLASSE_DIALOG_CONFRONTO, RiepilogoConfronto, PannelliConfrontoMobile } from "@/components/acquisti/RiepilogoConfronto";
import { OriginaliOrdineConfronto } from "@/components/acquisti/OriginaliOrdineConfronto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const numero = (n: number | null) =>
  n == null
    ? "—"
    : Number(n).toLocaleString(intlCampo(), { maximumFractionDigits: 4, useGrouping: true });
const etichette = {
  completa: "Completa",
  parziale: "Parziale",
  da_ricevere: "Da ricevere",
  eccedenza: "Eccedenza",
};
const avvisoConsegne = "Se mancano articoli, sono danneggiati o non corrispondono, conferma solo la quantità accettata e segnala il problema nella verifica della bolla. Un reso riapre il residuo dell’ordine.";

export function ControlloOrdiniDDTCard({ ddt, apertoDallaScheda, onApertoChange, ordineIniziale, mostraOriginale, onApriConsegne }: {
  ddt: DDTRicezione;
  apertoDallaScheda?: boolean;
  onApertoChange?: (aperto: boolean) => void;
  ordineIniziale?: string | null;
  mostraOriginale?: boolean;
  onApriConsegne?: () => void;
}) {
  const tTesto = useT();
  const [apertoLocale, setApertoLocale] = useState(false);
  const aperto = apertoDallaScheda ?? apertoLocale;
  const setAperto = onApertoChange ?? setApertoLocale;
  const vaiAlleConsegne = useRef(false);
  const [pannelloMobile,setPannelloMobile]=useState("sinistra");
  const [ordineAttivo,setOrdineAttivo]=useState(ordineIniziale ?? "tutti");
  const [vistaOrdine,setVistaOrdine]=useState("righe");
  const [vistaDDTScelta,setVistaDDT]=useState<string | null>(null);
  const [filtroRighe,setFiltroRighe]=useState("tutte");
  const [cerca, setCerca] = useState("");
  const [collega, setCollega] = useState(false);
  const qc = useQueryClient();
  const permessi = usePermissions();
  const modificabile =
    !permessi.solaLettura &&
    (permessi.canManagePurchasing ||
      permessi.canEditOrders ||
      permessi.canEditWarehouse);
  const controllo = useControlloOrdiniDDT(ddt);
  const righe = useDDTRighe(ddt.id);
  const consegne = useConsegneDDT(ddt.company_id, ddt.id);
  const originali = useOriginaliConfronto(
    ddt.company_id,
    aperto
      ? {
          id: ddt.id,
          tipo: "ddt",
          numero: ddt.numero_ddt,
          data: ddt.data_ricezione,
          fornitore: "",
          collegato: true,
          righe: [],
          bolle: [],
          dati: ddt as unknown as Record<string, unknown>,
          avviso: null,
        }
      : undefined,
  );
  // Aperto dall'ordine parte dall'originale; se la bolla non ne ha, dalle sue righe.
  const vistaDDT = vistaDDTScelta ?? (mostraOriginale && originali.data?.length !== 0 ? "originale" : "righe");
  const candidati = useQuery<
    Array<{ id: string; oda_number: string; status: string }>
  >({
    queryKey: ["ddt-ordini-da-collegare", ddt.company_id, ddt.supplier_id],
    enabled: collega && !!ddt.supplier_id,
    queryFn: () =>
      loadCatalogPages((a, b) =>
        db
          .from("purchase_orders")
          .select("id,oda_number,status")
          .eq("company_id", ddt.company_id)
          .eq("supplier_id", ddt.supplier_id)
          .in("status", ["inviato", "confermato", "parziale", "ricevuto"])
          .order("oda_number", { ascending: false })
          .order("id")
          .range(a, b),
      ),
  });
  const salva = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db
        .from("ddt_ordini_acquisto")
        .insert({
          company_id: ddt.company_id,
          ddt_id: ddt.id,
          purchase_order_id: id,
        })
        .select("ddt_id")
        .single();
      if (error && error.code !== "23505") throw error;
      if (!error && !data)
        throw new Error("Il collegamento non è stato salvato.");
    },
    onSuccess: () => {
      setCollega(false);
      setCerca("");
      toast.success(tTesto("Ordine collegato. Le quantità si confermano all’arrivo."));
      for (const key of [
        ["ddt-controllo-ordini"],
        ["ddt-righe-ordine"],
        ["ddt-ricezione"],
        ["fattura-confronto"],
      ])
        void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: Error) =>
      toast.error(tTesto("Collegamento non salvato"), { description: e.message }),
  });
  const rimuovi = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db
        .from("ddt_ordini_acquisto")
        .delete()
        .eq("company_id", ddt.company_id)
        .eq("ddt_id", ddt.id)
        .eq("purchase_order_id", id)
        .select("ddt_id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error(
          tTesto("Il riferimento non è stato rimosso. Aggiorna e riprova."),
        );
    },
    onSuccess: () => {
      for (const key of [
        ["ddt-controllo-ordini"],
        ["ddt-righe-ordine"],
        ["ddt-ricezione"],
        ["fattura-confronto"],
      ])
        void qc.invalidateQueries({ queryKey: key });
      toast.success(
        tTesto("Riferimento aggiunto rimosso. Gli arrivi confermati restano conservati."),
      );
    },
    onError: (e: Error) =>
      toast.error(tTesto("Rimozione non salvata"), { description: e.message }),
  });
  const risultati = controllaOrdini(
    controllo.data?.righe ?? [],
    righe.data ?? [],
    consegne.data ?? [],
  );
  const progresso = progressoOrdine(risultati);
  const avviso = avvisoSenzaConfronto(
    controllo.data?.ordini.length ?? 0,
    risultati.length,
  );
  const errore = controllo.isError || righe.isError || consegne.isError;
  const caricamento =
    controllo.isLoading || righe.isLoading || consegne.isLoading;
  const ordineCollegato = controllo.data?.ordini.some(o => o.id === ordineAttivo) ? ordineAttivo : "tutti";
  const ordineSelezionato=controllo.data?.ordini.find(o=>o.id===ordineAttivo)??controllo.data?.ordini[0];
  const riepilogo = <RiepilogoConfronto indicatori={[
    {label:tTesto("Articoli completi"),valore:progresso.complete,tono:"verde",attivo:filtroRighe==="complete",onClick:()=>setFiltroRighe(filtroRighe==="complete"?"tutte":"complete")},
    {label:tTesto("Da completare"),valore:progresso.daCompletare,tono:"ambra",attivo:filtroRighe==="aperte",onClick:()=>setFiltroRighe(filtroRighe==="aperte"?"tutte":"aperte")},
    {label:tTesto("Bolle collegate"),valore:controllo.data?.bolle.length??0,onClick:()=>setFiltroRighe("tutte")},
  ]}/>;
  // Con un ordine solo il suo numero è già scritto sopra: la colonna spingeva «Mancano» fuori dalla scheda.
  const piuOrdini = new Set(risultati.map((r) => r.purchase_order_id)).size > 1;
  const tabella = (
    <div className="overflow-x-auto rounded-lg border">
      {/* Sul telefono tre colonne (articolo, quanto manca, stato): ordinati, ricevuti e «in questo DDT» stanno da computer. */}
      <table className="w-full text-[13px] max-sm:table-fixed">
        <caption className="sr-only">
          {tTesto("Quantità ordinate, ricevute su tutte le bolle e ancora da ricevere")}
        </caption>
        <thead className="h-9 bg-slate-50 text-[11px] text-slate-600">
          <tr>
            {[
              ...(piuOrdini ? [{ titolo: tTesto("Ordine"), soloLargo: true }] : []),
              { titolo: tTesto("Articolo") },
              { titolo: tTesto("U.M."), soloLargo: true },
              { titolo: tTesto("Ordinati"), destra: true, soloLargo: true },
              { titolo: tTesto("Ricevuti totali"), destra: true, soloLargo: true },
              { titolo: tTesto("In questa bolla"), destra: true, soloLargo: true },
              { titolo: tTesto("Accettati"), destra: true, soloLargo: true },
              { titolo: tTesto("Mancano"), destra: true },
              { titolo: tTesto("Stato"), destra: true },
            ].map((c: { titolo: string; destra?: boolean; soloLargo?: boolean }) => (
              <th
                key={c.titolo}
                className={`px-2 first:pl-3 last:pr-3 py-2 font-medium ${c.destra ? "text-right" : "text-left"} ${c.soloLargo ? "max-sm:hidden" : ""}`}
              >
                {c.titolo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {risultati.filter(r=>(ordineCollegato==="tutti"||r.purchase_order_id===ordineCollegato)&&(filtroRighe==="tutte"||filtroRighe==="complete"&&r.stato==="completa"||filtroRighe==="aperte"&&r.stato!=="completa")).map((r) => (
            <tr key={r.id} className="h-11 border-t hover:bg-slate-50/60">
              {piuOrdini && <td className="px-2 first:pl-3 last:pr-3 max-sm:hidden">
                <Link
                  to={`/azienda/ordini-acquisto/${r.purchase_order_id}`}
                  className="text-xs text-blue-700 hover:underline"
                >
                  {r.oda_number}
                </Link>
              </td>}
              <td className="px-2 first:pl-3 last:pr-3 py-2">
                <Link
                  to={`/azienda/ordini-acquisto/${r.purchase_order_id}`}
                  className="text-xs text-blue-700 hover:underline sm:hidden"
                >
                  {r.oda_number}
                </Link>
                <span
                  className="block max-w-[26rem] truncate font-medium"
                  title={r.description ?? undefined}
                >
                  {r.description || tTesto("Articolo")}
                </span>
                {r.unitaDaVerificare && <p className="mt-1 text-xs text-orange-800 sm:hidden">{tTesto("UM diverse o mancanti: verifica prima di confrontare le quantità.")}</p>}
              </td>
              <td className={`px-2 first:pl-3 last:pr-3 text-xs max-sm:hidden ${r.unitaDaVerificare || !r.unit_of_measure ? "text-orange-800" : "text-muted-foreground"}`}
                title={r.unitaDaVerificare ? tTesto("UM diverse o mancanti: verifica prima di confrontare le quantità.") : undefined}>
                {r.unit_of_measure || tTesto("Unità da verificare")}{r.unitaDaVerificare && r.unit_of_measure ? " · " + tTesto("Da verificare") : ""}
              </td>
              <td className="px-2 first:pl-3 last:pr-3 text-right tabular-nums max-sm:hidden">
                {numero(Number(r.quantity))}
              </td>
              <td className="px-2 first:pl-3 last:pr-3 text-right tabular-nums max-sm:hidden">
                {numero(Number(r.quantity_received ?? 0))}
              </td>
              <td className="px-2 first:pl-3 last:pr-3 text-right tabular-nums max-sm:hidden">{numero(r.inBolla)}</td>
              <td className="px-2 first:pl-3 last:pr-3 text-right tabular-nums text-muted-foreground max-sm:hidden"
                title={tTesto("Accettati da questa bolla: {accettataQui}", { accettataQui: String(numero(r.accettataQui) ?? "") })}>
                {numero(r.accettataQui)}
              </td>
              <td
                className={`px-2 first:pl-3 last:pr-3 text-right font-semibold tabular-nums ${r.daRicevere ? "text-orange-800" : "text-emerald-700"}`}
              >
                {numero(r.daRicevere)}
              </td>
              <td className="px-2 first:pl-3 last:pr-3 text-right">
                <span
                  className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${r.stato === "completa" ? "bg-emerald-50 text-emerald-800" : r.stato === "eccedenza" ? "bg-red-50 text-red-800" : "bg-orange-50 text-orange-800"}`}
                >
                  {tTesto(etichette[r.stato])}
                  {r.eccedenza ? ` +${numero(r.eccedenza)}` : ""}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ArrowLeftRight className="h-4 w-4 text-orange-600" />
            {tTesto("Controllo ordini e consegne")}
          </CardTitle>
          <div className="flex gap-2">
            {modificabile && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCollega((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                {tTesto("Collega ordine")}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={caricamento || errore}
              onClick={() => setAperto(true)}
            >
              {tTesto("Apri confronto")}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {tTesto("Un ordine può arrivare con più bolle; una bolla può consegnare più ordini. Contano solo le quantità confermate all’arrivo.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {!!controllo.data?.ordini.length && (
          <div
            className="flex flex-wrap gap-2"
            aria-label={tTesto("Ordini collegati alla bolla")}
          >
            {controllo.data.ordini.map((o) => (
              <span
                key={o.id}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs"
              >
                <Link
                  className="inline-flex items-center text-blue-700 hover:underline"
                  to={`/azienda/ordini-acquisto/${o.id}`}
                >
                  {o.oda_number}
                </Link>
                {modificabile && controllo.data.manuali?.includes(o.id) && (
                  <button
                    type="button"
                    aria-label={tTesto("Rimuovi il riferimento aggiunto {oda_number}", { oda_number: String(o.oda_number ?? "") })}
                    disabled={rimuovi.isPending}
                    onClick={() => rimuovi.mutate(o.id)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {collega && (
          <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
            <Input
              aria-label={tTesto("Cerca ordine da collegare")}
              placeholder={tTesto("Cerca il numero dell’ordine…")}
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
            />
            {!ddt.supplier_id ? (
              <p className="text-sm">{tTesto("Scegli prima il fornitore della bolla.")}</p>
            ) : candidati.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {tTesto("Ordini non disponibili.")}{" "}
                <button
                  className="underline"
                  onClick={() => void candidati.refetch()}
                >
                  {tTesto("Riprova")}
                </button>
              </p>
            ) : candidati.isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ul className="max-h-48 overflow-y-auto">
                {(candidati.data ?? [])
                  .filter(
                    (o) =>
                      !controllo.data?.ordini.some((c) => c.id === o.id) &&
                      o.oda_number.toLowerCase().includes(cerca.toLowerCase()),
                  )
                  .map((o) => (
                    <li key={o.id}>
                      <Button
                        className="w-full justify-between"
                        variant="ghost"
                        disabled={salva.isPending}
                        onClick={() => salva.mutate(o.id)}
                      >
                        {o.oda_number}
                        <Plus className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              {tTesto("Il collegamento conserva il riferimento e non registra merce né costi.")}
            </p>
          </div>
        )}
        {caricamento ? (
          <p className="text-sm text-muted-foreground">
            {tTesto("Controllo delle consegne…")}
          </p>
        ) : errore ? (
          <p role="alert" className="text-sm text-destructive">
            {tTesto("Confronto non disponibile.")}{" "}
            <button
              className="underline"
              onClick={() => {
                void controllo.refetch();
                void righe.refetch();
                void consegne.refetch();
              }}
            >
              {tTesto("Riprova")}
            </button>
          </p>
        ) : avviso ? (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">
            {avviso === "nessun_ordine"
              ? tTesto("Nessun ordine collegato. Puoi collegarlo oppure registrare questa consegna senza OdA.")
              : (controllo.data?.ordini.length ?? 0) > 1 ? tTesto("Gli ordini collegati non hanno articoli da confrontare: aggiungili nell’ordine, oppure conferma la consegna qui sotto senza confronto.") : tTesto("L’ordine collegato non ha articoli da confrontare: aggiungili nell’ordine, oppure conferma la consegna qui sotto senza confronto.")}
          </p>
        ) : (
          <>
            {riepilogo}
            {tabella}
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              {progresso.daCompletare ? (
                <Package className="h-4 w-4 shrink-0 text-orange-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              )}
              {progresso.daCompletare
                ? tTesto("Le quantità mancanti restano aperte per le prossime consegne, anche se questa bolla è già verificata.")
                : tTesto("Quantità degli ordini completate. La verifica del documento e le eventuali non conformità restano separate.")}
            </p>
          </>
        )}
      </CardContent>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className={CLASSE_DIALOG_CONFRONTO} onCloseAutoFocus={event => {
          if (!vaiAlleConsegne.current || !onApriConsegne) return;
          event.preventDefault();
          vaiAlleConsegne.current = false;
          onApriConsegne();
        }}>
          <DialogHeader className="border-b px-5 py-4">
            <DialogTitle>{tTesto("Confronto bolle e ordini")}</DialogTitle>
            <DialogDescription>{tTesto("{numero_ddt} · Controlla le righe e il residuo di ogni ordine.", { numero_ddt: String(ddt.numero_ddt ?? "") })}</DialogDescription>
          </DialogHeader>
          {modificabile&&<div className="shrink-0 border-b px-5 py-2"><ProposteOrdiniDDT compatto ddtId={ddt.id} righe={righe.data??[]} ordini={controllo.data?.righe??[]}/></div>}
          <div className="shrink-0 border-b px-5 py-2">{riepilogo}</div>
          <PannelliConfrontoMobile valore={pannelloMobile} onChange={setPannelloMobile} sinistra={tTesto("Bolla")} destra={tTesto("Ordini e conferme")}/>
          <ConfrontoDocumentiLayout>
            <Tabs value={vistaDDT} onValueChange={setVistaDDT} className="contents">
              <PannelloDocumento nome={conSigla(tTesto("Bolla"), ddt.numero_ddt)} lato="sinistra" attivo={pannelloMobile==="sinistra"}
                testata={<div className="space-y-2 border-b px-4 py-3 sm:px-5"><h3 className="text-sm font-semibold">{conSigla(tTesto("Bolla"), ddt.numero_ddt)}</h3><div className="flex h-8 items-center justify-between rounded-md border px-2 text-xs text-slate-600"><span>{ddt.data_ricezione?.split('-').reverse().join('/')}</span><span>{tTesto(righe.data?.length===1?"{n} voce":"{n} voci",{n:righe.data?.length??0})}</span></div></div>}
                viste={<div className="px-4 py-2 sm:px-5">                <TabsList className="h-8">
                  <TabsTrigger value="righe">{tTesto("Righe della bolla")}</TabsTrigger>
                  <TabsTrigger value="originale">
                    {tTesto("PDF / foto originali")}
                  </TabsTrigger>
                </TabsList>
</div>}>
                <TabsContent value="righe" className="m-0 px-4 pb-4 sm:px-5">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="h-9 bg-slate-50 text-xs">
                        <tr>
                          <th className="p-3 text-left">{tTesto("Articolo")}</th>
                          <th className="p-3 text-right">{tTesto("Quantità")}</th>
                          <th className="p-3 text-right">UM</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(righe.data ?? []).map((r) => (
                          <tr key={r.id} className="h-16 border-b">
                            <td className="max-w-0 p-3"><span className="block truncate" title={r.descrizione}>{r.descrizione}</span></td>
                            <td className="p-3 text-right tabular-nums">
                              {numero(r.quantita)}
                            </td>
                            <td className="p-3 text-right">
                              {r.unita_misura || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </TabsContent>
                <TabsContent value="originale" className="m-0 flex min-h-0 flex-1 flex-col px-4 pb-4 sm:px-5">
                  {originali.isLoading ? (
                    <p>{tTesto("Caricamento originali…")}</p>
                  ) : originali.isError ? (
                    <p role="alert">
                      {tTesto("Originali non disponibili.")}{" "}
                      <button onClick={() => void originali.refetch()}>
                        {tTesto("Riprova")}
                      </button>
                    </p>
                  ) : (
                    <OriginaliConfronto
                      companyId={ddt.company_id}
                      files={originali.data ?? []}
                    />
                  )}
                </TabsContent>

              </PannelloDocumento>
            </Tabs>
            <Tabs value={vistaOrdine} onValueChange={v=>{setVistaOrdine(v);if(v!=="righe"&&ordineCollegato==="tutti"&&ordineSelezionato)setOrdineAttivo(ordineSelezionato.id);}} className="contents">
              <PannelloDocumento nome={tTesto("Ordini di confronto")} lato="destra" attivo={pannelloMobile==="destra"}
                testata={<div className="space-y-2 border-b px-4 py-3 sm:px-5"><h3 className="text-sm font-semibold">{tTesto("Ordini di confronto")}</h3>                <UniformSelect aria-label={tTesto("Ordine da confrontare")} className="h-8 w-full rounded-md border px-2 text-xs" value={ordineCollegato} onChange={e=>setOrdineAttivo(e.target.value)}>
                  <option value="tutti">{tTesto("Tutti gli ordini collegati")}</option>{controllo.data?.ordini.map(o=><option key={o.id} value={o.id}>{o.oda_number}</option>)}
                </UniformSelect>
</div>}
                viste={<div className="px-4 py-2 sm:px-5">                  <TabsList className="h-8"><TabsTrigger value="righe" className="text-xs">{tTesto("Righe e residui")}</TabsTrigger><TabsTrigger value="inviato" className="text-xs">{tTesto("PDF nostro")}</TabsTrigger><TabsTrigger value="fornitore" className="text-xs">{tTesto("Conferma fornitore")}</TabsTrigger></TabsList>
</div>}>
                <TabsContent value={vistaOrdine} className={`m-0 px-4 pb-4 sm:px-5 ${vistaOrdine!=="righe"?"flex min-h-0 flex-1 flex-col":""}`}>
              {vistaOrdine==="righe"?tabella:ordineSelezionato?<OriginaliOrdineConfronto companyId={ddt.company_id} ordineId={ordineSelezionato.id} numero={ordineSelezionato.oda_number} attachmentUrl={ordineSelezionato.attachment_url} tipo={vistaOrdine==="inviato"?"inviato":"fornitore"}/>:<p className="text-xs">{tTesto("Collega prima un ordine.")}</p>}

                </TabsContent>
              </PannelloDocumento>
            </Tabs>
          </ConfrontoDocumentiLayout>
          <div className="flex shrink-0 flex-wrap items-start gap-3 border-t bg-slate-50/60 px-5 py-2">
              <details className="max-h-32 min-w-52 overflow-auto rounded-lg border bg-white px-3 py-2 text-xs">
                <RigaApribile className="font-medium">
                  {tTesto("Tutte le bolle di questi ordini ({n})", { n: controllo.data?.bolle.length ?? 0 })}
                </RigaApribile>
                <ul className="mt-3 space-y-2">
                  {controllo.data?.bolle.map((b) => (
                    <li key={b.id}>
                      <Link
                        className="text-blue-700 hover:underline"
                        to={`/azienda/ddt/${b.id}`}
                      >
                        {b.numero_ddt}
                      </Link>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {b.data_ricezione?.split("-").reverse().join("/")}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-orange-800 lg:hidden">{tTesto(avvisoConsegne)}</p>
              </details>
              <p className="hidden min-w-0 flex-1 gap-2 text-[11px] text-orange-800 lg:flex">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {tTesto(avvisoConsegne)}
              </p>

          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" aria-label={tTesto("Chiudi confronto")} onClick={() => setAperto(false)}>
              {tTesto("Chiudi")}
            </Button>
            {modificabile && (
              onApriConsegne ? (
                <Button type="button" onClick={() => {
                  vaiAlleConsegne.current = true;
                  setAperto(false);
                }}>{tTesto("Vai alla conferma quantità")}</Button>
              ) : (
                <Button asChild onClick={() => setAperto(false)}>
                  <a href="#consegne-ddt">{tTesto("Conferma le quantità arrivate")}</a>
                </Button>
              )
            )}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
