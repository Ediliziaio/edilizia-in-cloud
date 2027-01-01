import { CommercialPortalConcealment } from "@/lib/commercial/visibility";
import { SenzaMenuPiatto } from "@/components/ui/menu-piatto";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { focusInizialeMobile } from "@/lib/focusInizialeMobile";
import { escNonChiudeSeLocale } from "@/lib/escLocale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./dialog-layout.css";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = ({children,...props}:React.ComponentPropsWithoutRef<typeof DialogPrimitive.Portal>) => <DialogPrimitive.Portal {...props}><CommercialPortalConcealment><SenzaMenuPiatto>{children}</SenzaMenuPiatto></CommercialPortalConcealment></DialogPrimitive.Portal>;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Su telefono (<640px) il dialog è una pagina a tutto schermo che compare in dissolvenza,
 * con i bottoni d'azione fissi in fondo (`DialogFooter`, vedi index.css). Fino al 23/11/2026
 * saliva dal basso come un foglio alto quasi quanto lo schermo: il founder l'ha bocciato
 * («non mi piace che compaia da sotto»). 16px di margine invece di 24. Chi decide da sé posizione (tutto schermo, `inset-0`, `top-…`) o
 * padding (`p-0` con layout proprio) resta com'è: le classi `max-sm:` non si
 * annullano con twMerge, quindi vanno proprio omesse.
 */
const POSIZIONE_PROPRIA = /(^|\s)!?(max-sm:)?(inset-|top-|bottom-|h-\[100|h-screen|rounded-none)/;
const PADDING_PROPRIO = /(^|\s)!?(p|px|py|pt|pb|pl|pr)-/;
const FOGLIO_MOBILE =
  // max-sm:w-full: senza, una finestra con larghezza propria (es. «w-[calc(100%-2rem)]», «w-[95vw]»)
  // restava stretta sul telefono, con una striscia di pagina ai lati (scadenza, 23/11/2026).
  "max-sm:top-0 max-sm:translate-y-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:max-w-none max-sm:w-full max-sm:content-start " +
  "max-sm:rounded-none max-sm:border-0 max-sm:shadow-none max-sm:pt-[max(1rem,env(safe-area-inset-top))] " +
  "max-sm:data-[state=open]:slide-in-from-top-0 max-sm:data-[state=closed]:slide-out-to-top-0 " +
  "max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100";

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  overlayClassName?: string;
  /** Dimensioni leggibili condivise; omesso mantiene il comportamento esistente. */
  ampiezza?: "modulo" | "spazio" | "conferma";
  /** Con scorrevole, solo il corpo scorre; form e layout propri usano contenuta. */
  struttura?: "libera" | "scorrevole" | "contenuta";
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, onOpenAutoFocus, onEscapeKeyDown, ampiezza, struttura = "libera", overlayClassName, ...props }, ref) => {
  const t = useT();
  const idContenuto=React.useId();
  const cls = typeof className === "string" ? className : "";
  const elementi = struttura === "scorrevole" ? React.Children.toArray(children) : [];
  const testata = elementi.filter(e => React.isValidElement(e) && e.type === DialogHeader);
  const azioni = elementi.filter(e => React.isValidElement(e) && e.type === DialogFooter);
  const corpo = elementi.filter(e => !React.isValidElement(e) || (e.type !== DialogHeader && e.type !== DialogFooter));

  const foglio = !POSIZIONE_PROPRIA.test(cls);
  const padding = PADDING_PROPRIO.test(cls)
    ? "p-6"
    : foglio
      ? "p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"
      : "p-4 sm:p-6";
  return (
  <DialogPortal>
    <DialogOverlay className={overlayClassName} />
    <DialogPrimitive.Content
      ref={ref}
      onOpenAutoFocus={focusInizialeMobile(onOpenAutoFocus)}
      onEscapeKeyDown={escNonChiudeSeLocale(onEscapeKeyDown)}
      className={cn(
        // 2026-05-27 (mobile audit fix sistemico): aggiunto max-h-[90dvh]
        // overflow-y-auto. Prima i dialog grandi (SicurezzaCantiere, ordini,
        // editor fattura, ecc.) eccedevano lo schermo mobile e la tastiera
        // copriva i bottoni → l'utente non poteva salvare. dvh invece di vh
        // perché su iOS Safari la viewport height varia con la chrome bar.
        "fixed left-[50%] top-[50%] z-50 grid min-w-0 grid-cols-1 [&>*]:min-w-0 w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background shadow-lg duration-200 max-h-[90dvh] overflow-y-auto overscroll-contain motion-reduce:!animate-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
        padding,
        foglio && FOGLIO_MOBILE,
        className,
        ampiezza && "dialog-readable",
        struttura !== "libera" && "commessa-modal-layout",
      )}
      data-ampiezza={ampiezza}
      data-pagina-mobile={foglio && struttura === "libera" ? "" : undefined}
      {...props}
      data-dialog-instance={idContenuto}
      onPointerDownOutside={event=>{
        const originale=event.detail.originalEvent;
        const interno=originale.composedPath().some(el=>el instanceof HTMLElement && el.dataset.dialogInstance===idContenuto);
        // I menu in portale e i clic interni non devono chiudere il dialog sottostante.
        if (interno ||
            (originale.target instanceof Element && originale.target.closest("[data-radix-popper-content-wrapper]"))) {
          event.preventDefault();
          return;
        }
        props.onPointerDownOutside?.(event);
      }}
    >
      {struttura === "scorrevole" ? (
        <>{testata}<DialogBody>{corpo}</DialogBody>{azioni}</>
      ) : children}
      {/* Mobile: il bottone è gonfiato a 44px (area di tocco), quindi parte più
          in alto per restare in linea col titolo. */}
      <DialogPrimitive.Close className="absolute right-4 top-4 max-sm:right-1 max-sm:top-1 max-sm:size-11 max-sm:flex max-sm:items-center max-sm:justify-center rounded-sm opacity-70 ring-offset-background transition-opacity data-[state=open]:bg-accent data-[state=open]:text-muted-foreground hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only">{t("Chiudi")}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div {...props} className={cn("commessa-modal-body", className)} />;
}

const DialogHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    data-ui="dialog-header"
    ref={ref}
    // Titolo a sinistra anche su telefono: il foglio dal basso ha la X a destra
    // sulla stessa riga, e un titolo centrato ci finiva sotto o accanto storto.
    className={cn("flex flex-col space-y-1.5 text-left", className)}
    {...props}
  />
));
DialogHeader.displayName = "DialogHeader";

const DialogFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    data-ui="dialog-footer"
    ref={ref}
    // Mobile: bottoni affiancati (il principale a destra) invece che impilati
    // a tutta larghezza: una riga sola in fondo al foglio.
    className={cn("flex flex-row flex-wrap max-sm:gap-2 max-sm:[&>*]:flex-1 sm:flex-nowrap sm:justify-end sm:space-x-2", className)}
    {...props}
  />
));
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogBody,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
