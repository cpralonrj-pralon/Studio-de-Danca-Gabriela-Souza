import { Badge } from "@/components/ui/badge";
import { EVENT_STATUS_LABELS } from "@/lib/formatters";
import type { EventStatus } from "@/types/domain";

const STATUS_VARIANT: Record<
  EventStatus,
  "secondary" | "warning" | "success" | "outline" | "info" | "destructive"
> = {
  draft: "secondary",
  preparing: "warning",
  open: "success",
  closed: "outline",
  completed: "info",
  cancelled: "destructive",
};

export function EventStatusBadge({ status }: { status: EventStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{EVENT_STATUS_LABELS[status]}</Badge>;
}
