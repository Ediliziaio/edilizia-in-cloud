import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { SchedaPasso } from "./SchedaPasso";

export const ActionNode = memo(function ActionNode({ data, selected }: NodeProps) {
  return <SchedaPasso data={data} selected={selected} tipo="action" />;
});
