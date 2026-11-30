"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Role = "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
type Permission =
  | "dashboard:read"
  | "users:read"
  | "users:manage"
  | "rooms:read"
  | "rooms:manage"
  | "audit:read";

type AdminAccess = {
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
  };
  permissions: Permission[];
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

type ShareSettings = {
  id?: string;
  permission: "VIEWER" | "EDITOR";
  accessMode: "INSTANT" | "APPROVAL";
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt?: string;
  accessRequests?: AccessRequest[];
};

type AccessRequest = {
  id: string;
  participantName: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
};

type Invitation = {
  id: string;
  permission: "VIEWER" | "EDITOR";
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  _count: {
    guestAccesses: number;
  };
};

type GuestAccess = {
  id: string;
  participantName: string;
  permission: "VIEWER" | "EDITOR";
  sourceShareSettingsId: string | null;
  sourceInviteId: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type AdminRoom = {
  id: string;
  name: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  ownerType: "TOKEN_BASED";
  shareSettings: ShareSettings | null;
  _count: {
    invitations: number;
    guestAccesses: number;
  };
};

type RoomDetails = AdminRoom & {
  invitations: Invitation[];
  guestAccesses: GuestAccess[];
};

type ApiResponse<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type RoomListData = {
  rooms: AdminRoom[];
  pagination: Pagination;
};

type DialogAction = "revoke" | "delete";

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

function formatExpiry(value: string | null) {
  return value ? formatDateTime(value) : "No expiry";
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function getStatusClass(active: boolean) {
  return active
    ? "bg-emerald-100 text-emerald-800"
    : "bg-stone-100 text-stone-600";
}

function isRecordActive(revokedAt: string | null, expiresAt: string | null) {
  return (
    revokedAt === null &&
    (expiresAt === null || new Date(expiresAt).getTime() > Date.now())
  );
}

export default function AdminRoomsPage() {
  const [access, setAccess] = useState<AdminAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [accessError, setAccessError] = useState("");

  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [sharingFilter, setSharingFilter] = useState("ALL");
  const [accessModeFilter, setAccessModeFilter] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");

  const [selectedRoom, setSelectedRoom] = useState<RoomDetails | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [dialogAction, setDialogAction] = useState<DialogAction | null>(null);
  const [mutationLoading, setMutationLoading] = useState(false);

  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const canManageRooms = access?.permissions.includes("rooms:manage") ?? false;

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

        if (active) setAccess(result.data);
      } catch (error) {
        if (active) {
          setAccessError(
            getErrorMessage(error, "Unable to verify administrator access."),
          );
        }
      } finally {
        if (active) setAccessLoading(false);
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

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setListError("");

    const params = new URLSearchParams({
      page: String(page),
      limit: "20",
      sharing: sharingFilter,
    });

    if (appliedSearch) params.set("search", appliedSearch);
    if (accessModeFilter) params.set("accessMode", accessModeFilter);

    try {
      const response = await fetch(`/api/admin/rooms?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = (await response.json()) as ApiResponse<RoomListData>;

      if (!response.ok || !result.data) {
        throw new Error(result.message || "Unable to load rooms.");
      }

      setRooms(result.data.rooms);
      setPagination(result.data.pagination);
    } catch (error) {
      setRooms([]);
      setListError(getErrorMessage(error, "Unable to load rooms."));
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, sharingFilter, accessModeFilter]);

  useEffect(() => {
    if (!access?.permissions.includes("rooms:read")) return;

    let active = true;

    queueMicrotask(() => {
      if (active) void loadRooms();
    });

    return () => {
      active = false;
    };
  }, [access, loadRooms]);

  async function openRoomDetails(roomId: string) {
    setSelectedRoom(null);
    setDetailError("");
    setDetailLoading(true);
    setDialogAction(null);

    try {
      const response = await fetch(
        `/api/admin/rooms/${encodeURIComponent(roomId)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );

      const result = (await response.json()) as ApiResponse<{
        room: RoomDetails;
      }>;

      if (!response.ok || !result.data?.room) {
        throw new Error(result.message || "Unable to load room details.");
      }

      setSelectedRoom(result.data.room);
    } catch (error) {
      setDetailError(getErrorMessage(error, "Unable to load room details."));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    if (mutationLoading) return;

    setSelectedRoom(null);
    setDetailError("");
    setDialogAction(null);
  }

  async function confirmRoomAction() {
    if (!selectedRoom || !dialogAction || !canManageRooms) return;

    const roomId = selectedRoom.id;
    const action = dialogAction;

    setMutationLoading(true);
    setNotice(null);

    try {
      const endpoint =
        action === "revoke"
          ? `/api/admin/rooms/${encodeURIComponent(roomId)}/revoke-access`
          : `/api/admin/rooms/${encodeURIComponent(roomId)}`;

      const response = await fetch(endpoint, {
        method: action === "revoke" ? "POST" : "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = (await response.json()) as ApiResponse<{
        revoked?: {
          shareSettings: number;
          invitations: number;
          guestAccesses: number;
          rejectedRequests: number;
        };
      }>;

      if (!response.ok) {
        throw new Error(
          result.message ||
            (action === "revoke"
              ? "Unable to revoke room access."
              : "Unable to delete this room."),
        );
      }

      setDialogAction(null);

      if (action === "delete") {
        setSelectedRoom(null);
        setNotice({
          type: "success",
          message: result.message || "Room permanently deleted.",
        });
      } else {
        setNotice({
          type: "success",
          message: result.message || "Room access revoked successfully.",
        });

        await openRoomDetails(roomId);
      }

      await loadRooms();
    } catch (error) {
      setNotice({
        type: "error",
        message: getErrorMessage(error, "Unable to complete the room action."),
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

  if (!access.permissions.includes("rooms:read")) {
    return (
      <main className="min-h-screen bg-[#faf9f6] px-5 py-12">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#eae8e4] bg-white p-6">
          <h1 className="text-lg font-semibold text-[#25242b]">
            Insufficient permissions
          </h1>
          <p className="mt-2 text-sm text-[#77747f]">
            Your administrator role does not have permission to view rooms.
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

  const shareActive = selectedRoom?.shareSettings
    ? isRecordActive(
        selectedRoom.shareSettings.revokedAt,
        selectedRoom.shareSettings.expiresAt,
      )
    : false;

  return (
    <main className="min-h-screen bg-[#faf9f6] px-4 py-7 text-[#25242b] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 border-b border-[#eae8e4] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              href="/admin"
              className="text-xs font-medium text-[#7565d8] transition hover:text-[#5c4cc0]"
            >
              ← Admin dashboard
            </Link>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">
              Board management
            </h1>
            <p className="mt-2 text-sm text-[#77747f]">
              Inspect rooms, sharing configuration, and guest access.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[#eae8e4] bg-white px-3 py-1.5 text-xs font-medium text-[#625e69]">
              {access.user.role.replaceAll("_", " ")}
            </span>
            <Link
              href="/"
              className="rounded-xl border border-[#eae8e4] bg-white px-4 py-2.5 text-sm font-medium text-[#55515f] transition hover:border-[#c9c1ee] hover:text-[#624fc4]"
            >
              Back to workspace
            </Link>
          </div>
        </header>

        {notice && (
          <div
            role="status"
            aria-live="polite"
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
              aria-label="Dismiss notification"
              className="shrink-0 font-semibold"
            >
              ×
            </button>
          </div>
        )}

        <section className="mt-7 rounded-2xl border border-[#eae8e4] bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <label className="min-w-0 flex-1">
              <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                Search rooms
              </span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by room name or room ID..."
                className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-[#aaa5af] focus:border-[#7565d8] focus:ring-2 focus:ring-[#7565d8]/15"
              />
            </label>

            <label className="w-full lg:w-48">
              <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                Sharing configuration
              </span>
              <select
                value={sharingFilter}
                onChange={(event) => {
                  setSharingFilter(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#7565d8]"
              >
                <option value="ALL">All rooms</option>
                <option value="CONFIGURED">Sharing configured</option>
                <option value="NOT_CONFIGURED">No sharing settings</option>
              </select>
            </label>

            <label className="w-full lg:w-44">
              <span className="mb-1.5 block text-xs font-medium text-[#77747f]">
                Access mode
              </span>
              <select
                value={accessModeFilter}
                onChange={(event) => {
                  setAccessModeFilter(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-[#e5e2e8] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#7565d8]"
              >
                <option value="">All modes</option>
                <option value="INSTANT">Instant access</option>
                <option value="APPROVAL">Approval required</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => void loadRooms()}
              disabled={loading}
              className="rounded-xl border border-[#e5e2e8] px-4 py-3 text-sm font-medium text-[#625e69] transition hover:bg-[#faf9f6] disabled:opacity-50"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </section>

        <section className="mt-5 overflow-hidden rounded-2xl border border-[#eae8e4] bg-white">
          <div className="flex flex-col justify-between gap-2 border-b border-[#f0eef0] px-5 py-5 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 className="text-base font-semibold">Rooms</h2>
              <p className="mt-1 text-xs text-[#77747f]">
                Search results and room access configuration
              </p>
            </div>
            <span className="text-xs text-[#77747f]">
              {pagination.total.toLocaleString("en-IN")} total rooms
            </span>
          </div>

          {loading ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 5 }).map((_, index) => (
                <div
                  key={index}
                  className="h-16 animate-pulse rounded-xl bg-[#f4f2f0]"
                />
              ))}
            </div>
          ) : listError ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm text-red-700" role="alert">
                {listError}
              </p>
              <button
                type="button"
                onClick={() => void loadRooms()}
                className="mt-4 rounded-xl bg-[#7565d8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#5c4cc0]"
              >
                Try again
              </button>
            </div>
          ) : rooms.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <p className="text-sm font-medium">No rooms found</p>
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
                      <th className="px-6 py-3">Room</th>
                      <th className="px-6 py-3">Sharing</th>
                      <th className="px-6 py-3">Invitations</th>
                      <th className="px-6 py-3">Guest access</th>
                      <th className="px-6 py-3">Last updated</th>
                      <th className="px-6 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0eef0]">
                    {rooms.map((room) => {
                      const active = room.shareSettings
                        ? isRecordActive(
                            room.shareSettings.revokedAt,
                            room.shareSettings.expiresAt,
                          )
                        : false;

                      return (
                        <tr key={room.id} className="hover:bg-[#fcfbfa]">
                          <td className="max-w-xs px-6 py-4">
                            <p className="truncate text-sm font-medium">
                              {room.name}
                            </p>
                            <p className="mt-1 truncate font-mono text-[11px] text-[#96919c]">
                              {room.id}
                            </p>
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${getStatusClass(active)}`}
                            >
                              {!room.shareSettings
                                ? "Not configured"
                                : active
                                  ? "Active"
                                  : "Inactive"}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm tabular-nums">
                            {room._count.invitations}
                          </td>
                          <td className="px-6 py-4 text-sm tabular-nums">
                            {room._count.guestAccesses}
                          </td>
                          <td className="px-6 py-4 text-xs text-[#77747f]">
                            {formatDate(room.updatedAt)}
                          </td>
                          <td className="px-6 py-4">
                            <button
                              type="button"
                              onClick={() => void openRoomDetails(room.id)}
                              className="rounded-lg border border-[#dcd5f5] px-3 py-2 text-xs font-medium text-[#624fc4] transition hover:bg-[#f7f5ff]"
                            >
                              View details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#f0eef0] md:hidden">
                {rooms.map((room) => {
                  const active = room.shareSettings
                    ? isRecordActive(
                        room.shareSettings.revokedAt,
                        room.shareSettings.expiresAt,
                      )
                    : false;

                  return (
                    <article key={room.id} className="space-y-3 px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {room.name}
                          </p>
                          <p className="mt-1 break-all font-mono text-[10px] text-[#96919c]">
                            {room.id}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${getStatusClass(active)}`}
                        >
                          {!room.shareSettings
                            ? "Not configured"
                            : active
                              ? "Active"
                              : "Inactive"}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#77747f]">
                        <span>Invitations: {room._count.invitations}</span>
                        <span>Guests: {room._count.guestAccesses}</span>
                        <span>Updated {formatDate(room.updatedAt)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openRoomDetails(room.id)}
                        className="w-full rounded-xl border border-[#dcd5f5] px-3 py-2.5 text-xs font-medium text-[#624fc4] hover:bg-[#f7f5ff]"
                      >
                        View room details
                      </button>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <div className="flex flex-col gap-3 border-t border-[#f0eef0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs text-[#77747f]">
              Showing {firstResult}–{lastResult} of {pagination.total}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#625e69] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <span className="min-w-20 text-center text-xs tabular-nums text-[#77747f]">
                Page {pagination.page} of {Math.max(1, pagination.totalPages)}
              </span>
              <button
                type="button"
                disabled={page >= pagination.totalPages || loading}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-[#e5e2e8] px-3 py-2 text-xs font-medium text-[#625e69] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        <footer className="mt-6 flex flex-col gap-1 text-xs text-[#96919c] sm:flex-row sm:items-center sm:justify-between">
          <p>Brainstorm Space Administration</p>
          <p>
            Room ownership is token-based and is not linked to user accounts.
          </p>
        </footer>
      </div>

      {(detailLoading || detailError || selectedRoom) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-black/50 p-3 sm:p-5">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-detail-title"
            className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="relative block w-full border-b border-[#f0eef0] bg-white px-5 py-4 sm:px-6">
              <div className="min-w-0 pr-12">
                <p className="text-xs font-semibold tracking-wide text-[#7565d8]">
                  ROOM DETAILS
                </p>
                <h2
                  id="room-detail-title"
                  className="mt-1 truncate text-lg font-semibold"
                >
                  {selectedRoom?.name || "Room details"}
                </h2>
              </div>

              <button
                type="button"
                disabled={mutationLoading}
                onClick={closeDetails}
                aria-label="Close room details"
                className="absolute right-5 top-4 flex h-9 w-9 items-center justify-center rounded-lg text-xl text-[#77747f] transition hover:bg-[#f5f3f1] hover:text-[#25242b] disabled:opacity-40 sm:right-6"
              >
                {"\u00D7"}
              </button>
            </div>

            {detailLoading ? (
              <div className="space-y-3 p-6">
                <div className="h-16 animate-pulse rounded-xl bg-[#f4f2f0]" />
                <div className="h-32 animate-pulse rounded-xl bg-[#f4f2f0]" />
              </div>
            ) : detailError ? (
              <div className="p-6">
                <p role="alert" className="text-sm text-red-700">
                  {detailError}
                </p>
              </div>
            ) : selectedRoom ? (
              <div className="space-y-6 p-5 sm:p-6">
                <section className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Room ID</p>
                    <p className="mt-2 break-all font-mono text-xs font-medium">
                      {selectedRoom.id}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Board revision</p>
                    <p className="mt-2 text-sm font-semibold tabular-nums">
                      {selectedRoom.revision}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Created</p>
                    <p className="mt-2 text-sm font-medium">
                      {formatDateTime(selectedRoom.createdAt)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#eae8e4] p-4">
                    <p className="text-xs text-[#77747f]">Last updated</p>
                    <p className="mt-2 text-sm font-medium">
                      {formatDateTime(selectedRoom.updatedAt)}
                    </p>
                  </div>
                </section>

                <section className="rounded-xl border border-[#eae8e4] p-4">
                  <h3 className="text-sm font-semibold">Ownership</h3>
                  <p className="mt-2 text-sm text-[#514d59]">
                    Token-based owner — not linked to an account.
                  </p>
                  <p className="mt-1 text-xs text-[#77747f]">
                    The original owner credential is not exposed to
                    administrators.
                  </p>
                </section>

                <section>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Share settings</h3>
                      <p className="mt-1 text-xs text-[#77747f]">
                        Public sharing configuration
                      </p>
                    </div>
                    {selectedRoom.shareSettings && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${getStatusClass(shareActive)}`}
                      >
                        {shareActive ? "Active" : "Inactive"}
                      </span>
                    )}
                  </div>

                  {!selectedRoom.shareSettings ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#e5e2e8] px-4 py-7 text-center text-xs text-[#77747f]">
                      No share settings configured.
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-[#eae8e4] p-3">
                        <p className="text-xs text-[#77747f]">Permission</p>
                        <p className="mt-1 text-sm font-medium">
                          {selectedRoom.shareSettings.permission}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#eae8e4] p-3">
                        <p className="text-xs text-[#77747f]">Access mode</p>
                        <p className="mt-1 text-sm font-medium">
                          {selectedRoom.shareSettings.accessMode === "INSTANT"
                            ? "Instant access"
                            : "Approval required"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#eae8e4] p-3">
                        <p className="text-xs text-[#77747f]">Expires</p>
                        <p className="mt-1 text-sm font-medium">
                          {formatExpiry(selectedRoom.shareSettings.expiresAt)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#eae8e4] p-3">
                        <p className="text-xs text-[#77747f]">Created</p>
                        <p className="mt-1 text-sm font-medium">
                          {formatDateTime(selectedRoom.shareSettings.createdAt)}
                        </p>
                      </div>
                      {selectedRoom.shareSettings.revokedAt && (
                        <div className="rounded-xl border border-red-100 bg-red-50 p-3 sm:col-span-2">
                          <p className="text-xs text-red-700">Revoked</p>
                          <p className="mt-1 text-sm font-medium text-red-800">
                            {formatDateTime(
                              selectedRoom.shareSettings.revokedAt,
                            )}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <section>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Invitations</h3>
                      <p className="mt-1 text-xs text-[#77747f]">
                        Latest 50 invitation records
                      </p>
                    </div>
                    <span className="text-xs text-[#77747f]">
                      {selectedRoom.invitations.length} shown /{" "}
                      {selectedRoom._count.invitations} total
                    </span>
                  </div>

                  {selectedRoom.invitations.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#e5e2e8] px-4 py-7 text-center text-xs text-[#77747f]">
                      No invitations found.
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {selectedRoom.invitations.map((invitation) => {
                        const active = isRecordActive(
                          invitation.revokedAt,
                          invitation.expiresAt,
                        );

                        return (
                          <div
                            key={invitation.id}
                            className="rounded-xl border border-[#eae8e4] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium">
                                {invitation.permission}
                              </span>
                              <span
                                className={`rounded-full px-2 py-1 text-[10px] font-medium ${getStatusClass(active)}`}
                              >
                                {active ? "Active" : "Inactive"}
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#77747f]">
                              <span>
                                Created {formatDate(invitation.createdAt)}
                              </span>
                              <span>
                                Expires {formatExpiry(invitation.expiresAt)}
                              </span>
                              <span>
                                Guest accesses:{" "}
                                {invitation._count.guestAccesses}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Access requests</h3>
                      <p className="mt-1 text-xs text-[#77747f]">
                        Latest 50 requests
                      </p>
                    </div>
                    <span className="text-xs text-[#77747f]">
                      {selectedRoom.shareSettings?.accessRequests?.length ?? 0}{" "}
                      shown
                    </span>
                  </div>

                  {!selectedRoom.shareSettings?.accessRequests?.length ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#e5e2e8] px-4 py-7 text-center text-xs text-[#77747f]">
                      No access requests found.
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {selectedRoom.shareSettings.accessRequests.map(
                        (request) => (
                          <div
                            key={request.id}
                            className="rounded-xl border border-[#eae8e4] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-medium">
                                {request.participantName}
                              </p>
                              <span className="rounded-full bg-[#f0eef3] px-2 py-1 text-[10px] font-medium text-[#625e69]">
                                {request.status}
                              </span>
                            </div>
                            <p className="mt-2 text-xs text-[#77747f]">
                              Requested {formatDateTime(request.createdAt)}
                            </p>
                            {request.reviewedAt && (
                              <p className="mt-1 text-xs text-[#77747f]">
                                Reviewed {formatDateTime(request.reviewedAt)}
                              </p>
                            )}
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </section>

                <section>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Guest access</h3>
                      <p className="mt-1 text-xs text-[#77747f]">
                        Latest 100 guest access records
                      </p>
                    </div>
                    <span className="text-xs text-[#77747f]">
                      {selectedRoom.guestAccesses.length} shown /{" "}
                      {selectedRoom._count.guestAccesses} total
                    </span>
                  </div>

                  {selectedRoom.guestAccesses.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#e5e2e8] px-4 py-7 text-center text-xs text-[#77747f]">
                      No guest access records found.
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {selectedRoom.guestAccesses.map((guest) => {
                        const active = isRecordActive(
                          guest.revokedAt,
                          guest.expiresAt,
                        );

                        return (
                          <div
                            key={guest.id}
                            className="rounded-xl border border-[#eae8e4] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-medium">
                                {guest.participantName}
                              </p>
                              <span
                                className={`rounded-full px-2 py-1 text-[10px] font-medium ${getStatusClass(active)}`}
                              >
                                {active ? "Active" : "Inactive"}
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#77747f]">
                              <span>{guest.permission}</span>
                              <span>Created {formatDate(guest.createdAt)}</span>
                              <span>
                                Expires {formatExpiry(guest.expiresAt)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {canManageRooms && (
                  <section className="rounded-xl border border-[#eae8e4] p-4">
                    <h3 className="text-sm font-semibold">
                      Moderation actions
                    </h3>
                    <p className="mt-1 text-xs text-[#77747f]">
                      These actions affect sharing and guest access. They do not
                      change the original owner&apos;s credential.
                    </p>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => setDialogAction("revoke")}
                        className="rounded-xl border border-amber-200 px-4 py-2.5 text-sm font-medium text-amber-800 transition hover:bg-amber-50"
                      >
                        Revoke all sharing access
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialogAction("delete")}
                        className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-700 transition hover:bg-red-50"
                      >
                        Delete room permanently
                      </button>
                    </div>
                  </section>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}

      {dialogAction && selectedRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-action-title"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <h2 id="room-action-title" className="text-base font-semibold">
              {dialogAction === "revoke"
                ? "Revoke room sharing access?"
                : "Permanently delete this room?"}
            </h2>

            <p className="mt-2 text-sm leading-6 text-[#77747f]">
              {dialogAction === "revoke"
                ? "This revokes the active share link, invitations, and guest access for this room. Pending access requests will be rejected. The original owner will retain token-based access."
                : "This permanently deletes the room, its board data, sharing settings, invitations, access requests, and guest access records. This action cannot be undone."}
            </p>

            <div className="mt-4 rounded-xl bg-[#faf9f6] p-3">
              <p className="text-xs text-[#77747f]">Room</p>
              <p className="mt-1 break-all text-sm font-medium">
                {selectedRoom.name}
              </p>
              <p className="mt-1 break-all font-mono text-[10px] text-[#96919c]">
                {selectedRoom.id}
              </p>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={mutationLoading}
                onClick={() => setDialogAction(null)}
                className="rounded-xl border border-[#e5e2e8] px-4 py-2.5 text-sm font-medium text-[#77747f] transition hover:bg-[#faf9f6] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutationLoading}
                onClick={() => void confirmRoomAction()}
                className={`rounded-xl px-4 py-2.5 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  dialogAction === "delete"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-[#7565d8] hover:bg-[#5c4cc0]"
                }`}
              >
                {mutationLoading
                  ? "Processing..."
                  : dialogAction === "delete"
                    ? "Delete permanently"
                    : "Confirm revocation"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
