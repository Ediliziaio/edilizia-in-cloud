import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useRef, useState } from "react";
/**
 * Pagina «Crea Ticket» — raggiunta dai link profondi (?order=, ?tipo=,
 * ?customer_id=, ?impiantoId=). Il modulo è lo stesso del popup «Nuovo Ticket»
 * (NuovoTicketForm), così le due strade sono identiche e complete.
 */
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeft, Wrench, Headset } from "lucide-react";
import { NuovoTicketForm } from "@/components/tickets/NuovoTicketForm";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function CreateCompanyTicket() {
  const t = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [searchParams] = useSearchParams();

  const rawTipo = searchParams.get("tipo") ?? "supporto";
  const tipo = ["intervento", "emergenza", "supporto"].includes(rawTipo) ? rawTipo : "supporto";
  const isIntervento = tipo === "intervento" || tipo === "emergenza";

  const initial = {
    customerId: searchParams.get("customer_id") ?? undefined,
    orderId: searchParams.get("order") ?? undefined,
    tipo,
    impiantoId: searchParams.get("impiantoId") ?? undefined,
  };

  const torna = () => {
    if (pendingRef.current) return;
    navigate(isIntervento ? "/azienda/assistenza?tipo=intervento" : "/azienda/assistenza");
  };

  return (
    <div className="space-y-6 max-md:space-y-3 max-w-2xl">
      {telefono ? (
        <TestataScheda titolo={isIntervento ? t("Crea Intervento") : t("Crea Ticket")} indietro={{ etichetta: isIntervento ? t("Torna agli interventi") : t("Torna all’assistenza"), disabled: pending, onClick: torna }} />
      ) : (
      <div className="flex items-center gap-4">
        <Button aria-label={isIntervento ? t("Torna agli interventi") : t("Torna all’assistenza")} variant="ghost" size="icon" disabled={pending} className="hidden md:inline-flex" onClick={torna}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex items-center gap-2">
          {isIntervento ? <Wrench className="h-5 w-5 text-orange-500" /> : <Headset className="h-5 w-5 text-primary" />}
          <div>
            <h1 className="text-xl font-bold">{isIntervento ? t("Crea Intervento") : t("Crea Ticket")}</h1>
            <p className="text-sm text-muted-foreground">{isIntervento ? t("Pianifica un intervento tecnico") : t("Apri un ticket per conto di un cliente")}</p>
          </div>
        </div>
      </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {isIntervento ? <Wrench className="h-4 w-4 text-orange-500" /> : <Headset className="h-4 w-4 text-primary" />}
            {isIntervento ? t("Nuovo Intervento") : t("Nuovo Ticket")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <NuovoTicketForm initial={initial} variant="page" onPendingChange={(value) => {
            pendingRef.current = value;
            setPending(value);
          }} />
        </CardContent>
      </Card>
    </div>
  );
}
