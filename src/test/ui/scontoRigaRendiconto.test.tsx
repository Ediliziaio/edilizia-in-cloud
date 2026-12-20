import {it, expect, vi} from "vitest";
import {render, screen, fireEvent} from "@testing-library/react";
import {ScontoRigaRendiconto} from "@/components/orders/ScontoRigaRendiconto";
it("lo sconto modifica il prezzo solo dopo conferma", async () => {
  const applica = vi.fn();
  render(<ScontoRigaRendiconto prezzo={10} applica={applica}/>);
  fireEvent.click(screen.getByRole("button",{name:"Applica sconto"}));
  const campo = await screen.findByLabelText("Sconto %");
  fireEvent.change(campo,{target:{value:"101"}});
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.change(campo,{target:{value:"12,5"}});
  expect(screen.getByText(/8,75/)).toBeVisible();
  expect(applica).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button",{name:"Applica sconto"}).at(-1)!);
  expect(applica).toHaveBeenCalledWith(8.75);
});
