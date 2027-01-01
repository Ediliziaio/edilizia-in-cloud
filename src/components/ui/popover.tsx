import { CommercialPortalConcealment } from "@/lib/commercial/visibility";
import { SenzaMenuPiatto } from "@/components/ui/menu-piatto";
import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";

import { cn } from "@/lib/utils";

const Popover = PopoverPrimitive.Root;

const PopoverClose = PopoverPrimitive.Close;

// `data-riquadro`: il menu «⋯» del telefono sa che questa voce apre un riquadro agganciato a lei, e resta aperto.
const PopoverTrigger = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>
>((props, ref) => <PopoverPrimitive.Trigger ref={ref} data-riquadro="" {...props} />);
PopoverTrigger.displayName = PopoverPrimitive.Trigger.displayName;

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = "center", sideOffset = 4, onWheel, onTouchMove, ...props }, ref) => (
  <PopoverPrimitive.Portal><CommercialPortalConcealment><SenzaMenuPiatto>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      // Aperto sopra una finestra, il riquadro sta fuori dal suo albero e il blocco dello scorrimento della finestra
      // (ascolta su document) gli annullava rotella e dito: gli elenchi restavano fermi. L'evento si ferma qui.
      onWheel={(e) => { onWheel?.(e); e.stopPropagation(); }}
      onTouchMove={(e) => { onTouchMove?.(e); e.stopPropagation(); }}
      className={cn(
        "z-50 max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className,
      )}
      {...props}
    />
  </SenzaMenuPiatto></CommercialPortalConcealment></PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { PopoverClose, Popover, PopoverTrigger, PopoverContent };
