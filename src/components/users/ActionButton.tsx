import { forwardRef, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import {
  useActionPermissions,
  type ActionContextResource,
} from "@/contexts/ActionPermissionsContext";

type Props = ComponentProps<typeof Button> & {
  actionId: string;
  legacyAllowed: boolean;
  resource?: ActionContextResource;
};
/** Context lookup only: no per-button data subscription or server request. */
export const ActionButton = forwardRef<HTMLButtonElement, Props>(
  function ActionButton(
    { actionId, legacyAllowed, resource, disabled, ...props },
    ref,
  ) {
    const { decide } = useActionPermissions();
    const result = decide(actionId, legacyAllowed, resource);
    return (
      <Button {...props} ref={ref} disabled={disabled || !result.allowed} />
    );
  },
);
