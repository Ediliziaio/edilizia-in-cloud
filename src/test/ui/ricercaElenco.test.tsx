import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { OrderSearch } from "@/components/orders/OrdersFilters";
import { CercaConFiltri } from "@/components/mobile/FiltriMobile";

describe.each(["desktop", "mobile"])("Ricerca commesse %s", modo => {
  it("cancella solo il testo, conserva il focus e lascia passare Esc a campo vuoto", () => {
    const esterno = vi.fn();
    function Elenco() {
      const [testo, cambia] = useState("Roma");
      return <div onKeyDown={esterno}>{modo === "mobile"
        ? <CercaConFiltri valore={testo} onCambia={cambia} filtriAttivi={2} onApriFiltri={vi.fn()} />
        : <OrderSearch value={testo} onChange={cambia} />}</div>;
    }
    render(<Elenco />);
    const campo = screen.getByRole("textbox");
    fireEvent.click(screen.getByRole("button", { name: "Cancella ricerca" }));
    expect(campo).toHaveFocus();
    expect(campo).toHaveValue("");
    fireEvent.change(campo, { target: { value: "Milano" } });
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(campo).toHaveValue("");
    expect(esterno).not.toHaveBeenCalled();
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(esterno).toHaveBeenCalledOnce();
  });
});
