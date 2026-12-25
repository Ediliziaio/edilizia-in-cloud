/**
 * DisponibilitaOperatore — l'interruttore "passatemi pure le chiamate".
 *
 * L'assistente vocale trasferisce solo a chi è dichiarato libero adesso. Se
 * non c'è nessuno non promette il passaggio: propone un appuntamento e lascia
 * la scheda all'ufficio. Quindi questo interruttore decide, molto
 * concretamente, se un cliente caldo parla con una persona o riattacca.
 */
import { numeroInterno } from "@/lib/centralinoInterni";
import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Headphones, Circle } from "lucide-react";
import { toast } from "sonner";
import { useOperatorePresenza } from "@/hooks/useOperatorePresenza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DisponibilitaOperatore() {
  const t = useT();
  const { disponibile, telefono, occupatoFinoA, caricamento, salvataggio, impostaDisponibilita, colleghi, me, errore, inAttesa, errorePersonale, ricaricaPresenza, aggiorna } =
    useOperatorePresenza();
  // `null` = l'utente non ha ancora toccato il campo, quindi si mostra il
  // numero salvato. Derivare invece di sincronizzare con un effetto: il
  // compiler React vieta setState nel corpo di un useEffect.
  const [bozzaNumero, setBozzaNumero] = useState<string | null>(null);
  const numero = bozzaNumero ?? telefono ?? "";
  const toccato = bozzaNumero !== null;

  // Tick al minuto: "in chiamata" scade da solo invece di restare acceso fino
  // al prossimo refetch (e Date.now() esce dal render, che il compiler vieta).
  const [adesso, setAdesso] = useState(() => new Date().getTime());
  useEffect(() => {
    const id = setInterval(() => setAdesso(new Date().getTime()), 30_000);
    return () => clearInterval(id);
  }, []);

  const numeroValido = !!numeroInterno(numero);
  const occupato = me?.occupato ?? (!!occupatoFinoA && new Date(occupatoFinoA).getTime() > adesso);

  // Il doppio tocco arriva prima che il pulsante si spenga.
  const inviando = useRef(false);
  const cambia = async (acceso: boolean, salvaNumero = false) => {
    if (inviando.current) return;
    if (acceso && !numeroValido) {
      toast.error(t("Serve il tuo numero in formato internazionale, per esempio +39 340 1234567."));
      return;
    }
    const conNumero = acceso || salvaNumero;
    inviando.current = true;
    try {
      await impostaDisponibilita(acceso, conNumero ? numeroInterno(numero) : undefined);
      // Spegnendo, un numero scritto e non ancora salvato resta nel campo.
      if (conNumero) setBozzaNumero(null);
      toast.success(salvaNumero ? "Numero salvato." : acceso ? "Ora sei disponibile: l'assistente può passarti le chiamate." : t("Non ricevi più chiamate passate dall'assistente."));
    } catch {
      // Il testo del server può essere tecnico o in inglese: non si mostra.
      toast.error(t("Non sono riuscito a salvare la disponibilità."), { description: "Controlla la connessione e riprova. Se succede ancora, esci e accedi di nuovo." });
    } finally {
      inviando.current = false;
    }
  };

  if(errorePersonale)return <Card className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><p role="alert">Non riesco a leggere la tua disponibilità.</p><Button size="sm" variant="outline" onClick={()=>ricaricaPresenza()}>{t("Riprova")}</Button></Card>;
  const liberi = colleghi.filter((c) => c.libero);

  return (
    // Telefono: interruttore, numero e chi risponde; senza le spiegazioni.
    <Card>
      <CardHeader className="pb-2 max-md:p-3 max-md:pb-1">
        <CardTitle className="flex items-center gap-2 text-base max-md:text-sm">
          <Headphones className="h-4 w-4 max-md:hidden" /> {t("Chiamate dall'assistente")}
        </CardTitle>
        <p className="text-xs text-muted-foreground max-md:hidden">
          {t("Quando sei disponibile, l'assistente vocale ti passa i clienti che ha già qualificato. La scheda con quello che hanno detto compare qui mentre il telefono squilla.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-4 max-md:space-y-3 max-md:p-3 max-md:pt-0">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium max-md:text-[13px]">
              {caricamento ? t("Caricamento…") : disponibile ? (me && !me.libero && !occupato ? me.stato : occupato ? t("Disponibile — chiamata in corso") : t("Disponibile")) : t("Non disponibile")}
            </p>
            <p className="text-xs text-muted-foreground max-md:hidden">
              {caricamento ? "" : disponibile
                ? t("Resta acceso finché tieni aperta l'app.")
                : t("Acceso, ricevi le chiamate passate dall'assistente.")}
            </p>
          </div>
          <Switch
            checked={disponibile}
            disabled={salvataggio || caricamento}
            onCheckedChange={cambia}
            aria-label={t("Disponibile a ricevere chiamate")}
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium" htmlFor="numero-operatore-presenza">
            {t("Il tuo numero")}
          </label>
          <div className="flex gap-2">
            <Input
              id="numero-operatore-presenza"
              value={numero}
              onChange={(e) => setBozzaNumero(e.target.value)}
              placeholder="+39 340 1234567"
              inputMode="tel"
              className="max-w-xs max-md:max-w-none"
            />
            {toccato && (
              <Button size="sm" variant="outline" disabled={!numeroValido || salvataggio} onClick={() => cambia(disponibile,true)}>
                {t("Salva")}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground max-md:hidden">{t("È il telefono su cui squilla davvero. In formato internazionale.")}</p>
        </div>

        <div className="border-t pt-3">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground max-md:text-[11px] max-md:normal-case max-md:tracking-normal">
            {t("Chi può rispondere adesso")}
          </p>
          {errore?<p role="alert" className="text-sm">Non riesco a leggere chi è disponibile. <button type="button" className="underline" onClick={()=>aggiorna()}>{t("Riprova")}</button></p>:inAttesa?<p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>:colleghi.length === 0 ? (
            <p className="text-sm text-muted-foreground max-md:text-[13px]">
              {t("Nessuno è disponibile.")}
              <span className="max-md:hidden">
                {" "}{t("L'assistente non promette il passaggio: propone un appuntamento e lascia la scheda all'ufficio.")}
              </span>
            </p>
          ) : (
            <ul className="space-y-1">
              {colleghi.map((c) => (
                <li key={c.user_id} className="flex items-center gap-2 text-sm">
                  <Circle
                    className={`h-2 w-2 shrink-0 ${
                      c.libero ? "fill-emerald-500 text-emerald-500" : c.occupato ? "fill-orange-500 text-orange-500" : "fill-muted-foreground text-muted-foreground"
                    }`}
                  />
                  <span className="min-w-0 truncate">{c.nome}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {c.duplicato ? c.stato : c.libero ? t("libero") : c.occupato ? t("in chiamata") : !c.vivo ? t("app chiusa") : t("senza numero")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {colleghi.length > 0 && liberi.length === 0 && (
            <p className="mt-2 text-xs text-orange-700 dark:text-orange-500">
              {t("Nessuno è raggiungibile in questo momento, anche se qualcuno risulta disponibile.")}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
