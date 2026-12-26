import { emailDaMostrare, nomeCliente } from "@/lib/orders/nuovaCommessaProposte";
import { Link } from "react-router-dom";
import { User, Mail, Phone, MapPin, HardHat, ExternalLink } from "lucide-react";
import { AzioneRiga, RigaScheda } from "@/components/orders/RigaScheda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type {ReactNode} from 'react';

interface Cliente {
  id: string;
  business_name?: string | null;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  address: string | null;
}

interface OrdineClienteProps {
  customer: Cliente | null;
  clienteCollegato?: boolean;
  modificaClienteUrl?: string;
  ruolo?: "cliente" | "committente";
  snapshot?: { name?: string | null; email?: string | null; phone?: string | null };
  /** Indirizzo del CANTIERE (orders.indirizzo_lavori): non è quello del
   *  cliente — prima viveva solo dentro il titolo libero della commessa. */
  indirizzoLavori?: string | null;
  action?:ReactNode;
  puoAprireAnagrafica?:boolean;
}

/** Indirizzo dei lavori + navigazione. Chi parte col furgone cerca questo, non la residenza del cliente. */
function RigaCantiere({ indirizzo }: { indirizzo?: string | null }) {
  const t = useT();
  const pulito = indirizzo?.trim();
  if (!pulito) return null;
  return (
    <RigaScheda icona={<HardHat />} nome={t("Cantiere")} azione={
      <AzioneRiga asChild>
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pulito)}`} target="_blank" rel="noopener noreferrer">
          {t("Naviga")}<ExternalLink aria-hidden="true" />
        </a>
      </AzioneRiga>
    }>
      <span dir="auto" className="block break-words text-slate-900">{pulito}</span>
    </RigaScheda>
  );
}

const normalizzaIndirizzo = (v?: string | null) => (v ?? "").toLocaleLowerCase("it-IT").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const stessoIndirizzo = (a?: string | null, b?: string | null) => !!normalizzaIndirizzo(a) && normalizzaIndirizzo(a) === normalizzaIndirizzo(b);

export function OrdineCliente({ customer, clienteCollegato, modificaClienteUrl, snapshot, indirizzoLavori, ruolo = "cliente", action, puoAprireAnagrafica=true }: OrdineClienteProps) {
  const t = useT();
  const nomeRuolo = ruolo === "committente" ? t("Committente") : t("Cliente");
  if (!customer) {
    const daCollegare = clienteCollegato === false && ruolo === "cliente";
    return (
      <>
        <RigaScheda icona={<User />} nome={nomeRuolo} azione={action ?? (daCollegare && modificaClienteUrl
          ? <AzioneRiga asChild><Link to={modificaClienteUrl}>{t("Collega cliente")}</Link></AzioneRiga> : undefined)}>
          <p className="break-words font-semibold text-slate-900">{snapshot?.name?.trim() || (daCollegare ? t("Cliente da collegare") : t("Cliente non disponibile"))}</p>
          {daCollegare && <p className="text-xs text-slate-500">{t("Questa commessa non è collegata a un cliente in anagrafica.")}</p>}
          {emailDaMostrare(snapshot?.email) && <p className="break-all text-slate-500">{emailDaMostrare(snapshot?.email)}</p>}
          {snapshot?.phone && <p className="text-slate-500">{snapshot.phone}</p>}
        </RigaScheda>
        <RigaCantiere indirizzo={indirizzoLavori} />
      </>
    );
  }

  const fullName = nomeCliente(customer);
  const referente = [customer.first_name, customer.last_name].filter(Boolean).join(" ");

  return (
    <>
      <RigaScheda icona={<User />} nome={nomeRuolo} azione={action}>
        {puoAprireAnagrafica ? <Link to={`/azienda/clienti/${customer.id}`} className="tap-compact block break-words font-semibold text-slate-900 hover:underline">{fullName}</Link> : <span className="font-semibold">{fullName}</span>}
        {customer.business_name?.trim() && referente && referente !== fullName && <p className="text-slate-500">{t("Referente: {nome}", { nome: referente })}</p>}
        <div className="flex flex-wrap items-center gap-x-4 text-slate-500">
          {customer.phone && (
            <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`} className="tap-compact inline-flex items-center gap-1.5 hover:underline">
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{customer.phone}
            </a>
          )}
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{emailDaMostrare(customer.email) || t("Email non indicata")}</span>
          </span>
        </div>
        {/* Uguale al cantiere: lo dice già la riga sotto, con «Naviga». */}
        {customer.address && !stessoIndirizzo(customer.address, indirizzoLavori) && (
          <p className="flex items-start gap-1.5 text-slate-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span dir="auto" className="min-w-0">{customer.address}</span>
          </p>
        )}
      </RigaScheda>
      <RigaCantiere indirizzo={indirizzoLavori} />
    </>
  );
}
