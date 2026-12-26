import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { SchedaPasso } from "./SchedaPasso";

export const DelayNode = memo(function DelayNode({ data, selected }: NodeProps) {
  return <SchedaPasso data={data} selected={selected} tipo="delay" colore={{ iconBg: "bg-sky-100 dark:bg-sky-900/40", text: "text-sky-700 dark:text-sky-400" }} />;
});
