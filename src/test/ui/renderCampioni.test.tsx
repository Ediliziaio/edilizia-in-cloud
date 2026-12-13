import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ConfrontoCampioni } from "@/components/render/ConfrontoCampioni";
it("confronta due campioni senza cambiare la scelta fino alla conferma", () => {
  const change = vi.fn();
  const options = ["ardesia", "calcare"].map((value) => ({
    value,
    label: value,
    photo: { folder: "floors", filename: value + ".webp" },
  }));
  const view = render(
    <ConfrontoCampioni
      title="Superficie"
      options={options}
      value="ardesia"
      onChange={change}
    />,
  );
  const open = () =>
    fireEvent.click(screen.getByRole("button", { name: /Ingrandisci/ }));
  const compare = () =>
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "calcare" },
    });
  open();
  compare();
  expect(screen.getAllByRole("img")).toHaveLength(2);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  open();
  expect(screen.getAllByRole("img")).toHaveLength(1);
  compare();
  fireEvent.click(screen.getByRole("button", { name: "Usa calcare" }));
  expect(change).toHaveBeenCalledExactlyOnceWith("calcare");
  expect(screen.queryByRole("dialog")).toBeNull();
  view.unmount();
});
