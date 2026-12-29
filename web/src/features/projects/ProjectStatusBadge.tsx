import type { OperationalStatus } from "@cde/shared";
import { StatusBadge } from "../../ui";
import { OPERATIONAL_STATUS } from "./labels";

export function ProjectStatusBadge({
  status,
  size,
}: {
  status: OperationalStatus;
  size?: "sm" | "md";
}) {
  const info = OPERATIONAL_STATUS[status] ?? {
    label: status,
    tone: "neutral" as const,
    icon: "help",
  };
  return <StatusBadge tone={info.tone} label={info.label} icon={info.icon} size={size} />;
}
