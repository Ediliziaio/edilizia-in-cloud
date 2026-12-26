import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { toast } from "sonner";
import { Plus, Copy, Loader2, Ticket } from "lucide-react";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { AccessDenied } from "@/components/admin/AccessDenied";

interface PromoCode {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  max_uses: number | null;
  uses_count: number;
  valid_from: string;
  valid_until: string | null;
  is_active: boolean;
  /** Il coupon su Stripe: senza, il codice non sconta niente. */
  stripe_coupon_id: string | null;
  created_at: string;
}

interface PromoCodeForm {
  code: string;
  description: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  max_uses: string;
  valid_until: string;
}

const emptyForm: PromoCodeForm = {
  code: '',
  description: '',
  discount_type: 'percentage',
  discount_value: 10,
  max_uses: '',
  valid_until: '',
};

/** Ogni modifica passa dal server, che la fa anche su Stripe: è Stripe a togliere lo sconto. */
async function codiciPromo(corpo: Record<string, unknown>) {
  const { error } = await supabase.functions.invoke('admin-codici-promo', { body: corpo });
  if (error) throw new Error(await edgeErrorMessage(error, 'Operazione non riuscita. Riprova.'));
}

export default function PromoCodes() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PromoCodeForm>(emptyForm);

  const { data: codes = [], isLoading, isError, refetch } = useQuery<PromoCode[]>({
    queryKey: ['promo-codes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('promo_codes' as never)
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PromoCode[];
    },
    enabled: permissions.billing_write,
  });

  const [daCambiare, setDaCambiare] = useState<PromoCode | null>(null);
  const valoreValido = form.discount_value > 0 && (form.discount_type === 'fixed' || form.discount_value <= 100);

  const createMutation = useMutation({
    mutationFn: async () => {
      await codiciPromo({
        azione: 'crea',
        code: form.code,
        description: form.description,
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value),
        max_uses: form.max_uses ? Number(form.max_uses) : null,
        // «Fino al» comprende tutto quel giorno.
        valid_until: form.valid_until ? new Date(`${form.valid_until}T23:59:59`).toISOString() : null,
      });
    },
    onSuccess: () => {
      toast.success('Codice promo creato');
      setOpen(false);
      setForm(emptyForm);
    },
    onError: (e: Error) => toast.error(e.message),
    // Anche dopo un errore: se Stripe ha rifiutato, il codice è in elenco, spento.
    onSettled: () => void qc.invalidateQueries({ queryKey: ['promo-codes'] }),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, accendi }: { id: string; accendi: boolean }) => codiciPromo({ azione: accendi ? 'accendi' : 'spegni', id }),
    onSuccess: (_, { accendi }) => { toast.success(accendi ? 'Codice acceso' : 'Codice spento'); },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['promo-codes'] }),
  });

  // Quante volte sono stati usati lo sa Stripe: si rilegge all'apertura della pagina.
  const conteggio = useQuery({
    queryKey: ['promo-codes-utilizzi'],
    queryFn: async () => {
      await codiciPromo({ azione: 'conta' });
      void qc.invalidateQueries({ queryKey: ['promo-codes'] });
      return true;
    },
    enabled: permissions.billing_write && codes.some((c) => c.stripe_coupon_id),
    staleTime: 5 * 60_000,
    retry: false,
  });

  // Utilizzabili = accesi (anche su Stripe), non scaduti, non esauriti. Il resto sta sotto.
  const acceso = (c: PromoCode) => c.is_active && !!c.stripe_coupon_id;
  const maiSuStripe = codes.filter((c) => c.is_active && !c.stripe_coupon_id).length;
  const [adesso] = useState(() => Date.now());
  const usabile = (c: PromoCode) =>
    acceso(c) &&
    (!c.valid_until || new Date(c.valid_until).getTime() >= adesso) &&
    (!c.max_uses || c.uses_count < c.max_uses);
  const gruppi = { usabili: codes.filter(usabile), chiusi: codes.filter((c) => !usabile(c)) };
  const inScadenza = gruppi.usabili.filter((c) => c.valid_until && new Date(c.valid_until).getTime() - adesso < 14 * 86_400_000).length;

  const daSpegnere = !!daCambiare && acceso(daCambiare);

  if (!permissions.billing_write) return <AccessDenied />;

  const sconto = (c: PromoCode) => (c.discount_type === 'percentage' ? `${c.discount_value.toLocaleString('it-IT')}%` : c.discount_value.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }));
  const inizio = (c: PromoCode) => (c.valid_from ? format(new Date(c.valid_from), 'dd/MM/yyyy', { locale: it }) : '—');
  const scadenza = (c: PromoCode) => (c.valid_until ? format(new Date(c.valid_until), 'dd/MM/yyyy', { locale: it }) : null);
  const copia = (c: PromoCode) => (
    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Copia codice ${c.code}`}
      onClick={() => { void navigator.clipboard.writeText(c.code); toast.success('Copiato'); }}>
      <Copy className="h-3.5 w-3.5" />
    </Button>
  );
  const interruttore = (c: PromoCode) => (
    <Switch aria-label={`${acceso(c) ? 'Spegni' : 'Accendi'} ${c.code}`} checked={acceso(c)} disabled={toggleMutation.isPending} onCheckedChange={() => setDaCambiare(c)} />
  );
  const sezioni = ([['Utilizzabili', gruppi.usabili], ['Spenti, scaduti o esauriti', gruppi.chiusi]] as const).filter(([, lista]) => lista.length > 0);

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: 'Nuovo codice', breve: 'Codice', onClick: () => setOpen(true) }} />
      <NumeriPagina titolo="Codici promo" icona={Ticket} inAttesa={isLoading} errore={isError} numeri={[
        { nome: 'Utilizzabili', valore: gruppi.usabili.length },
        { nome: 'Spenti o scaduti', valore: gruppi.chiusi.length },
        { nome: 'Utilizzi totali', valore: codes.reduce((t, c) => t + (c.uses_count ?? 0), 0) },
        { nome: 'In scadenza', valore: inScadenza, dettaglio: 'entro 14 giorni', tono: inScadenza ? 'attenzione' : undefined },
      ]} />

      {maiSuStripe > 0 && (
        <Avviso>{maiSuStripe === 1 ? 'Un codice non è mai arrivato su Stripe e non sconta: accendilo' : `${maiSuStripe} codici non sono mai arrivati su Stripe e non scontano: accendili`} dall'elenco per farlo valere.</Avviso>
      )}
      {conteggio.isError && (
        <Avviso azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void conteggio.refetch()}>Riprova</Button>}>Gli utilizzi non sono aggiornati: Stripe non ha risposto.</Avviso>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        {isLoading ? (
          <div className="py-8"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
        ) : isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-destructive">I codici non sono stati letti.<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button></div>
        ) : codes.length === 0 ? (
          <StatoVuoto icona={Ticket} titolo="Nessun codice promo" testo="Un codice dà uno sconto in percentuale o in euro sul primo pagamento dell'abbonamento. Puoi limitarne gli utilizzi e la scadenza."
            azione={<Button variant="outline" size="sm" onClick={() => setOpen(true)}><Plus className="mr-1 h-4 w-4" /> Crea il primo codice</Button>} />
        ) : (
          <>
            <div className="md:hidden">
              {sezioni.map(([titolo, lista]) => (
                <section key={titolo}>
                  <h2 className="bg-muted/50 px-3 py-1.5 text-xs font-semibold">{titolo} · {lista.length}</h2>
                  <ul className="divide-y">
                    {lista.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{c.code}</p>
                          {c.description && <p className="truncate text-xs text-muted-foreground">{c.description}</p>}
                          <p className="text-xs text-muted-foreground">
                            {sconto(c)} · {c.uses_count}{c.max_uses ? `/${c.max_uses}` : ''} usi{c.valid_until ? ` · dal ${inizio(c)} al ${scadenza(c)}` : ` · dal ${inizio(c)}`}
                          </p>
                        </div>
                        {copia(c)}{interruttore(c)}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <Table wrapperClassName="hidden md:block">
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Codice</TableHead>
                  <TableHead>Descrizione</TableHead>
                  <TableHead className="text-right" title="Sul primo pagamento">Sconto</TableHead>
                  <TableHead className="text-right">Utilizzi</TableHead>
                  <TableHead className="text-right">Massimo</TableHead>
                  <TableHead>Per chi</TableHead>
                  <TableHead>Dal</TableHead>
                  <TableHead>Fino al</TableHead>
                  <TableHead>Attivo</TableHead>
                </TableRow>
              </TableHeader>
              {sezioni.map(([titolo, lista]) => (
                <TableBody key={titolo}>
                  <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={9} className="py-1.5 text-xs font-semibold">{titolo} · {lista.length}</TableCell></TableRow>
                  {lista.map((c) => (
                    <TableRow key={c.id} className="whitespace-nowrap">
                      <TableCell className="py-1.5"><span className="flex items-center gap-1 font-semibold">{c.code}{copia(c)}</span></TableCell>
                      <TableCell className="max-w-80 truncate text-muted-foreground" title={c.description ?? undefined}>{c.description || '—'}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{sconto(c)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.uses_count}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.max_uses ?? 'illimitato'}</TableCell>
                      <TableCell>Chi si abbona</TableCell>
                      <TableCell>{inizio(c)}</TableCell>
                      <TableCell>{scadenza(c) ?? <span className="text-muted-foreground">senza scadenza</span>}</TableCell>
                      <TableCell>{interruttore(c)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              ))}
            </Table>
          </>
        )}
      </CardContent></Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nuovo codice promo</DialogTitle>
            <DialogDescription>Vale sul primo pagamento di chi si abbona: un mese, o tutto l'anno per chi paga all'anno. Il cliente lo scrive nella pagina di pagamento. Chi paga già non cambia.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="promo-codice" className="text-xs">Codice</Label>
              <Input id="promo-codice" className="h-9" value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))} placeholder="ESTATE" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="promo-descrizione" className="text-xs">A cosa serve</Label>
              <Input id="promo-descrizione" className="h-9" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} placeholder="Es. clienti della fiera" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="promo-tipo" className="text-xs">Sconto in</Label>
                <Select value={form.discount_type} onValueChange={(v) => setForm((p) => ({ ...p, discount_type: v as 'percentage' | 'fixed' }))}>
                  <SelectTrigger id="promo-tipo" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="percentage">Percentuale</SelectItem><SelectItem value="fixed">Euro</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="promo-valore" className="text-xs">Quanto, {form.discount_type === 'percentage' ? '%' : '€'}</Label>
                <Input id="promo-valore" className="h-9" type="number" min="0" max={form.discount_type === 'percentage' ? 100 : undefined} value={form.discount_value} onChange={(e) => setForm((p) => ({ ...p, discount_value: Number(e.target.value) }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="promo-massimo" className="text-xs">Quante volte al massimo</Label>
                <Input id="promo-massimo" className="h-9" type="number" min="1" value={form.max_uses} onChange={(e) => setForm((p) => ({ ...p, max_uses: e.target.value }))} placeholder="Senza limite" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="promo-scadenza" className="text-xs">Fino al</Label>
                <Input id="promo-scadenza" className="h-9" type="date" value={form.valid_until} onChange={(e) => setForm((p) => ({ ...p, valid_until: e.target.value }))} />
              </div>
            </div>
            {!valoreValido && <p role="alert" className="text-xs text-destructive">{form.discount_type === 'percentage' ? 'La percentuale va da 1 a 100.' : 'Scrivi un importo maggiore di zero.'}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
            <Button onClick={() => createMutation.mutate()} disabled={!form.code.trim() || !valoreValido || createMutation.isPending}>
              {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Crea codice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daCambiare} onOpenChange={(o) => { if (!o) setDaCambiare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{daSpegnere ? 'Spegnere' : 'Accendere'} {daCambiare?.code}?</AlertDialogTitle>
            <AlertDialogDescription>
              {daSpegnere ? 'Da adesso nessuno può più usarlo. Chi l\'ha già usato non perde lo sconto.' : 'Da adesso chi si abbona può scriverlo nella pagina di pagamento e ha lo sconto sul primo pagamento. Chi paga già non cambia.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daCambiare) toggleMutation.mutate({ id: daCambiare.id, accendi: !daSpegnere }); setDaCambiare(null); }}>{daSpegnere ? 'Spegni' : 'Accendi'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
