"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Role = "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type DashboardData = {
  generatedAt: string;
  periodStart: string;
  metrics: {
    totalUsers: number;
    newUsers: number;
    totalAdministrators: number;
    totalRooms: number;
    newRooms: number;
    activeSessions: number;
  };
  roleDistribution: {
    role: Role;
    count: number;
  }[];
  recentRegistrations: {
    id: string;
    name: string;
    email: string;
    role: Role;
    createdAt: string;
  }[];
};

type ApiResponse<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type DashboardState = {
  user: AdminUser | null;
  dashboard: DashboardData | null;
  loading: boolean;
  error: string;
};

const ROLE_LABELS: Record<Role, string> = {
  USER: "User",
  SUPER_ADMIN: "Super Admin",
  OPS_ADMIN: "Operations Admin",
  PEOPLE_ADMIN: "People Admin",
};

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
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

export default function AdminDashboardPage() {
  const [state, setState] = useState<DashboardState>({
    user: null,
    dashboard: null,
    loading: true,
    error: "",
  });

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      try {
        const [adminResponse, dashboardResponse] = await Promise.all([
          fetch("/api/admin/me", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
          }),
          fetch("/api/admin/dashboard", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
          }),
        ]);

        const [adminResult, dashboardResult] = await Promise.all([
          adminResponse.json() as Promise<
            ApiResponse<{
              user: AdminUser;
            }>
          >,
          dashboardResponse.json() as Promise<ApiResponse<DashboardData>>,
        ]);

        if (!adminResponse.ok) {
          throw new Error(
            adminResult.message || "Unable to verify administrator access.",
          );
        }

        if (!dashboardResponse.ok || !dashboardResult.data) {
          throw new Error(
            dashboardResult.message || "Unable to load dashboard metrics.",
          );
        }

        if (!adminResult.data?.user) {
          throw new Error("Administrator information is unavailable.");
        }

        if (active) {
          setState({
            user: adminResult.data.user,
            dashboard: dashboardResult.data,
            loading: false,
            error: "",
          });
        }
      } catch (error) {
        if (active) {
          setState({
            user: null,
            dashboard: null,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "Something went wrong while loading the dashboard.",
          });
        }
      }
    }

    void loadDashboard();

    return () => {
      active = false;
    };
  }, []);

  if (state.loading) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-8">
        <div className="mx-auto max-w-7xl">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-stone-200" />
          <div className="mt-3 h-4 w-72 max-w-full animate-pulse rounded bg-stone-200" />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-32 animate-pulse rounded-2xl border border-stone-200 bg-white"
              />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (state.error || !state.user || !state.dashboard) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf9f6] px-5 py-12">
        <section className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-violet-100 text-xl font-semibold text-[#7565d8]">
            !
          </div>

          <h1 className="mt-5 text-xl font-semibold text-[#25242b]">
            Admin dashboard unavailable
          </h1>

          <p className="mt-2 text-sm leading-6 text-[#77747f]" role="alert">
            {state.error || "You do not have access to this page."}
          </p>

          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#7565d8] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#5c4cc0]"
            >
              Try again
            </button>

            <Link
              href="/"
              className="rounded-xl border border-stone-200 px-5 py-2.5 text-sm font-medium text-[#55515f] transition hover:bg-stone-50"
            >
              Back to home
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const { metrics, roleDistribution, recentRegistrations, generatedAt } =
    state.dashboard;

  const totalRoleCount = roleDistribution.reduce(
    (total, item) => total + item.count,
    0,
  );

  const metricCards = [
    {
      label: "Total users",
      value: metrics.totalUsers,
      detail: `+${formatNumber(metrics.newUsers)} in the last 7 days`,
      marker: "U",
    },
    {
      label: "Administrators",
      value: metrics.totalAdministrators,
      detail: "Across all admin roles",
      marker: "A",
    },
    {
      label: "Total boards",
      value: metrics.totalRooms,
      detail: `+${formatNumber(metrics.newRooms)} in the last 7 days`,
      marker: "B",
    },
    {
      label: "Active sessions",
      value: metrics.activeSessions,
      detail: "Valid, unrevoked sessions",
      marker: "S",
    },
  ];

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

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium">{state.user.name}</p>
              <p className="text-xs text-[#77747f]">
                {ROLE_LABELS[state.user.role]}
              </p>
            </div>

            <div
              title={state.user.name}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#eeeafb] text-sm font-semibold text-[#624fc4]"
            >
              {getInitials(state.user.name)}
            </div>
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
              Dashboard
            </h1>
            <p className="mt-2 text-sm text-[#77747f]">
              Overview of your Brainstorm Space workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[#eae8e4] bg-white px-3 py-1.5 text-xs font-medium text-[#625e69]">
              Last 7 days
            </span>
            {(state.user.role === "SUPER_ADMIN" ||
              state.user.role === "OPS_ADMIN") && (
              <Link
                href="/admin/rooms"
                className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
              >
                Manage rooms
              </Link>
            )}

            {state.dashboard && (
              <Link
                href="/admin/audit"
                className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
              >
                Audit logs
              </Link>
            )}

            <Link
              href="/"
              className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
            >
              Back to workspace
            </Link>
          </div>
        </section>

        <section
          aria-label="Workspace metrics"
          className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {metricCards.map((metric) => (
            <article
              key={metric.label}
              className="rounded-2xl border border-[#eae8e4] bg-white p-5 shadow-[0_2px_10px_rgba(37,36,43,0.025)]"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-[#77747f]">
                  {metric.label}
                </p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f0edfc] text-sm font-semibold text-[#7565d8]">
                  {metric.marker}
                </span>
              </div>

              <p className="mt-5 text-3xl font-semibold tracking-tight tabular-nums">
                {formatNumber(metric.value)}
              </p>

              <p className="mt-1.5 text-xs text-[#77747f]">{metric.detail}</p>
            </article>
          ))}
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <article className="rounded-2xl border border-[#eae8e4] bg-white p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">User distribution</h2>
                <p className="mt-1 text-xs text-[#77747f]">
                  Registered accounts by role
                </p>
              </div>
              <span className="rounded-lg bg-[#f5f3fc] px-2.5 py-1 text-xs font-medium text-[#6858c4]">
                {formatNumber(totalRoleCount)} users
              </span>
            </div>

            <div className="mt-7 space-y-5">
              {(
                ["USER", "SUPER_ADMIN", "OPS_ADMIN", "PEOPLE_ADMIN"] as Role[]
              ).map((role) => {
                const count =
                  roleDistribution.find((item) => item.role === role)?.count ??
                  0;

                const percentage =
                  metrics.totalUsers > 0
                    ? (count / metrics.totalUsers) * 100
                    : 0;

                return (
                  <div key={role}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-[#514d59]">
                        {ROLE_LABELS[role]}
                      </span>
                      <span className="text-sm tabular-nums text-[#77747f]">
                        {formatNumber(count)}
                      </span>
                    </div>

                    <div className="h-2.5 overflow-hidden rounded-full bg-[#f0eef3]">
                      <div
                        className="h-full rounded-full bg-[#8979df] transition-all"
                        style={{
                          width: `${Math.min(percentage, 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="rounded-2xl border border-[#eae8e4] bg-white p-5 sm:p-6">
            <div>
              <h2 className="text-base font-semibold">Workspace overview</h2>
              <p className="mt-1 text-xs text-[#77747f]">
                Recent platform activity
              </p>
            </div>

            <div className="mt-6 divide-y divide-[#f0eef0]">
              <div className="flex items-center justify-between gap-4 py-4 first:pt-0">
                <div>
                  <p className="text-sm font-medium">New registrations</p>
                  <p className="mt-1 text-xs text-[#77747f]">
                    Accounts created in the last 7 days
                  </p>
                </div>
                <p className="text-xl font-semibold tabular-nums">
                  {formatNumber(metrics.newUsers)}
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-sm font-medium">New boards</p>
                  <p className="mt-1 text-xs text-[#77747f]">
                    Boards created in the last 7 days
                  </p>
                </div>
                <p className="text-xl font-semibold tabular-nums">
                  {formatNumber(metrics.newRooms)}
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 py-4 last:pb-0">
                <div>
                  <p className="text-sm font-medium">Active sessions</p>
                  <p className="mt-1 text-xs text-[#77747f]">
                    Unrevoked sessions that have not expired
                  </p>
                </div>
                <p className="text-xl font-semibold tabular-nums">
                  {formatNumber(metrics.activeSessions)}
                </p>
              </div>
            </div>
          </article>
        </section>

        <section className="mt-6 overflow-hidden rounded-2xl border border-[#eae8e4] bg-white">
          <div className="flex flex-col justify-between gap-2 border-b border-[#f0eef0] px-5 py-5 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 className="text-base font-semibold">Recent registrations</h2>
              <p className="mt-1 text-xs text-[#77747f]">
                The latest 5 accounts created on the platform
              </p>
            </div>

            <span className="text-xs text-[#77747f]">
              {recentRegistrations.length}{" "}
              {recentRegistrations.length === 1 ? "account" : "accounts"}
            </span>
          </div>

          {recentRegistrations.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-[#77747f]">
              No registrations found.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left">
                  <thead className="bg-[#faf9f6]">
                    <tr className="text-xs font-medium text-[#77747f]">
                      <th className="px-6 py-3">Account</th>
                      <th className="px-6 py-3">Role</th>
                      <th className="px-6 py-3">Registered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0eef0]">
                    {recentRegistrations.map((registration) => (
                      <tr key={registration.id}>
                        <td className="px-6 py-4">
                          <p className="text-sm font-medium">
                            {registration.name}
                          </p>
                          <p className="mt-1 text-xs text-[#77747f]">
                            {registration.email}
                          </p>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getRoleClass(registration.role)}`}
                          >
                            {ROLE_LABELS[registration.role]}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-[#77747f]">
                          {formatDate(registration.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#f0eef0] sm:hidden">
                {recentRegistrations.map((registration) => (
                  <div
                    key={registration.id}
                    className="flex items-start gap-3 px-5 py-4"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eeeafb] text-xs font-semibold text-[#624fc4]">
                      {getInitials(registration.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {registration.name}
                      </p>
                      <p className="mt-1 truncate text-xs text-[#77747f]">
                        {registration.email}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${getRoleClass(registration.role)}`}
                        >
                          {ROLE_LABELS[registration.role]}
                        </span>
                        <span className="text-[11px] text-[#77747f]">
                          {formatDate(registration.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        <footer className="mt-6 flex flex-col gap-1 text-xs text-[#96919c] sm:flex-row sm:items-center sm:justify-between">
          <p>Brainstorm Space Administration</p>
          <p>Metrics generated {formatDateTime(generatedAt)}</p>
        </footer>
      </div>
    </main>
  );
}
