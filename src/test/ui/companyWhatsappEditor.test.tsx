import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompanyWhatsappEditor } from "@/components/whatsapp-locale/CompanyWhatsappEditor";
import { whatsappAttachmentError } from "@/lib/companyWhatsappMedia";
const send = vi.fn();
function Editor({initial = "", attachment = null as File | null, disabled = false} = {}) {
  const [text,setText] = useState(initial), [file,setFile] = useState(attachment);
  return <CompanyWhatsappEditor text={text} onTextChange={setText} file={file} onFileChange={setFile} disabled={disabled} busy={false} onSend={send}/>;
}
afterEach(() => {cleanup(); send.mockReset();});
describe("Company WhatsApp editor", () => {
  it("formats selected text with WhatsApp syntax without converting it to HTML", () => {
    render(<Editor initial="Buongiorno cliente"/>);
    const input=screen.getByLabelText("Messaggio") as HTMLTextAreaElement;
    input.setSelectionRange(11,18);
    fireEvent.click(screen.getByRole("button",{name:"Grassetto"}));
    expect(input).toHaveValue("Buongiorno *cliente*");
    fireEvent.click(screen.getByRole("button",{name:"Anteprima testo"}));
    expect(screen.getByText("Buongiorno *cliente*")).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps long drafts when attaching a file and blocks sending until the caption is valid", () => {
    render(<Editor initial={"A".repeat(1100)} attachment={new File(["pdf"],"test.pdf",{type:"application/pdf"})}/>);
    expect(screen.getByLabelText("Messaggio")).toHaveValue("A".repeat(1100));
    expect(screen.getByRole("alert")).toHaveTextContent("1024");
    fireEvent.keyDown(screen.getByLabelText("Messaggio"),{key:"Enter",ctrlKey:true});
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Rimuovi allegato"}));
    expect(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"})).toBeEnabled();
    expect(screen.getByText("1100/4096")).toBeInTheDocument();
  });
  it("supports the send shortcut only when the sender is ready and the draft is nonempty", () => {
    const view=render(<Editor initial="Ciao" disabled/>);
    fireEvent.keyDown(screen.getByLabelText("Messaggio"),{key:"Enter",metaKey:true}); expect(send).not.toHaveBeenCalled();
    view.rerender(<Editor initial="Ciao"/>);
    fireEvent.keyDown(screen.getByLabelText("Messaggio"),{key:"Enter",metaKey:true}); expect(send).toHaveBeenCalledOnce();
  });
  it("rejects unsupported, empty and oversized files before they replace a draft attachment", () => {
    expect(whatsappAttachmentError(new File(["bad"],"script.html",{type:"text/html"}))).toMatch(/Formato/);
    expect(whatsappAttachmentError(new File([],"empty.pdf",{type:"application/pdf"}))).toMatch(/vuoto/);
    expect(whatsappAttachmentError(new File([new Uint8Array(8_000_001)],"big.pdf",{type:"application/pdf"}))).toMatch(/8 MB/);
    expect(whatsappAttachmentError(new File(["ok"],"photo.png",{type:"image/png"}))).toBeNull();
  });
});
