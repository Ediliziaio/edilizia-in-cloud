import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CertificatoSal } from "@/components/orders/CertificatoSal";
import type { SalCertificato } from "@/lib/orders/salCertificato";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

const onModifica = vi.fn();
const base = { salId: "s", orderId: "o", companyId: "c", numero: 2, cumulativo: 1100, precedente: null as SalCertificato | null, giaMaturato: 0, inModifica: false, onModifica };
const fatto: SalCertificato = { lavori_contrattuali: 1000, varianti: 100, ritenuta_pct: 10, ritenuta: 110, recupero_anticipazione: 100, altre_detrazioni: 0, acconti_precedenti: 500, netto: 390 };
beforeEach(() => onModifica.mockClear());
const avvolgi = (figlio: ReactNode) => <QueryClientProvider client={new QueryClient()}>{figlio}</QueryClientProvider>;

describe("Certificato sulla scheda SAL", () => {
  it("mostra trattenute e netto, senza voci vuote", () => {
    render(avvolgi(<CertificatoSal {...base} puoModificare={false} certificato={fatto} />));
    expect(screen.getByText("Netto certificato")).toBeInTheDocument();
    expect(screen.getByText("Recupero anticipazione")).toBeInTheDocument();
    expect(screen.queryByText("Altre detrazioni")).toBeNull();
    expect(screen.queryByText("Modifica certificato")).toBeNull();
  });

  it("senza certificato propone di aggiungerlo solo a chi può", () => {
    const { rerender } = render(avvolgi(<CertificatoSal {...base} puoModificare certificato={null} />));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi certificato di pagamento" }));
    expect(onModifica).toHaveBeenCalledWith(true);
    rerender(avvolgi(<CertificatoSal {...base} puoModificare={false} certificato={null} />));
    expect(screen.queryByText("Aggiungi certificato di pagamento")).toBeNull();
    // Rata fatturata, SAL firmato: aggiungerlo adesso cambierebbe un conto già chiuso.
    rerender(avvolgi(<CertificatoSal {...base} puoModificare bloccato certificato={null} />));
    expect(screen.queryByText("Aggiungi certificato di pagamento")).toBeNull();
  });

  it("il modulo parte dal certificato, rifà il netto e si apre solo a chi può cambiarlo", () => {
    const { rerender } = render(avvolgi(<CertificatoSal {...base} puoModificare inModifica certificato={fatto} />));
    expect(screen.getByRole("heading", { name: "Certificato di pagamento, SAL n. 2" })).toBeInTheDocument();
    expect(screen.getByLabelText("Varianti ed extra eseguiti")).toHaveValue("100");
    fireEvent.change(screen.getByLabelText("Ritenuta di garanzia %"), { target: { value: "5" } });
    // 1.100 − 5% (55) − 100 − 500 = 445
    expect(screen.getByText(/^Netto del certificato: 445,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(onModifica).toHaveBeenCalledWith(false);
    for (const vietato of [{ puoModificare: false }, { puoModificare: true, bloccato: true }]) {
      rerender(avvolgi(<CertificatoSal {...base} {...vietato} inModifica certificato={fatto} />));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });

  it("senza certificato, con un acconto già fatturato, dice che cosa si rischia", () => {
    render(avvolgi(<CertificatoSal {...base} puoModificare certificato={null} avvisoSenza="Senza certificato l'acconto si fattura due volte." />));
    expect(screen.getByText("Senza certificato l'acconto si fattura due volte.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aggiungi certificato di pagamento" })).toBeInTheDocument();
  });
});
