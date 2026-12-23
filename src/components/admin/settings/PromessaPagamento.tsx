/** «Paga il 10 gennaio»: la data che il cliente ha promesso, con una nota. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { EventoCliente, IncassoRegistro, Promessa } from "./contiServizi";
import { giornoMese, oggiLocale } from "./formatoServizi";
import { salvaEvento } from "./seguitoCliente";

interface Props { contactId: string; eventi: EventoCliente[]; promessa: Promessa | null; /** gli incassi non saldati oggi, dal più vecchio */ scoperti: IncassoRegistro[]; onFatto: () => void }

export function PromessaPagamento({ contactId, eventi, promessa, scoperti, onFatto }: Props) {
  const [aperto, setAperto] = useState(false);
  const [data, setData] = useState("");
  const [nota, setNota] = useState("");
  const salva = useMutation({
    mutationFn: (togli: boolean) => salvaEvento(
      { contact_id: contactId, tipo: "promessa", giorno: oggiLocale(), incassi: scoperti.map((b) => b.id), da: scoperti[0].periodo, fino: scoperti.at(-1)!.periodo, importo: null, canale: null, promessa_data: togli ? null : data, nota: togli ? null : nota.trim() || null },
      // Cambiata nello stesso giorno è una correzione, non un'altra promessa.
      eventi.find((e) => e.id === promessa?.id && e.giorno === oggiLocale())?.id,
    ),
    onSuccess: (_, togli) => { setAperto(false); onFatto(); toast.success(togli ? "Data promessa tolta" : `Segnato: paga il ${giornoMese(data)}`); },
    onError: (e: unknown) => toast.error("Data promessa non salvata", { description: messaggioErrore(e) }),
  });
  return (
    <Popover open={aperto} onOpenChange={(v) => { if (v) { setData(promessa?.data ?? ""); setNota(promessa?.nota ?? ""); } setAperto(v); }}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="flex-1 gap-1.5"><CalendarClock className="h-4 w-4" /> {promessa ? "Cambia data" : "Data promessa"}</Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] p-3.5" collisionPadding={12}>
        <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); salva.mutate(false); }}>
          <div className="grid gap-1.5"><Label htmlFor="promessa-data">Quando ha detto che paga</Label><Input id="promessa-data" type="date" min={oggiLocale()} value={data} onChange={(e) => setData(e.target.value)} className="h-9" /></div>
          <div className="grid gap-1.5"><Label htmlFor="promessa-nota">Nota</Label><Input id="promessa-nota" value={nota} maxLength={200} onChange={(e) => setNota(e.target.value)} placeholder="es. bonifico dopo le feste" className="h-9" /></div>
          <div className="flex gap-2">
            {promessa && <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={salva.isPending} onClick={() => salva.mutate(true)}>Togli</Button>}
            <Button type="submit" size="sm" className="flex-1 gap-1.5" disabled={!data || salva.isPending}>{salva.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Salva</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
