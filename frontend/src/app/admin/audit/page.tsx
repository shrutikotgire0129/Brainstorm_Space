"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Role = "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
type TargetType = "USER" | "ROOM" | "SYSTEM";

type Permission =
  | "dashboard:read"
  | "users:read"
  | "users:manage"
  | "rooms:read"
  | "rooms:manage"
  | "audit:read";

type AuditAction =
  | "USER_ROLE_UPDATED"
  | "USER_SUSPENDED"
  | "USER_REACTIVATED"
  | "ROOM_ACCESS_REVOKED"
  | "ROOM_DELETED";

type AdminAccess = {
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
  };
  permissions: Permission[];
};

type AuditLog = {
  id: string;
  actorId: string | null;
  actorName: string;
  actorEmail: string;
  actorRole: Role;
  action: AuditAction;
  targetType: TargetType;
  targetId: string | null;
  targetLabel: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type ApiResponse<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type AuditListData = {
  logs: AuditLog[];
  pagination: Pagination;
};

const ROLE_LABELS: Record<Role, string> = {
  USER: "User",
  SUPER_ADMIN: "Super Admin",
  OPS_ADMIN: "Operations Admin",
  PEOPLE_ADMIN: "People Admin",
};

const ACTION_LABELS: Record<AuditAction, string> = {
  USER_ROLE_UPDATED: "User role updated",
  USER_SUSPENDED: "User suspended",
  USER_REACTIVATED: "User reactivated",
  ROOM_ACCESS_REVOKED: "Room access revoked",
  ROOM_DELETED: "Room deleted",
};

const ACTION_OPTIONS: { value: AuditAction; label: string }[] = [
  { value: "USER_ROLE_UPDATED", label: "User role updated" },
  { value: "USER_SUSPENDED", label: "User suspended" },
  { value: "USER_REACTIVATED", label: "User reactivated" },
  { value: "ROOM_ACCESS_REVOKED", label: "Room access revoked" },
  { value: "ROOM_DELETED", label: "Room deleted" },
];

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatAction(action: AuditAction) {
  return ACTION_LABELS[action] ?? action.replaceAll("_", " ");
}

function getRoleClass(role: Role) {
  switch (role) {
    case "SUPER_ADMIN":
      return "bg-violet-100 text-violet-800";
    case "OPS_ADMIN":
      return "bg-amber-100 text-amber-800";
    case "PEOPLE_ADMIN":
      return "bg-emerald-100 text-emerald-800";
    default:
      return "bg-stone-100 text-stone-700";
  }
}

function getActionClass(action: AuditAction) {
  if (action === "USER_SUSPENDED" || action === "ROOM_DELETED") {
    return "bg-red-50 text-red-700";
  }

  if (action === "USER_REACTIVATED") {
    return "bg-emerald-50 text-emerald-700";
  }

  return "bg-violet-50 text-violet-700";
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function formatMetadata(metadata: Record<string, unknown> | null) {
  if (!metadata || Object.keys(metadata).length === 0) {
    return "No additional details";
  }

  return Object.entries(metadata)
    .map(([key, value]) => {
      const label = key
        .replace(/([A-Z])/g, " $1")
        .replace(/^./, (character) => character.toUpperCase());

      return `${label}: ${
        typeof value === "object" && value !== null
          ? JSON.stringify(value)
          : String(value)
      }`;
    })
    .join(" · ");
}

export default function AdminAuditPage() {
  const [access, setAccess] = useState<AdminAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [accessError, setAccessError] = useState("");

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [targetFilter, setTargetFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  useEffect(() => {
    let active = true;

    async function loadAccess() {
      try {
        const response = await fetch("/api/admin/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        const result = (await response.json()) as ApiResponse<AdminAccess>;

        if (!response.ok || !result.data?.user) {
          throw new Error(
            result.message || "Unable to verify administrator access.",
          );
        }

        if (!result.data.permissions.includes("audit:read")) {
          throw new Error("You do not have permission to view audit logs.");
        }

        if (active) {
          setAccess(result.data);
        }
      } catch (error) {
        if (active) {
          setAccessError(
            getErrorMessage(error, "Unable to verify administrator access."),
          );
        }
      } finally {
        if (active) {
          setAccessLoading(false);
        }
      }
    }

    void loadAccess();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(search.trim());
      setPage(1);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [search]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setListError("");

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });

      if (appliedSearch) params.set("search", appliedSearch);
      if (actionFilter) params.set("action", actionFilter);
      if (targetFilter) params.set("targetType", targetFilter);

      if (fromDate) {
        params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
      }

      if (toDate) {
        params.set("to", new Date(`${toDate}T23:59:59.999`).toISOString());
      }

      const response = await fetch(`/api/admin/audit?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = (await response.json()) as ApiResponse<AuditListData>;

      if (!response.ok || !result.data) {
        throw new Error(result.message || "Unable to retrieve audit logs.");
      }

      setLogs(result.data.logs);
      setPagination(result.data.pagination);
    } catch (error) {
      setLogs([]);
      setListError(getErrorMessage(error, "Unable to retrieve audit logs."));
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, actionFilter, targetFilter, fromDate, toDate]);

  useEffect(() => {
    if (!access) return;

    let active = true;

    async function fetchLogs() {
      setLoading(true);
      setListError("");

      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "20",
        });

        if (appliedSearch) params.set("search", appliedSearch);
        if (actionFilter) params.set("action", actionFilter);
        if (targetFilter) params.set("targetType", targetFilter);

        if (fromDate) {
          params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
        }

        if (toDate) {
          params.set("to", new Date(`${toDate}T23:59:59.999`).toISOString());
        }

        const response = await fetch(`/api/admin/audit?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        const result = (await response.json()) as ApiResponse<AuditListData>;

        if (!response.ok || !result.data) {
          throw new Error(result.message || "Unable to retrieve audit logs.");
        }

        if (active) {
          setLogs(result.data.logs);
          setPagination(result.data.pagination);
        }
      } catch (error) {
        if (active) {
          setLogs([]);
          setListError(
            getErrorMessage(error, "Unable to retrieve audit logs."),
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void fetchLogs();

    return () => {
      active = false;
    };
  }, [
    access,
    page,
    appliedSearch,
    actionFilter,
    targetFilter,
    fromDate,
    toDate,
  ]);

  function resetFilters() {
    setSearch("");
    setAppliedSearch("");
    setActionFilter("");
    setTargetFilter("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  if (accessLoading) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-8">
        <div className="mx-auto max-w-7xl">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-stone-200" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-stone-200" />
          <div className="mt-8 h-72 animate-pulse rounded-2xl bg-white" />
        </div>
      </main>
    );
  }

  if (accessError || !access) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf9f6] px-5 py-12">
        <section className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-[#25242b]">
            Audit logs unavailable
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#77747f]" role="alert">
            {accessError || "You do not have access to this page."}
          </p>
          <Link
            href="/admin"
            className="mt-6 inline-flex rounded-xl bg-[#7565d8] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#5c4cc0]"
          >
            Back to dashboard
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#faf9f6] text-[#25242b]">
      <header className="border-b border-[#eae8e4] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7565d8] text-lg font-bold text-white">
              B
            </span>
            <span className="truncate text-base font-semibold tracking-tight">
              brainstorm<span className="text-[#7565d8]">space</span>
            </span>
          </Link>
          <div className="hidden text-right sm:block">
            <p className="text-sm font-medium">{access.user.name}</p>
            <p className="text-xs text-[#77747f]">
              {ROLE_LABELS[access.user.role]}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-[#7565d8]">
              ADMINISTRATION
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Audit logs
            </h1>
            <p className="mt-2 text-sm text-[#77747f]">
              Review administrator actions and platform changes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin"
              className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
            >
              Dashboard
            </Link>
            <Link
              href="/"
              className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
            >
              Back to workspace
            </Link>
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-[#eae8e4] bg-white p-5 shadow-[0_2px_10px_rgba(37,36,43,0.025)] sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Activity history</h2>
              <p className="mt-1 text-xs text-[#77747f]">
                {pagination.total.toLocaleString("en-IN")} recorded events
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadLogs()}
              disabled={loading}
              className="rounded-xl border border-[#eae8e4] px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4] disabled:opacity-50"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="sm:col-span-2 lg:col-span-1">
              <span className="mb-1.5 block text-xs font-medium text-[#625e69]">
                Search
              </span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Actor, email, target or ID"
                className="w-full rounded-xl border border-[#e6e3e0] bg-white px-3.5 py-2.5 text-sm outline-none transition placeholder:text-[#aaa5af] focus:border-[#9b8ee2] focus:ring-2 focus:ring-[#eeeafb]"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#625e69]">
                Action
              </span>
              <select
                value={actionFilter}
                onChange={(event) => {
                  setActionFilter(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e6e3e0] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#9b8ee2] focus:ring-2 focus:ring-[#eeeafb]"
              >
                <option value="">All actions</option>
                {ACTION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#625e69]">
                Target type
              </span>
              <select
                value={targetFilter}
                onChange={(event) => {
                  setTargetFilter(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e6e3e0] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#9b8ee2] focus:ring-2 focus:ring-[#eeeafb]"
              >
                <option value="">All targets</option>
                <option value="USER">User</option>
                <option value="ROOM">Room</option>
                <option value="SYSTEM">System</option>
              </select>
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#625e69]">
                From date
              </span>
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(event) => {
                  setFromDate(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e6e3e0] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#9b8ee2] focus:ring-2 focus:ring-[#eeeafb]"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#625e69]">
                To date
              </span>
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => {
                  setToDate(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e6e3e0] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#9b8ee2] focus:ring-2 focus:ring-[#eeeafb]"
              />
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={resetFilters}
                className="w-full rounded-xl border border-[#eae8e4] px-4 py-2.5 text-sm font-medium text-[#625e69] transition hover:bg-[#faf9f6]"
              >
                Clear filters
              </button>
            </div>
          </div>
        </section>

        <section className="mt-6 overflow-hidden rounded-2xl border border-[#eae8e4] bg-white">
          {loading ? (
            <div className="space-y-4 p-6">
              {Array.from({ length: 5 }).map((_, index) => (
                <div
                  key={index}
                  className="h-16 animate-pulse rounded-xl bg-[#f5f3f0]"
                />
              ))}
            </div>
          ) : listError ? (
            <div className="px-5 py-14 text-center">
              <p className="text-sm text-red-700" role="alert">
                {listError}
              </p>
              <button
                type="button"
                onClick={() => void loadLogs()}
                className="mt-4 rounded-xl bg-[#7565d8] px-4 py-2 text-sm font-medium text-white hover:bg-[#5c4cc0]"
              >
                Try again
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f0edfc] text-lg font-semibold text-[#7565d8]">
                A
              </div>
              <h3 className="mt-4 text-sm font-semibold">
                No audit events found
              </h3>
              <p className="mt-1 text-xs text-[#77747f]">
                Try changing or clearing your filters.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left">
                  <thead className="bg-[#faf9f6]">
                    <tr className="text-xs font-medium text-[#77747f]">
                      <th className="px-6 py-3">Event</th>
                      <th className="px-6 py-3">Administrator</th>
                      <th className="px-6 py-3">Target</th>
                      <th className="px-6 py-3">Date</th>
                      <th className="px-6 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0eef0]">
                    {logs.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getActionClass(log.action)}`}
                          >
                            {formatAction(log.action)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <p className="text-sm font-medium">{log.actorName}</p>
                          <p className="mt-1 text-xs text-[#77747f]">
                            {log.actorEmail}
                          </p>
                          <span
                            className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${getRoleClass(log.actorRole)}`}
                          >
                            {ROLE_LABELS[log.actorRole]}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <p className="text-sm font-medium">
                            {log.targetLabel || log.targetId || "—"}
                          </p>
                          <p className="mt-1 text-xs text-[#77747f]">
                            {log.targetType}
                          </p>
                        </td>
                        <td className="px-6 py-4 text-sm text-[#77747f]">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="text-sm font-medium text-[#6858c4] hover:underline"
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#f0eef0] md:hidden">
                {logs.map((log) => (
                  <article key={log.id} className="space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getActionClass(log.action)}`}
                      >
                        {formatAction(log.action)}
                      </span>
                      <span className="text-xs text-[#77747f]">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-medium">{log.actorName}</p>
                      <p className="mt-1 text-xs text-[#77747f]">
                        {log.actorEmail} · {ROLE_LABELS[log.actorRole]}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {log.targetLabel || log.targetId || "—"}
                        </p>
                        <p className="mt-1 text-xs text-[#77747f]">
                          {log.targetType}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="shrink-0 text-sm font-medium text-[#6858c4] hover:underline"
                      >
                        Details
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          {!loading && !listError && pagination.totalPages > 0 && (
            <div className="flex flex-col justify-between gap-3 border-t border-[#f0eef0] px-5 py-4 sm:flex-row sm:items-center sm:px-6">
              <p className="text-xs text-[#77747f]">
                Showing {(page - 1) * pagination.limit + 1}–
                {Math.min(page * pagination.limit, pagination.total)} of{" "}
                {pagination.total.toLocaleString("en-IN")} events
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                  className="rounded-lg border border-[#eae8e4] px-3 py-2 text-xs font-medium text-[#55515f] hover:bg-[#faf9f6] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="px-2 text-xs tabular-nums text-[#77747f]">
                  Page {page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((current) => current + 1)}
                  className="rounded-lg border border-[#eae8e4] px-3 py-2 text-xs font-medium text-[#55515f] hover:bg-[#faf9f6] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>

        <footer className="mt-6 flex flex-col gap-1 text-xs text-[#96919c] sm:flex-row sm:items-center sm:justify-between">
          <p>Brainstorm Space Administration</p>
          <p>Read-only audit history</p>
        </footer>
      </div>

      {selectedLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#211d2b]/45 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedLog(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-detail-title"
            className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#eae8e4] bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-[#7565d8]">
                  AUDIT EVENT
                </p>
                <h2
                  id="audit-detail-title"
                  className="mt-2 text-xl font-semibold"
                >
                  {formatAction(selectedLog.action)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Close details"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#eae8e4] text-lg text-[#77747f] hover:bg-[#faf9f6]"
              >
                ×
              </button>
            </div>

            <dl className="mt-6 space-y-4">
              <div>
                <dt className="text-xs font-medium text-[#96919c]">
                  Administrator
                </dt>
                <dd className="mt-1 text-sm font-medium">
                  {selectedLog.actorName}
                </dd>
                <dd className="text-xs text-[#77747f]">
                  {selectedLog.actorEmail} ·{" "}
                  {ROLE_LABELS[selectedLog.actorRole]}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#96919c]">Target</dt>
                <dd className="mt-1 text-sm font-medium">
                  {selectedLog.targetLabel || "Unspecified"}
                </dd>
                <dd className="text-xs text-[#77747f]">
                  {selectedLog.targetType}
                  {selectedLog.targetId ? ` · ${selectedLog.targetId}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#96919c]">
                  Timestamp
                </dt>
                <dd className="mt-1 text-sm">
                  {formatDateTime(selectedLog.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#96919c]">
                  Event details
                </dt>
                <dd className="mt-2 rounded-xl bg-[#faf9f6] p-4 text-xs leading-6 text-[#625e69]">
                  {formatMetadata(selectedLog.metadata)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#96919c]">Event ID</dt>
                <dd className="mt-1 break-all font-mono text-xs text-[#77747f]">
                  {selectedLog.id}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}
    </main>
  );
}
