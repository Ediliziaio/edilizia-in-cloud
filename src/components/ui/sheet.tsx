import { CommercialPortalConcealment } from "@/lib/commercial/visibility";
import { SenzaMenuPiatto } from "@/components/ui/menu-piatto";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";
import { focusInizialeMobile } from "@/lib/focusInizialeMobile";
import { escNonChiudeSeLocale } from "@/lib/escLocale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const Sheet = SheetPrimitive.Root;

const SheetTrigger = SheetPrimitive.Trigger;

const SheetClose = SheetPrimitive.Close;

const SheetPortal = ({children,...props}:React.ComponentPropsWithoutRef<typeof SheetPrimitive.Portal>) => <SheetPrimitive.Portal {...props}><CommercialPortalConcealment><SenzaMenuPiatto>{children}</SenzaMenuPiatto></CommercialPortalConcealment></SheetPrimitive.Portal>;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

// Mobile hardening sistemico:
//  • overflow-y-auto di default → contenuti lunghi sempre scrollabili (prima i pannelli
//    laterali senza scroll lasciavano i bottoni in fondo irraggiungibili, es. dettaglio
//    transazione Tesoreria su iPhone SE);
//  • left/right: w-full su mobile (il default 75% lasciava sheet da 281px a 375px),
//    invariato da sm in su (cap sm:max-w-sm già presente);
//  • bottom: max-h in dvh (con vh la barra di Safari iOS clippa la parte alta);
//  • apertura 300ms come la chiusura (500ms percepita lenta su mobile);
//  • bottom su telefono (<640px): pagina intera in dissolvenza, come le finestre (dialog.tsx).
//    Il founder, 23/11/2026: «non mi piace che compaia da sotto».
// Chi chiede «p-0» (menu App, filtri, scanner) disegna da sé i margini: anche da telefono, dove
// la variante aggiunge max-sm:p-4 che un semplice p-0 non scavalca (16px di bianco ai lati, 23/11/2026).
// Restano le aree sicure di iPhone in alto e in basso.
const SENZA_MARGINE = /(^|\s)p-0(\s|$)/;
const SENZA_MARGINE_TELEFONO = "max-sm:p-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]";

const sheetVariants = cva(
  "fixed z-50 gap-4 overflow-y-auto bg-background p-6 shadow-lg transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:duration-300",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-0 bottom-0 max-h-[92dvh] border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom " +
          "max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-t-0 max-sm:shadow-none max-sm:p-4 max-sm:pt-[max(1rem,env(safe-area-inset-top))] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] " +
          "max-sm:data-[state=open]:slide-in-from-bottom-0 max-sm:data-[state=closed]:slide-out-to-bottom-0 max-sm:data-[state=open]:fade-in-0 max-sm:data-[state=closed]:fade-out-0",
        left: "inset-y-0 left-0 h-full w-full border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:w-3/4 sm:max-w-sm",
        right:
          // max-sm:w-full anche quando il pannello ha una larghezza sua (es. «w-80» dei filtri commesse):
          // sul telefono è una pagina intera, non una colonna con una striscia di pagina accanto.
          "inset-y-0 right-0 h-full w-full border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:w-3/4 sm:max-w-sm max-sm:w-full max-sm:max-w-none max-sm:border-l-0",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {
  overlayClassName?: string;
  closeButtonClassName?: string;
}

const SheetContent = React.forwardRef<React.ElementRef<typeof SheetPrimitive.Content>, SheetContentProps>(
  ({ side = "right", className, overlayClassName, closeButtonClassName, children, onOpenAutoFocus, onEscapeKeyDown, ...props }, ref) => {
  const t = useT();
  return ((
    <SheetPortal>
      <SheetOverlay className={overlayClassName} />
      <SheetPrimitive.Content ref={ref} className={cn(sheetVariants({ side }), SENZA_MARGINE.test(className ?? "") && SENZA_MARGINE_TELEFONO, className)} onOpenAutoFocus={focusInizialeMobile(onOpenAutoFocus)} onEscapeKeyDown={escNonChiudeSeLocale(onEscapeKeyDown)} {...props}>
        {/* Handle visivo da bottom-sheet: comunica che il pannello sale dal basso e si chiude */}
        {side === "bottom" && (
          <div aria-hidden="true" className="mx-auto -mt-2 mb-2 h-1.5 w-12 shrink-0 rounded-full bg-muted max-sm:hidden" />
        )}
        {children}
        {/* Telefono: la X scende sotto l'ora e l'isola dell'iPhone (26/11/2026, founder su iPhone 17 Pro Max:
            «in alto non c'è più e non mi fa chiudere»). Nell'app installata la pagina arriva fino al bordo:
            con «top-4» la X stava sotto la barra di stato e non si poteva toccare. */}
        <SheetPrimitive.Close className={cn("absolute right-4 top-4 max-sm:top-[calc(env(safe-area-inset-top)+0.75rem)] rounded-sm opacity-70 ring-offset-background transition-opacity data-[state=open]:bg-secondary hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none", closeButtonClassName)}>
          <X className="h-4 w-4" />
          <span className="sr-only">{t("Chiudi")}</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPortal>
  ));
},
);
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-2 text-center sm:text-left", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-row flex-wrap max-sm:gap-2 max-sm:[&>*]:flex-1 sm:flex-nowrap sm:justify-end sm:space-x-2", className)} {...props} />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title ref={ref} className={cn("text-lg font-semibold text-foreground", className)} {...props} />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
};
