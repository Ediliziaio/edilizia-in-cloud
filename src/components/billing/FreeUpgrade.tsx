import { Link } from "react-router-dom";
import { upgradeMessages } from "../../../shared/freemium";

export function FreeUpgrade(
  { feature }: { feature: keyof typeof upgradeMessages },
) {
  return (
    <section className="rounded-xl border bg-card p-5 space-y-3">
      <h3 className="font-semibold">
        {feature === "bank_psd2"
          ? "Sincronizzazione bancaria"
          : "Collegamento al Sistema di Interscambio"}
      </h3>
      <p className="text-sm text-muted-foreground">
        {upgradeMessages[feature]}
      </p>
      <Link
        className="inline-block text-sm text-primary underline"
        to={import.meta.env.VITE_FREE_SANDBOX === "true"
          ? "/azienda/upgrade"
          : "/azienda/impostazioni/abbonamento"}
      >
        Confronta i piani
      </Link>
    </section>
  );
}
