"use client";

import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { Download, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import { formatTashkentDateTime, todayTashkentIso } from "@/lib/admin-utils";
import { fetchAuditLogs } from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { useAuth } from "@/providers/auth-provider";

export default function AdminAuditPage() {
  const t = useTranslations("ops");
  const { accessToken } = useAuth();
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("all");

  const auditQuery = useQuery({
    queryKey: ["admin-audit"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAuditLogs(accessToken!, 200),
  });

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const l of auditQuery.data ?? []) set.add(l.entity_type);
    return ["all", ...Array.from(set)];
  }, [auditQuery.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (auditQuery.data ?? []).filter((log) => {
      if (entityFilter !== "all" && log.entity_type !== entityFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        JSON.stringify(log.changes ?? "").toLowerCase().includes(q)
      );
    });
  }, [auditQuery.data, entityFilter, search]);

  if (auditQuery.isLoading) return <LoadingPanel />;
  if (auditQuery.isError) {
    return <ErrorStatePanel onRetry={() => void auditQuery.refetch()} />;
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>{t("navAudit")}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="min-h-[40px] rounded-md border border-border bg-background px-2.5 text-sm"
          >
            {entityTypes.map((et) => (
              <option key={et} value={et}>
                {et}
              </option>
            ))}
          </select>
          <div className="relative w-52">
            <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsvFile(
                `audit-log-${todayTashkentIso()}.csv`,
                ["ID", "ActorID", "Action", "EntityType", "EntityID", "Old", "New", "Time"],
                filtered.map((l) => {
                  const ch = l.changes as Record<string, unknown> | null;
                  return [
                    l.id,
                    l.actor_user_id ?? "",
                    l.action,
                    l.entity_type,
                    l.entity_id ?? "",
                    ch?.old ? JSON.stringify(ch.old) : "",
                    ch?.new ? JSON.stringify(ch.new) : ch ? JSON.stringify(ch) : "",
                    formatTashkentDateTime(l.created_at),
                  ];
                }),
              )
            }
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            {t("exportCsv")}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {filtered.length === 0 ? (
          <EmptyStatePanel />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2 pr-3">{t("auditWhen")}</th>
                  <th className="py-2 pr-3">{t("auditActor")}</th>
                  <th className="py-2 pr-3">{t("auditAction")}</th>
                  <th className="py-2 pr-3">{t("auditOldValue")}</th>
                  <th className="py-2">{t("auditNewValue")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => {
                  const ch = l.changes as Record<string, unknown> | null;
                  const oldDisplay = ch?.old ?? null;
                  const newDisplay = ch?.new ?? ch;
                  return (
                    <tr key={l.id} className="border-b border-border/60 align-top">
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        {formatTashkentDateTime(l.created_at)}
                      </td>
                      <td className="py-2.5 pr-3">#{l.actor_user_id ?? "-"}</td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="outline">{l.action}</Badge>
                        <span className="ml-1 text-muted-foreground">
                          {l.entity_type}#{l.entity_id}
                        </span>
                      </td>
                      <td className="max-w-[220px] break-all py-2.5 pr-3 text-muted-foreground">
                        {oldDisplay ? JSON.stringify(oldDisplay) : "—"}
                      </td>
                      <td className="max-w-[240px] break-all py-2.5">
                        {newDisplay ? JSON.stringify(newDisplay) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
