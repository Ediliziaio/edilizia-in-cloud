import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Materiali usati in cantiere che la commessa non aveva: si raccolgono in una
 * bolla di entrata. Il costo poi arriva dall'ordine o dalla fattura del fornitore.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ScegliInElenco } from "@/components/orders/ScegliInElenco";
import { useAuth } from "@/contexts/AuthContext";
import { rigaDiContrattoSimile, type RigaContratto } from "@/lib/orders/rigaDiContrattoSimile";
import { disponibilePerCommessa, leggiPrenotatoCommessa } from "@/lib/magazzino/prenotatoCommessa";
import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { usePermissions } from "@/hooks/usePermissions";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

interface Riga { rapportino_id: string; chiave: string; data_lavoro: string; nome: string; quantita: number | null; unita: string | null; fornitore: string | null; provenienza?: string | null }
interface InAttesa { rapportino_id: string; data_lavoro: string; nome: string; quantita: number | null; unita: string | null }
const db = supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: unknown; error: Error | null }> };
const id = (r: Riga) => `${r.rapportino_id}/${r.chiave}`;

export function MaterialiDaRegolarizzare({ orderId }: { orderId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [numero, setNumero] = useState("");
  const [fornitore, setFornitore] = useState("");
  const [scarica, setScarica] = useState(false);
  /** Il prezzo che l'ufficio legge sulla bolla del fornitore. Senza, la bolla si fa lo stesso. */
  const [prezzi, setPrezzi] = useState<Record<string, string>>({});
  /** L'aggancio alla riga di contratto si propone, non si impone. */
  const [scollegati, setScollegati] = useState<ReadonlySet<string>>(new Set());
  const { canEditWarehouse } = usePermissions();
  const chiave = ["materiali-da-regolarizzare", orderId];
  const { data: righe = [] } = useQuery({
    queryKey: chiave,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("materiali_da_regolarizzare", { p_order_id: orderId });
      if (error) throw error;
      return (data ?? []) as Riga[];
    },
  });
  /**
   * Il materiale dichiarato in un rapportino INVIATO e non ancora approvato. Di sopra non ci può
   * stare: da lì si crea una bolla di entrata, e una bolla per merce che l'ufficio può ancora
   * rimandare indietro è peggio della riga mancante. Ma finché nessuno approva, di quel materiale
   * non sa niente nessuno — e il pannello non compariva nemmeno. Qui si vede, e si legge soltanto.
   */
  const { data: inAttesa = [] } = useQuery({
    queryKey: ["materiali-dichiarati-non-approvati", orderId],
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("materiali_dichiarati_non_approvati", { p_order_id: orderId });
      if (error) throw error;
      return (data ?? []) as InAttesa[];
    },
  });
  const daFare = Array.isArray(righe) ? righe : [];
  const attesa = Array.isArray(inAttesa) ? inAttesa : [];
  // Le righe di contratto della commessa: servono a riconoscere il materiale che era già previsto,
  // sia quando si fa la bolla sia quando si scarica dal magazzino.
  const { data: contratto = [] } = useQuery({
    queryKey: ["righe-contratto-regolarizza", orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from("order_items").select("id, name, description").eq("order_id", orderId).limit(1000);
      if (error) throw error;
      return (data ?? []) as RigaContratto[];
    },
  });
  const { data: fornitori = [] } = useQuery({
    queryKey: ["fornitori-nomi", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id && righe.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("suppliers").select("id, name").eq("company_id", effectiveCompany!.id).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const fornituraCliente = daFare.some(r => scelti.has(id(r)) && r.provenienza === "cliente");
  const fai = useMutation({
    mutationFn: async (azione: "bolla" | "ignora") => {
      const selezione = daFare.filter((r) => scelti.has(id(r))).map((r) => ({
        rapportino_id: r.rapportino_id, chiave: r.chiave,
        ...(azione === "bolla" && /^[0-9]+([.,][0-9]+)?$/.test(prezzi[id(r)] ?? "") ? { prezzo_unitario: (prezzi[id(r)] ?? "").replace(",", ".") } : {}),
        ...(azione === "bolla" && agganci.get(id(r)) ? { order_item_id: agganci.get(id(r))!.id } : {}),
      }));
      const { error } = await db.rpc("materiali_regolarizza", {
        p_order_id: orderId, p_righe: selezione, p_azione: azione, p_supplier_id: azione === "bolla" && fornitore ? fornitore : null, p_numero: numero || null, p_data: null,
      });
      if (error) throw error;
      return azione;
    },
    onSuccess: (azione) => {
      toast.success(azione === "bolla" ? t("Bolla di entrata creata") : t("Tolti dall'elenco"));
      setScelti(new Set()); setNumero(""); setFornitore(""); setPrezzi({}); setScollegati(new Set());
      void qc.invalidateQueries({ queryKey: chiave });
      void qc.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[0] === "string" && /ddt/i.test(queryKey[0]) });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Operazione non riuscita")),
  });
  if (!daFare.length && !attesa.length) return null;
  // Il materiale che il contratto già prevedeva: agganciato alla sua riga non si paga due volte.
  const giaAContratto = new Map(daFare.map((r) => [id(r), rigaDiContrattoSimile(r.nome, contratto)] as const));
  /** La decisione presa nell'elenco, già netta dei «è un'altra cosa»: vale per la bolla e per lo scarico. */
  const agganci = new Map(daFare.map((r) => [id(r), scollegati.has(id(r)) ? null : giaAContratto.get(id(r)) ?? null] as const));
  const inverti = (k: string) => setScelti((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    // Una riga da aprire (24/12/2026): aperto di serie, l'elenco spingeva gli articoli sotto la prima schermata.
    <section aria-label={t("Materiali da regolarizzare")} className="rounded-lg border bg-card text-[13px]">
    <details className="group/regolarizza">
      <summary className="cursor-pointer rounded-lg px-3 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {daFare.length > 0 && <h3 className="inline font-semibold text-orange-800 dark:text-orange-300">{t("Materiali da regolarizzare ({n})", { n: daFare.length })}</h3>}
        {attesa.length > 0 && <span className={daFare.length ? "ml-2 text-xs text-muted-foreground" : "font-medium"}>{daFare.length ? "· " : ""}{t("{n} in attesa", { n: attesa.length })}</span>}
      </summary>
      <div className="border-t px-3 pb-3 pt-2">
      {daFare.length > 0 && <>
        <p className="text-xs text-muted-foreground">{t("I materiali restano qui anche senza documenti. Se la merce è già stata ricevuta, verifica i collegamenti prima di creare una bolla o uno scarico.")}</p>
      </>}
      <ul className="mt-2 divide-y">
        {daFare.map((r) => (
          <li key={id(r)} className="flex items-center gap-2 py-1.5">
            <Checkbox checked={scelti.has(id(r))} onCheckedChange={() => inverti(id(r))} aria-label={t("Scegli {nome}", { nome: r.nome })} />
            <span className="min-w-0 flex-1 truncate" dir="auto">{r.nome}<Badge variant="outline" className="ml-1.5 py-0 text-[10px]">{t(
              r.provenienza === "magazzino" ? "dal magazzino" : r.provenienza === "cliente" ? "Fornito dal cliente"
              : r.provenienza === "acquistato" ? "Comprato direttamente" : r.provenienza === "fornitore" ? "Consegnato dal fornitore"
              : r.provenienza === "cantiere" ? "Già in cantiere" : "Origine da verificare"
            )}</Badge>{r.fornitore ? <span className="text-muted-foreground"> · {r.fornitore}</span> : null}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{format(parseISO(r.data_lavoro), "d MMM", { locale: dateFnsCampo() })}</span>
            <span className="shrink-0 font-semibold tabular-nums">{r.quantita?.toLocaleString(intlCampo()) ?? "—"} {r.unita ?? ""}</span>
            {scelti.has(id(r)) && r.provenienza !== "cliente" && (
              <Input
                className="h-7 w-24 shrink-0 text-right text-xs tabular-nums"
                inputMode="decimal"
                placeholder={t("€/unità")}
                aria-label={t("Prezzo al {unita} di {nome}", { unita: r.unita || t("pezzo"), nome: r.nome })}
                value={prezzi[id(r)] ?? ""}
                onChange={(e) => setPrezzi((p) => ({ ...p, [id(r)]: e.target.value }))}
              />
            )}
          </li>
        ))}
        {/* L'avviso sta sotto la riga a cui appartiene, non in fondo all'elenco. */}
        {daFare.filter((r) => scelti.has(id(r)) && giaAContratto.get(id(r))).map((r) => (
          <li key={`avviso-${id(r)}`} className="py-1 text-xs">
            {scollegati.has(id(r)) ? (
              <span className="text-muted-foreground">
                <span className="font-medium">{r.nome}</span>{" — "}{t("Costo a parte, non sulla riga del contratto.")}{" "}
                <button type="button" className="font-medium text-foreground underline underline-offset-2"
                  onClick={() => setScollegati((v) => { const n = new Set(v); n.delete(id(r)); return n; })}>{t("Rimettilo sulla riga")}</button>
              </span>
            ) : (
              <span className="text-orange-800 dark:text-orange-300">
                <span className="font-medium">{r.nome}</span>{" — "}{t("Il contratto lo prevedeva già: «{riga}». Lo mettiamo su quella riga, così non si paga due volte.", { riga: giaAContratto.get(id(r))!.name ?? giaAContratto.get(id(r))!.description ?? "" })}{" "}
                <button type="button" className="font-medium text-foreground underline underline-offset-2"
                  onClick={() => setScollegati((v) => new Set(v).add(id(r)))}>{t("È un'altra cosa")}</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {fornituraCliente && <p className="mt-2 text-sm">{t("La fornitura del cliente resta nel rapportino senza generare acquisti o scarichi. Seleziona separatamente gli altri materiali.")}</p>}
      {scelti.size > 0 && (
        <div className="mt-2 grid gap-1.5 sm:grid-cols-[1fr_1fr_auto_auto_auto]">
          <UniformSelect aria-label={t("Fornitore")} className="h-8 rounded-md border bg-background px-2 text-[13px]" value={fornitore} onChange={(e) => setFornitore(e.target.value)}>
            <option value="">{t("Fornitore (se lo sai)")}</option>
            {fornitori.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </UniformSelect>
          <Input aria-label={t("Numero bolla")} placeholder={t("Numero bolla (se c'è)")} className="h-8 text-[13px]" value={numero} onChange={(e) => setNumero(e.target.value)} />
          <Button size="sm" disabled={fai.isPending || fornituraCliente} onClick={() => fai.mutate("bolla")}>{t("Crea bolla di entrata")}</Button>
          {canEditWarehouse && <Button size="sm" variant="outline" disabled={fai.isPending || fornituraCliente} onClick={() => setScarica(true)}>{t("Scarica dal magazzino")}</Button>}
          <Button size="sm" variant="outline" disabled={fai.isPending} onClick={() => fai.mutate("ignora")}>{t("Non serve")}</Button>
        </div>
      )}
      {attesa.length > 0 && (
        <div className={daFare.length ? "mt-3 border-t pt-2" : ""}>
          <h3 className={daFare.length ? "text-xs font-semibold" : "font-semibold"}>
            {t("In attesa di approvazione ({n})", { n: attesa.length })}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("Dichiarati in cantiere, in rapportini non ancora approvati. Approva il rapportino e compaiono qui sopra.")}
          </p>
          <ul className="mt-1 divide-y opacity-70">
            {attesa.map((r, i) => (
              <li key={`${r.rapportino_id}/${r.nome}/${i}`} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 truncate" dir="auto">{r.nome}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{format(parseISO(r.data_lavoro), "d MMM", { locale: dateFnsCampo() })}</span>
                <span className="shrink-0 tabular-nums">{r.quantita?.toLocaleString(intlCampo()) ?? "—"} {r.unita ?? ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
    </details>
      {scarica && (
        <ScaricaDalMagazzino orderId={orderId} agganci={agganci} righe={daFare.filter((r) => scelti.has(id(r)))} onChiudi={(fatto) => {
          setScarica(false);
          if (!fatto) return;
          setScelti(new Set());
          void qc.invalidateQueries({ queryKey: chiave });
        }} />
      )}
    </section>
  );
}

interface Prodotto {
  id: string;
  name: string;
  quantity_available: number | null;
  unita_misura: string | null;
  warehouses: { name: string } | null;
}

/** Per ogni materiale, il prodotto vero del magazzino e quanto ne esce, nella sua unità. Il costo è quello del magazzino. */
function ScaricaDalMagazzino({ orderId, righe, agganci, onChiudi }: { orderId: string; righe: Riga[]; agganci: ReadonlyMap<string, RigaContratto | null>; onChiudi: (fatto: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const [prodotti, setProdotti] = useState<Record<string, string>>({});
  /** Solo le quantità corrette a mano: le altre vengono dal rapportino, se l'unità è la stessa. */
  const [scritte, setScritte] = useState<Record<string, string>>({});
  const { data: magazzino = [], isError, refetch } = useQuery({
    queryKey: ["magazzino-prodotti-scarico", effectiveCompany?.id, orderId],
    enabled: !!effectiveCompany?.id,
    queryFn: async () => {
      const prodotti: Prodotto[] = [];
      // Per la sua commessa conta anche ciò che è già da parte per lei, e mai ciò che è da parte per le altre.
      const prenotato = await leggiPrenotatoCommessa(orderId);
      const limite = 500;
      for (let da = 0; ; da += limite) {
        const { data, error } = await supabase.from("warehouse_stock")
          .select("id, name, quantity_available, unita_misura, warehouses(name)")
          // Gli articoli a matricola escono dal Magazzino, dove si sceglie la matricola.
          .eq("company_id", effectiveCompany!.id).eq("tracking_mode", "fungible").gt("quantity", 0)
          .order("name").order("id").range(da, da + limite - 1);
        if (error) throw error;
        prodotti.push(...(data ?? []).map((p) => ({ ...p, quantity_available: disponibilePerCommessa(p, prenotato) })).filter((p) => p.quantity_available > 0));
        if (!data || data.length < limite) return prodotti;
      }
    },
  });
  const opzioni = magazzino.map((p) => ({ id: p.id, name: `${[p.name, p.warehouses?.name, p.unita_misura].filter(Boolean).join(" · ")} · ${t("{n} disponibili", { n: (p.quantity_available ?? 0).toLocaleString(intlCampo()) })}` }));
  // Prima il nome identico, poi la somiglianza per parole — la stessa della riga di contratto.
  // Col solo nome identico «pannelli in polistirene» non trovava «Pannello polistirene EPS 100»
  // e l'ufficio doveva cercarlo a mano fra centinaia di prodotti (visto su Demo 2, 09/12/2026).
  const normalizza = (nome: string) => nome.trim().toLowerCase();
  const perNome = new Map<string, string>();
  for (const p of magazzino) {
    const nome = normalizza(p.name);
    perNome.set(nome, perNome.has(nome) ? "" : p.id);
  }
  const candidati = magazzino.map((p): RigaContratto => ({ id: p.id, name: p.name, description: null }));
  const scelte = new Map<string, string>();
  for (const r of righe) {
    const scelta = prodotti[id(r)]?.trim() ?? perNome.get(normalizza(r.nome))
      ?? rigaDiContrattoSimile(r.nome, candidati)?.id ?? "";
    scelte.set(id(r), scelta);
  }
  const prodottoDi = (r: Riga) => scelte.get(id(r)) ?? "";
  const perId = new Map(magazzino.map(p => [p.id, p]));
  const unitaDi = (r: Riga) => perId.get(prodottoDi(r))?.unita_misura?.trim() || "pz";
  const quantitaDi = (r: Riga) => scritte[id(r)]
    ?? (unitaConsumoConfrontabile(r.unita) === unitaConsumoConfrontabile(unitaDi(r)) ? testoDelNumero(r.quantita) : "");
  const richieste = new Map<string, number>();
  for (const r of righe) {
    const prodotto = prodottoDi(r);
    richieste.set(prodotto, Number(((richieste.get(prodotto) ?? 0) + (numeroScritto(quantitaDi(r)) || 0)).toPrecision(15)));
  }
  const erroreRiga = (r: Riga) => {
    const prodotto = prodottoDi(r);
    if (!perId.has(prodotto)) return t("Scegli il prodotto e verifica il magazzino di origine.");
    const q = numeroScritto(quantitaDi(r));
    if (!q) return t("Scrivi quanto è uscito, in {unita}. La quantità del rapportino resta invariata.", { unita: unitaDi(r) });
    if (unitaConsumoConfrontabile(unitaDi(r)) === "pz" && !Number.isInteger(q)) return t("Questo articolo si conta a pezzi interi.");
    if ((richieste.get(prodotto) ?? 0) > (perId.get(prodotto)?.quantity_available ?? 0)) {
      return t("La quantità supera la disponibilità del magazzino.");
    }
    return null;
  };
  const pronto = !isError && righe.length > 0 && righe.every(r => !erroreRiga(r));
  const conferma = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("materiali_scarica_magazzino", {
        p_order_id: orderId,
        p_righe: righe.map((r) => ({
          rapportino_id: r.rapportino_id, chiave: r.chiave, stock_item_id: prodottoDi(r), quantita: numeroScritto(quantitaDi(r)), unita: unitaDi(r),
          ...(agganci.get(id(r)) ? { order_item_id: agganci.get(id(r))!.id } : {}),
        })),
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (numero) => {
      if (numero === righe.length) toast.success(t("Scaricato dal magazzino sulla commessa"));
      else toast.warning(t("Alcune righe non sono state scaricate. Verifica i movimenti prima di riprovare."));
      void qc.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[0] === "string" && /magazzino|warehouse|material|margin/i.test(queryKey[0]) });
      onChiudi(true);
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Scarico non riuscito")),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !conferma.isPending) onChiudi(false); }}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-2xl flex-col gap-3 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Scarica dal magazzino")}</DialogTitle>
          <DialogDescription>{t("Il costo è quello del magazzino e va sulla commessa. Se il rapportino viene annullato, la merce rientra.")}</DialogDescription>
        </DialogHeader>
        {isError && <Button variant="outline" onClick={() => void refetch()}>{t("Magazzino non disponibile. Riprova")}</Button>}
        <ul className="space-y-3">
          {righe.map((r) => (
            <li key={id(r)} className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <p className="text-[13px] font-medium sm:col-span-2">{r.nome} <span className="font-normal text-muted-foreground">· {r.quantita?.toLocaleString(intlCampo()) ?? "—"} {r.unita ?? ""}</span></p>
              <ScegliInElenco valore={prodottoDi(r)} opzioni={opzioni} etichetta={t("Cerca il prodotto per {nome}", { nome: r.nome })} onScegli={(v) => {
                setProdotti((p) => ({ ...p, [id(r)]: v || " " }));
                // Un altro prodotto può contarsi in un'altra unità: la quantità scritta per quello di prima non vale più.
                setScritte(({ [id(r)]: _via, ...altre }) => altre);
              }} />
              <span className="flex items-center gap-1.5">
                <Input className="h-9" inputMode="decimal" aria-label={t("Quantità di {nome}", { nome: r.nome })} value={quantitaDi(r)} onChange={(e) => setScritte((p) => ({ ...p, [id(r)]: e.target.value }))} />
                <span className="w-12 shrink-0 truncate text-xs text-muted-foreground">{perId.has(prodottoDi(r)) ? unitaDi(r) : ""}</span>
              </span>
              {erroreRiga(r) && <p role="status" className="text-xs text-orange-800 dark:text-orange-300 sm:col-span-2">{erroreRiga(r)}</p>}
              {agganci.get(id(r)) && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  {t("Va sulla riga del contratto «{riga}».", { riga: agganci.get(id(r))!.name ?? agganci.get(id(r))!.description ?? "" })}
                </p>
              )}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={conferma.isPending} onClick={() => onChiudi(false)}>{t("Annulla")}</Button>
          <Button disabled={!pronto || conferma.isPending} onClick={() => conferma.mutate()}>{t("Scarica")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
