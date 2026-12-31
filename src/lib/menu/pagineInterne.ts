import {
  AlertTriangle, Archive, ArrowLeftRight, BookUser, Calculator, CreditCard, Euro,
  FileCheck, FileQuestion, Map, NotebookPen, PieChart, Receipt, ShoppingCart,
  TrendingUp, Wallet,
} from "lucide-react";
import type { Permissions } from "@/hooks/usePermissions";
import { azioneNegata, proiezioneStipendi } from "@/lib/authorization/consultazioniAccess";
import { canEnterWorkDiary } from "@/lib/authorization/workReportAccess";
import type { NavItem } from "@/lib/sidebarConfig";

export function accessoSchedeCommesse(p: Permissions, lettura: boolean, sopralluoghi: boolean, provvigioniSpente: boolean) {
  const commesse = p.canViewOrders && lettura;
  return {
    rapportini: commesse, sopralluoghi, offerte: commesse,
    acquisto: commesse || p.canManagePurchasing, ddt: commesse,
    anomalie: p.canViewCosts, marginalita: p.canViewCosts,
    provvigioni: p.canViewCosts && !provvigioniSpente && !azioneNegata(p, "trasversale.9.2", false),
  };
}

/** Solo destinazioni stabili. Filtri, record aperti e parametri di sessione non entrano nei preferiti. */
export function pagineInterne(
  ammesse: NavItem[], p: Permissions, commesse: ReturnType<typeof accessoSchedeCommesse>, contabilita: boolean, giornaleDisponibile: boolean,
): NavItem[] {
  const pagine: NavItem[] = [];
  for (const padre of ammesse) {
    const aggiungi = (id: string, title: string, icon = padre.icon) => {
      const parametro = padre.url === "/azienda/contabilita-generale" ? "vista" : "tab";
      pagine.push({ title, icon, url: padre.url + "?" + parametro + "=" + id });
    };
    switch (padre.url) {
      case "/azienda/ordini": {
        const scheda = (id: keyof typeof commesse, titolo: string, icona: NavItem["icon"]) => {
          if (commesse[id]) aggiungi(id, titolo, icona);
        };
        if (commesse.rapportini) {
          aggiungi("rapportini&rap_sezione=rapportini", "Rapportini", NotebookPen);
          if (p.canViewOrderAmounts) aggiungi("rapportini&rap_sezione=rendiconti", "Rendiconti", NotebookPen);
          if (giornaleDisponibile && canEnterWorkDiary(p)) aggiungi("rapportini&rap_sezione=giornale", "Giornale lavori", NotebookPen);
        }
        scheda("sopralluoghi", "Sopralluoghi", Map);
        scheda("offerte", "Richieste d'offerta", FileQuestion);
        scheda("acquisto", "Ordini e Acquisti", ShoppingCart);
        scheda("ddt", "Bolle / DDT", FileCheck);
        scheda("anomalie", "Anomalie", AlertTriangle);
        scheda("marginalita", "Marginalità", PieChart);
        scheda("provvigioni", "Provvigioni", Euro);
        break;
      }
      case "/azienda/contabilita-generale":
        if (!contabilita) break;
        aggiungi("situazione", "Situazione");
        aggiungi("scritture", "Scritture");
        aggiungi("giornale", "Libro giornale");
        aggiungi("riepilogo", "Costi e incassi");
        aggiungi("mastrini", "Mastrini e partitari");
        aggiungi("conti", "Piano dei conti");
        aggiungi("iva", "IVA");
        aggiungi("bilancio", "Bilancio");
        aggiungi("fine", "Chiusure");
        break;
      case "/azienda/documenti":
        aggiungi("rubrica", "Clienti fiscali", BookUser);
        aggiungi("incassi", "Registro incassi", Wallet);
        aggiungi("sdi", "Cassetto SDI", Archive);
        aggiungi("fiscalita", "Fiscalità", Calculator);
        break;
      case "/azienda/tesoreria":
        aggiungi("conti", "Conti e banche", CreditCard);
        aggiungi("transazioni", "Movimenti e riconciliazione", ArrowLeftRight);
        if (p.canViewForecast && p.canViewBankBalances) aggiungi("previsioni", "Previsioni", TrendingUp);
        aggiungi("note-spese", "Note Spese", Receipt);
        aggiungi("impostazioni", "Impostazioni tesoreria");
        break;
      case "/azienda/costi": {
        const personale = p.canViewEmployees && proiezioneStipendi(p);
        if (personale) aggiungi("personale", "Personale");
        if (personale && p.canViewCosts && p.canViewMargins && p.canViewControlloGestione) aggiungi("struttura", "Struttura");
        aggiungi("verifica", "Verifica costi");
        aggiungi("spese-fisse", "Spese fisse");
        aggiungi("spese-variabili", "Spese variabili");
        aggiungi("pianificazione", "Pianificazione");
        aggiungi("utenze", "Utenze");
        break;
      }
    }
  }
  return pagine;
}
