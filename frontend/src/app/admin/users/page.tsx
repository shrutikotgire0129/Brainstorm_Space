"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Role = "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
type UserStatus = "ACTIVE" | "SUSPENDED";
type Permission =
  | "dashboard:read"
  | "users:read"
  | "users:manage"
  | "rooms:read"
  | "rooms:manage"
  | "audit:read";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
};

type UserSession = {
  id: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
};

type UserDetails = AdminUser & {
  sessions: UserSession[];
  sessionCount: number;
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

type UserListData = {
  users: AdminUser[];
  pagination: Pagination;
};

type AdminAccess = {
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
  };
  permissions: Permission[];
};

type MutationState = {
  type: "role" | "status";
  value: Role | UserStatus;
};

const ROLE_LABELS: Record<Role, string> = {
  USER: "User",
  SUPER_ADMIN: "Super Admin",
  OPS_ADMIN: "Operations Admin",
  PEOPLE_ADMIN: "People Admin",
};

const STATUS_LABELS: Record<UserStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
};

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

function getStatusClass(status: UserStatus) {
  return status === "ACTIVE"
    ? "bg-emerald-100 text-emerald-800"
    : "bg-red-100 text-red-800";
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function AdminUsersPage() {
  const [access, setAccess] = useState<AdminAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [accessError, setAccessError] = useState("");

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");

  const [selectedUser, setSelectedUser] = useState<UserDetails | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [mutation, setMutation] = useState<MutationState | null>(null);
  const [mutationLoading, setMutationLoading] = useState(false);

  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const canManageUsers = access?.permissions.includes("users:manage") ?? false;

  const isSuperAdmin = access?.user.role === "SUPER_ADMIN";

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

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setListError("");

    const params = new URLSearchParams({
      page: String(page),
      limit: "20",
    });

    if (appliedSearch) params.set("search", appliedSearch);
    if (roleFilter) params.set("role", roleFilter);
    if (statusFilter) params.set("status", statusFilter);

    try {
      const response = await fetch(`/api/admin/users?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = (await response.json()) as ApiResponse<UserListData>;

      if (!response.ok || !result.data) {
        throw new Error(result.message || "Unable to load users.");
      }

      setUsers(result.data.users);
      setPagination(result.data.pagination);
    } catch (error) {
      setUsers([]);
      setListError(getErrorMessage(error, "Unable to load users."));
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, roleFilter, statusFilter]);

  useEffect(() => {
    if (!access || !access.permissions.includes("users:read")) {
      return;
    }

    let active = true;

    queueMicrotask(() => {
      if (active) {
        void loadUsers();
      }
    });

    return () => {
      active = false;
    };
  }, [access, loadUsers]);

  async function openUserDetails(userId: string) {
    setSelectedUser(null);
    setDetailError("");
    setDetailLoading(true);

    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(userId)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );

      const result = (await response.json()) as ApiResponse<UserDetails>;

      if (!response.ok || !result.data) {
        throw new Error(result.message || "Unable to load user details.");
      }

      setSelectedUser(result.data);
    } catch (error) {
      setDetailError(getErrorMessage(error, "Unable to load user details."));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    if (mutationLoading) return;

    setSelectedUser(null);
    setDetailError("");
    setMutation(null);
  }

  function startMutation(type: "role" | "status") {
    if (!selectedUser || !canManageUsers) return;

    if (selectedUser.role === "SUPER_ADMIN" && !isSuperAdmin) {
      return;
    }

    if (type === "role") {
      setMutation({
        type,
        value: selectedUser.role,
      });
    } else {
      setMutation({
        type,
        value: selectedUser.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
      });
    }
  }

  async function confirmMutation() {
    if (!selectedUser || !mutation || !canManageUsers) return;

    if (
      mutation.type === "status" &&
      mutation.value === "SUSPENDED" &&
      selectedUser.id === access?.user.id
    ) {
      setNotice({
        type: "error",
        message: "You cannot suspend your own account.",
      });
      return;
    }

    const endpoint =
      mutation.type === "role"
        ? `/api/admin/users/${encodeURIComponent(selectedUser.id)}/role`
        : `/api/admin/users/${encodeURIComponent(selectedUser.id)}/status`;

    setMutationLoading(true);
    setNotice(null);

    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          [mutation.type]: mutation.value,
        }),
      });

      const result = (await response.json()) as ApiResponse<{
        user: AdminUser;
      }>;

      if (!response.ok || !result.data?.user) {
        throw new Error(result.message || "Unable to update this account.");
      }

      const updatedUser = result.data.user;

      setSelectedUser((current) =>
        current
          ? {
              ...current,
              ...updatedUser,
            }
          : current,
      );

      setMutation(null);

      setNotice({
        type: "success",
        message:
          result.message ||
          (mutation.type === "role"
            ? "User role updated successfully."
            : "Account status updated successfully."),
      });

      await loadUsers();

      // Refresh details so the session history reflects revoked sessions.
      await openUserDetails(updatedUser.id);
    } catch (error) {
      setNotice({
        type: "error",
        message: getErrorMessage(error, "Unable to update this account."),
      });
    } finally {
      setMutationLoading(false);
    }
  }

  if (accessLoading) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-12">
        <div className="mx-auto max-w-7xl text-sm text-[#77747f]">
          Verifying administrator access...
        </div>
      </main>
    );
  }

  if (accessError || !access) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-12">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#eae8e4] bg-white p-6">
          <h1 className="text-lg font-semibold text-[#25242b]">
            Administrator access required
          </h1>
          <p className="mt-2 text-sm text-[#77747f]">
            {accessError || "Your administrator session could not be verified."}
          </p>
          <Link
            href="/account"
            className="mt-5 inline-flex rounded-xl bg-[#7565d8] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#5c4cc0]"
          >
            Return to account
          </Link>
        </div>
      </main>
    );
  }

  if (!access.permissions.includes("users:read")) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-12">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#eae8e4] bg-white p-6">
          <h1 className="text-lg font-semibold text-[#25242b]">
            Insufficient permissions
          </h1>
          <p className="mt-2 text-sm text-[#77747f]">
            Your administrator role does not have permission to view user
            accounts.
          </p>
          <Link
            href="/admin"
            className="mt-5 inline-flex rounded-xl bg-[#7565d8] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#5c4cc0]"
          >
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  const firstResult =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastResult = Math.min(
    pagination.page * pagination.limit,
    pagination.total,
  );

  const mutationTargetIsSuperAdmin = selectedUser?.role === "SUPER_ADMIN";

  const canManageSelectedUser =
    canManageUsers &&
    selectedUser !== null &&
    (!mutationTargetIsSuperAdmin || isSuperAdmin);

  return (
    <main className="min-h-screen bg-[#faf9f6] px-4 py-7 text-[#25242b] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 border-b border-[#eae8e4] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              href="/admin"
              className="text-xs font-medium text-[#7565d8] transition hover:text-[#5c4cc0]"
            >
              ← Administration dashboard
            </Link>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight">
              User management
            </h1>
            <p className="mt-1 text-sm text-[#77747f]">
              Manage platform accounts, administrator roles, and account access.
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-[#eae8e4] bg-white px-4 py-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#eeeafb] text-xs font-semibold text-[#624fc4]">
              {getInitials(access.user.name)}
            </div>
            <div className="min-w-0">
              <p className="max-w-48 truncate text-sm font-medium">
                {access.user.name}
              </p>
              <p className="text-xs text-[#77747f]">
                {ROLE_LABELS[access.user.role]}
              </p>
            </div>
          </div>
        </header>

        {notice && (
          <div
            role="status"
            className={`mt-5 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            <p>{notice.message}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="shrink-0 font-medium"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#eae8e4] bg-white p-5">
            <p className="text-xs font-medium text-[#77747f]">Total accounts</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {pagination.total.toLocaleString("en-IN")}
            </p>
            <p className="mt-1 text-xs text-[#96919c]">
              Matching current filters
            </p>
          </div>

          <div className="rounded-2xl border border-[#eae8e4] bg-white p-5">
            <p className="text-xs font-medium text-[#77747f]">Current page</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {pagination.totalPages === 0 ? 0 : pagination.page}
              <span className="ml-1 text-base font-normal text-[#96919c]">
                / {pagination.totalPages}
              </span>
            </p>
            <p className="mt-1 text-xs text-[#96919c]">
              {pagination.limit} accounts per page
            </p>
          </div>

          <div className="rounded-2xl border border-[#eae8e4] bg-white p-5">
            <p className="text-xs font-medium text-[#77747f]">Your access</p>
            <p className="mt-2 text-2xl font-semibold">
              {canManageUsers ? "Manage" : "Read only"}
            </p>
            <p className="mt-1 text-xs text-[#96919c]">
              {canManageUsers
                ? "You can update account roles and status"
                : "You can view account information"}
            </p>
          </div>
        </section>

        <section className="mt-6 overflow-hidden rounded-2xl border border-[#eae8e4] bg-white">
          <div className="border-b border-[#f0eef0] px-5 py-5 sm:px-6">
            <div>
              <h2 className="text-base font-semibold">Platform accounts</h2>
              <p className="mt-1 text-xs text-[#77747f]">
                Search accounts and filter by administrator role or account
                status.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                  Search accounts
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name or email address"
                  className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-2.5 text-sm outline-none transition placeholder:text-[#aaa5b0] focus:border-[#7565d8] focus:ring-2 focus:ring-[#7565d8]/15"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                  Role
                </span>
                <select
                  value={roleFilter}
                  onChange={(event) => {
                    setRoleFilter(event.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-[#7565d8] focus:ring-2 focus:ring-[#7565d8]/15"
                >
                  <option value="">All roles</option>
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                  Account status
                </span>
                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-[#7565d8] focus:ring-2 focus:ring-[#7565d8]/15"
                >
                  <option value="">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </label>
            </div>
          </div>

          {listError && (
            <div className="m-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {listError}
              <button
                type="button"
                onClick={() => void loadUsers()}
                className="ml-2 font-semibold underline"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="px-5 py-16 text-center text-sm text-[#77747f]">
              Loading user accounts...
            </div>
          ) : users.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <p className="text-sm font-medium text-[#25242b]">
                No accounts found
              </p>
              <p className="mt-1 text-xs text-[#77747f]">
                Try changing your search or filters.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left">
                  <thead className="bg-[#faf9f6]">
                    <tr className="text-xs font-medium text-[#77747f]">
                      <th className="px-6 py-3">Account</th>
                      <th className="px-6 py-3">Role</th>
                      <th className="px-6 py-3">Status</th>
                      <th className="px-6 py-3">Registered</th>
                      <th className="px-6 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0eef0]">
                    {users.map((user) => (
                      <tr
                        key={user.id}
                        className="transition hover:bg-[#fcfbfa]"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eeeafb] text-xs font-semibold text-[#624fc4]">
                              {getInitials(user.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="max-w-64 truncate text-sm font-medium">
                                {user.name}
                              </p>
                              <p className="mt-1 max-w-64 truncate text-xs text-[#77747f]">
                                {user.email}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getRoleClass(user.role)}`}
                          >
                            {ROLE_LABELS[user.role]}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getStatusClass(user.status)}`}
                          >
                            {STATUS_LABELS[user.status]}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-[#77747f]">
                          {formatDate(user.createdAt)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => void openUserDetails(user.id)}
                            className="rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#624fc4] transition hover:border-[#7565d8] hover:bg-[#f7f5ff]"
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
                {users.map((user) => (
                  <article key={user.id} className="px-5 py-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eeeafb] text-xs font-semibold text-[#624fc4]">
                        {getInitials(user.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {user.name}
                        </p>
                        <p className="mt-1 truncate text-xs text-[#77747f]">
                          {user.email}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${getRoleClass(user.role)}`}
                          >
                            {ROLE_LABELS[user.role]}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${getStatusClass(user.status)}`}
                          >
                            {STATUS_LABELS[user.status]}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-[#96919c]">
                          Registered {formatDate(user.createdAt)}
                        </p>
                        <button
                          type="button"
                          onClick={() => void openUserDetails(user.id)}
                          className="mt-3 rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#624fc4] transition hover:border-[#7565d8] hover:bg-[#f7f5ff]"
                        >
                          View details
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          <div className="flex flex-col gap-3 border-t border-[#f0eef0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs text-[#77747f]">
              Showing {firstResult}–{lastResult} of {pagination.total} accounts
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#624fc4] transition hover:bg-[#f7f5ff] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <span className="min-w-16 text-center text-xs text-[#77747f]">
                Page {pagination.totalPages === 0 ? 0 : pagination.page} of{" "}
                {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= pagination.totalPages || loading}
                onClick={() =>
                  setPage((current) =>
                    Math.min(pagination.totalPages, current + 1),
                  )
                }
                className="rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#624fc4] transition hover:bg-[#f7f5ff] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        <footer className="mt-6 flex flex-col gap-1 text-xs text-[#96919c] sm:flex-row sm:items-center sm:justify-between">
          <p>Brainstorm Space Administration</p>
          <p>Signed in as {access.user.email}</p>
        </footer>
      </div>

      {(detailLoading || selectedUser || detailError) && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDetails();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-detail-title"
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#f0eef0] px-5 py-4 sm:px-6">
              <div>
                <h2 id="user-detail-title" className="text-base font-semibold">
                  User details
                </h2>
                <p className="mt-1 text-xs text-[#77747f]">
                  Account information and session activity
                </p>
              </div>
              <button
                type="button"
                onClick={closeDetails}
                disabled={mutationLoading}
                aria-label="Close user details"
                className="rounded-lg px-3 py-2 text-xl text-[#77747f] transition hover:bg-[#f5f3f6] disabled:opacity-40"
              >
                ×
              </button>
            </div>

            {detailLoading ? (
              <div className="px-5 py-16 text-center text-sm text-[#77747f]">
                Loading account details...
              </div>
            ) : detailError ? (
              <div className="p-6">
                <p className="text-sm text-red-700">{detailError}</p>
              </div>
            ) : selectedUser ? (
              <div className="space-y-6 p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#eeeafb] text-sm font-semibold text-[#624fc4]">
                    {getInitials(selectedUser.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words text-base font-semibold">
                      {selectedUser.name}
                    </h3>
                    <p className="mt-1 break-all text-sm text-[#77747f]">
                      {selectedUser.email}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${getRoleClass(selectedUser.role)}`}
                      >
                        {ROLE_LABELS[selectedUser.role]}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${getStatusClass(selectedUser.status)}`}
                      >
                        {STATUS_LABELS[selectedUser.status]}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Account created</p>
                    <p className="mt-2 text-sm font-medium">
                      {formatDateTime(selectedUser.createdAt)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Total sessions</p>
                    <p className="mt-2 text-sm font-medium tabular-nums">
                      {selectedUser.sessionCount}
                    </p>
                  </div>
                </div>

                {canManageSelectedUser && (
                  <section className="rounded-xl border border-[#eae8e4] p-4">
                    <h3 className="text-sm font-semibold">Account actions</h3>
                    <p className="mt-1 text-xs text-[#77747f]">
                      Changes are enforced by the administration API.
                    </p>

                    <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => startMutation("role")}
                        className="rounded-xl border border-[#dcd5f5] px-4 py-2.5 text-sm font-medium text-[#624fc4] transition hover:bg-[#f7f5ff]"
                      >
                        Change role
                      </button>

                      {selectedUser.id !== access.user.id && (
                        <button
                          type="button"
                          onClick={() => startMutation("status")}
                          className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                            selectedUser.status === "ACTIVE"
                              ? "border-red-200 text-red-700 hover:bg-red-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          {selectedUser.status === "ACTIVE"
                            ? "Suspend account"
                            : "Reactivate account"}
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {mutationTargetIsSuperAdmin && !isSuperAdmin && (
                  <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800">
                    Only a Super Admin can modify another Super Admin account.
                  </p>
                )}

                <section>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Recent sessions</h3>
                      <p className="mt-1 text-xs text-[#77747f]">
                        Latest 10 sessions recorded for this account
                      </p>
                    </div>
                    <span className="text-xs text-[#77747f]">
                      {selectedUser.sessions.length} shown
                    </span>
                  </div>

                  {selectedUser.sessions.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#e5e2e8] px-4 py-8 text-center text-xs text-[#77747f]">
                      No sessions found for this account.
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {selectedUser.sessions.map((session) => {
                        const sessionActive =
                          !session.revokedAt &&
                          !session.revokedAt &&
                          selectedUser.status === "ACTIVE" &&
                          selectedUser.status === "ACTIVE";

                        return (
                          <div
                            key={session.id}
                            className="rounded-xl border border-[#eae8e4] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                  sessionActive
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-stone-100 text-stone-600"
                                }`}
                              >
                                {sessionActive ? "Active" : "Inactive"}
                              </span>
                              <span className="text-[11px] text-[#96919c]">
                                Created {formatDateTime(session.createdAt)}
                              </span>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                              <p className="text-[#77747f]">
                                Expires:{" "}
                                <span className="text-[#25242b]">
                                  {formatDateTime(session.expiresAt)}
                                </span>
                              </p>
                              <p className="text-[#77747f]">
                                Last seen:{" "}
                                <span className="text-[#25242b]">
                                  {session.lastSeenAt
                                    ? formatDateTime(session.lastSeenAt)
                                    : "Not recorded"}
                                </span>
                              </p>
                              {session.revokedAt && (
                                <p className="text-[#77747f] sm:col-span-2">
                                  Revoked:{" "}
                                  <span className="text-[#25242b]">
                                    {formatDateTime(session.revokedAt)}
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {mutation && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="mutation-title"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <h2 id="mutation-title" className="text-base font-semibold">
              {mutation.type === "role"
                ? "Change user role"
                : mutation.value === "SUSPENDED"
                  ? "Suspend account"
                  : "Reactivate account"}
            </h2>

            <p className="mt-2 text-sm text-[#77747f]">
              {mutation.type === "role"
                ? `Choose a new role for ${selectedUser.name}.`
                : mutation.value === "SUSPENDED"
                  ? `This will revoke all active sessions for ${selectedUser.name}. They will no longer be able to sign in.`
                  : `${selectedUser.name} will be able to sign in again after reactivation.`}
            </p>

            {mutation.type === "role" ? (
              <label className="mt-5 block">
                <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                  New role
                </span>
                <select
                  value={mutation.value}
                  onChange={(event) =>
                    setMutation({
                      type: "role",
                      value: event.target.value as Role,
                    })
                  }
                  className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#7565d8] focus:ring-2 focus:ring-[#7565d8]/15"
                >
                  {Object.entries(ROLE_LABELS)
                    .filter(([role]) => isSuperAdmin || role !== "SUPER_ADMIN")
                    .map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                </select>
                {!isSuperAdmin && (
                  <span className="mt-2 block text-xs text-[#96919c]">
                    Only a Super Admin can assign the Super Admin role.
                  </span>
                )}
              </label>
            ) : (
              <div className="mt-5 rounded-xl bg-[#faf9f6] px-4 py-3">
                <p className="text-xs text-[#77747f]">New account status</p>
                <p className="mt-1 text-sm font-semibold">
                  {STATUS_LABELS[mutation.value as UserStatus]}
                </p>
              </div>
            )}

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={mutationLoading}
                onClick={() => setMutation(null)}
                className="rounded-xl border border-[#e5e2e8] px-4 py-2.5 text-sm font-medium text-[#77747f] transition hover:bg-[#faf9f6] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  mutationLoading ||
                  (mutation.type === "role" &&
                    mutation.value === selectedUser.role) ||
                  (mutation.type === "status" &&
                    mutation.value === selectedUser.status)
                }
                onClick={() => void confirmMutation()}
                className={`rounded-xl px-4 py-2.5 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  mutation.type === "status" && mutation.value === "SUSPENDED"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-[#7565d8] hover:bg-[#5c4cc0]"
                }`}
              >
                {mutationLoading
                  ? "Saving..."
                  : mutation.type === "role"
                    ? "Confirm role change"
                    : mutation.value === "SUSPENDED"
                      ? "Suspend account"
                      : "Reactivate account"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
