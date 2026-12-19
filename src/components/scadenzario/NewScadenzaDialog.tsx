import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronsUpDown, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (params: {
    tipo: string;
    description: string;
    amount: number;
    due_date: string;
    notes?: string;
    payment_method?: string;
    alert_days_before?: number;
    supplier_id?: string | null;
    order_id?: string | null;
  }) => void;
  isPending: boolean;
}

interface SupplierOption { id: string; name: string }
// orders.customer_id → profiles (FK orders_customer_id_fkey): profiles non ha
// `company_name`, il nome cliente si compone da first_name + last_name.
interface OrderOption { id: string; order_code: string | null; customer?: { first_name: string | null; last_name: string | null } | null }
function orderCustName(o: OrderOption | null | undefined): string {
  const c = o?.customer;
  if (!c) return "";
  return `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();
}

export default function NewScadenzaDialog(props: Props) {
  const { effectiveCompany } = useAuth();
  return <ModuloScadenza key={`${effectiveCompany?.id ?? ""}:${props.open}`} {...props} />;
}

function ModuloScadenza({ open, onOpenChange, onConfirm, isPending }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  const [tipo, setTipo] = useState("incasso_cliente");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [method, setMethod] = useState("bonifico");
  const [notes, setNotes] = useState("");
  const [alertDays, setAlertDays] = useState("7");
  const [supplierId, setSupplierId] = useState("");
  const [orderId, setOrderId] = useState("");

  // Combobox state UI only — i dati sono fetched via React Query (no piu'
  // setState-on-unmount race + auto cleanup quando dialog si chiude).
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);

  // Suppliers: lookup table semi-statica → cache 10min, fetch solo a dialog
  // aperto. Prima un'effect mutavo setState anche dopo unmount (no cleanup)
  // e potevo overflow di righe (no .limit()).
  const { data: suppliers = [], isError: erroreFornitori } = useQuery<SupplierOption[]>({
    queryKey: ["scadenza-suppliers", companyId],
    enabled: open && !!companyId,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("name")
        .limit(500);
      if (error) throw error;
      return (data ?? []) as SupplierOption[];
    },
  });

  // Orders: gli ultimi 50 sono già un buon default per combobox; user può
  // sempre cercare via search input del Command. Cache 2min (dati piu' volatili).
  const { data: orders = [], isError: erroreOrdini } = useQuery<OrderOption[]>({
    queryKey: ["scadenza-orders", companyId],
    enabled: open && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_code, customer:profiles!orders_customer_id_fkey(first_name, last_name)")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data as unknown as OrderOption[]) ?? [];
    },
  });

  const importoValido = /^(?:\d+|\d*\.\d{1,2})$/.test(amount)
    && Number(amount) > 0 && Number.isSafeInteger(Math.round(Number(amount) * 100));
  const preavviso = alertDays === "" ? 7 : Number(alertDays);
  const preavvisoValido = Number.isInteger(preavviso) && preavviso >= 0 && preavviso <= 90;
  const isValid = companyId && description.trim() && importoValido && dueDate && preavvisoValido;
  const showSupplier = tipo === "pagamento_fornitore";
  const showOrder = tipo === "incasso_cliente";

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const selectedOrder = orders.find((o) => o.id === orderId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Nuova Scadenza")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 max-sm:space-y-3">
          <div className="space-y-2">
            <Label htmlFor="nuova-scadenza-tipo">{t("Tipo")}</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger id="nuova-scadenza-tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="incasso_cliente">{t("Incasso cliente")}</SelectItem>
                <SelectItem value="pagamento_fornitore">{t("Pagamento fornitore")}</SelectItem>
                <SelectItem value="costo_aziendale">{t("Costo aziendale")}</SelectItem>
                <SelectItem value="scadenza_fiscale">{t("Scadenza fiscale")}</SelectItem>
                <SelectItem value="altro">{t("Altro")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Supplier combobox */}
          {showSupplier && (
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-fornitore">{t("Fornitore")}</Label>
              <Popover open={supplierOpen} onOpenChange={setSupplierOpen}>
                <PopoverTrigger asChild>
                  <Button id="nuova-scadenza-fornitore" variant="outline" role="combobox" className="w-full justify-between font-normal">
                    {selectedSupplier?.name || t("Seleziona fornitore...")}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-full p-0" align="start">
                  <Command>
                    <CommandInput placeholder={t("Cerca fornitore...")} />
                    <CommandList>
                      <CommandEmpty>{t("Nessun fornitore trovato.")}</CommandEmpty>
                      <CommandGroup>
                        {suppliers.map((s) => (
                          <CommandItem key={s.id} value={s.name} onSelect={() => { setSupplierId(s.id); setSupplierOpen(false); }}>
                            <Check className={cn("mr-2 h-4 w-4", supplierId === s.id ? "opacity-100" : "opacity-0")} />
                            {s.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          )}

          {((showSupplier && erroreFornitori) || (showOrder && erroreOrdini)) && (
            <p role="alert">{t("Elenco non disponibile. Riprova prima di collegare la scadenza.")}</p>
          )}

          {/* Order combobox */}
          {showOrder && (
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-ordine">{t("Collega a ordine")}<span className="max-sm:hidden"> {t("(opzionale)")}</span></Label>
              <Popover open={orderOpen} onOpenChange={setOrderOpen}>
                <PopoverTrigger asChild>
                  <Button id="nuova-scadenza-ordine" variant="outline" role="combobox" className="w-full justify-between font-normal">
                    {selectedOrder ? `${selectedOrder.order_code || "—"}${orderCustName(selectedOrder) ? " - " + orderCustName(selectedOrder) : ""}` : t("Seleziona ordine...")}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-full p-0" align="start">
                  <Command>
                    <CommandInput placeholder={t("Cerca ordine...")} />
                    <CommandList>
                      <CommandEmpty>{t("Nessun ordine trovato.")}</CommandEmpty>
                      <CommandGroup>
                        {orders.map((o) => (
                          <CommandItem key={o.id} value={`${o.order_code || ""} ${orderCustName(o)}`} onSelect={() => { setOrderId(o.id); setOrderOpen(false); }}>
                            <Check className={cn("mr-2 h-4 w-4", orderId === o.id ? "opacity-100" : "opacity-0")} />
                            <span className="font-mono text-xs mr-2">{o.order_code}</span>
                            {orderCustName(o)}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="nuova-scadenza-descrizione">{t("Descrizione")}</Label>
            <Input id="nuova-scadenza-descrizione" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("es. Fattura n. 123 - Cliente XYZ")} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-importo">{t("Importo (€)")}</Label>
              <Input id="nuova-scadenza-importo" aria-invalid={amount !== "" && !importoValido} aria-describedby={amount !== "" && !importoValido ? "errore-importo" : undefined} type="number" inputMode="decimal" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              {amount !== "" && !importoValido && <p id="errore-importo" role="alert">{t("Inserisci un importo positivo con al massimo due decimali.")}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-data">{t("Scadenza")}</Label>
              <Input id="nuova-scadenza-data" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-metodo">{t("Metodo pagamento")}</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger id="nuova-scadenza-metodo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="bonifico">{t("Bonifico")}</SelectItem>
                  <SelectItem value="contanti">{t("Contanti")}</SelectItem>
                  <SelectItem value="carta">{t("Carta")}</SelectItem>
                  <SelectItem value="assegno">{t("Assegno")}</SelectItem>
                  <SelectItem value="ri.ba">Ri.Ba.</SelectItem>
                  <SelectItem value="altro">{t("Altro")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nuova-scadenza-preavviso">{t("Alert (giorni prima)")}</Label>
              <Input id="nuova-scadenza-preavviso" aria-invalid={!preavvisoValido} aria-describedby={!preavvisoValido ? "errore-preavviso" : undefined} type="number" min="0" max="90" value={alertDays} onChange={(e) => setAlertDays(e.target.value)} />
              {!preavvisoValido && <p id="errore-preavviso" role="alert">{t("Inserisci un numero intero da 0 a 90.")}</p>}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="nuova-scadenza-note">{t("Note (opzionale)")}</Label>
            <Textarea id="nuova-scadenza-note" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="max-sm:hidden">{t("Annulla")}</Button>
          <Button
            disabled={isPending || !isValid}
            onClick={() => onConfirm({
              tipo,
              description: description.trim(),
              amount: Number(amount),
              due_date: dueDate,
              notes: notes || undefined,
              payment_method: method,
              alert_days_before: preavviso,
              supplier_id: showSupplier && supplierId || null,
              order_id: showOrder && orderId || null,
            })}
          >
            {isPending ? t("Salvataggio...") : t("Crea Scadenza")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
