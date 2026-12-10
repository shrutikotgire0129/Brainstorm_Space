"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type MembershipStatus = "ACTIVE" | "INACTIVE";
type AccountStatus = "ACTIVE" | "SUSPENDED";
type DepartmentRole = "HEAD" | "MEMBER";

type DepartmentMembership = {
  id: string;
  name: string;
  slug: string;
  role: DepartmentRole;
  status: MembershipStatus;
};

type Person = {
  id: string;
  name: string;
  email: string;
  accountStatus: AccountStatus;
  membershipStatus: MembershipStatus;
  accountCreatedAt: string;
  joinedAt: string;
  departments: DepartmentMembership[];
};

type DepartmentDistribution = {
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  totalMembers: number;
  activeMembers: number;
  inactiveMembers: number;
  heads: number;
  members: number;
};

type PeopleOverview = {
  organization: {
    id: string;
    name: string;
  };
  summary: {
    totalMembers: number;
    activeMembers: number;
    inactiveMembers: number;
    activeAccounts: number;
    suspendedAccounts: number;
    departmentCount: number;
  };
  departmentDistribution: DepartmentDistribution[];
  members: Person[];
};

type PeopleApiResponse = {
  success?: boolean;
  message?: string;
  error?: string;
  data?: PeopleOverview;
};

type PeopleDashboardProps = {
  slug: string;
  isHead: boolean;
};

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function statusLabel(value: string): string {
  return value === "ACTIVE"
    ? "Active"
    : value === "INACTIVE"
      ? "Inactive"
      : "Suspended";
}

async function fetchPeopleOverview(url: string): Promise<PeopleOverview> {
  const response = await fetch(url, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
  });

  const result = (await response
    .json()
    .catch(() => null)) as PeopleApiResponse | null;

  if (!response.ok || !result?.success || !result.data) {
    throw new Error(
      result?.message ||
        result?.error ||
        `Unable to load People data. Request failed with status ${response.status}.`,
    );
  }

  return result.data;
}

export default function PeopleDashboard({
  slug,
  isHead,
}: PeopleDashboardProps) {
  const baseUrl = `/api/management/departments/${encodeURIComponent(slug)}/people-overview`;
  const lifecycleRef = useRef(0);

  useEffect(() => {
    lifecycleRef.current += 1;
    const lifecycleVersion = lifecycleRef.current;

    return () => {
      if (lifecycleRef.current === lifecycleVersion) {
        lifecycleRef.current += 1;
      }
    };
  }, [baseUrl]);

  const [overview, setOverview] = useState<PeopleOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");

  const loadOverview = useCallback(async () => {
    const lifecycleVersion = lifecycleRef.current;

    setLoading(true);
    setLoadError("");

    try {
      const data = await fetchPeopleOverview(baseUrl);

      if (lifecycleRef.current !== lifecycleVersion) return;

      setOverview(data);
    } catch (error) {
      if (lifecycleRef.current !== lifecycleVersion) return;

      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load the organization people directory.",
      );
    } finally {
      if (lifecycleRef.current === lifecycleVersion) {
        setLoading(false);
      }
    }
  }, [baseUrl]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialOverview() {
      try {
        const data = await fetchPeopleOverview(baseUrl);

        if (!cancelled) {
          setOverview(data);
          setLoadError("");
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Unable to load the organization people directory.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadInitialOverview();

    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  const filteredMembers = useMemo(() => {
    const members = overview?.members ?? [];
    const query = search.trim().toLowerCase();

    if (!query) return members;

    return members.filter((person) => {
      const departmentText = person.departments
        .map((department) => `${department.name} ${department.role}`)
        .join(" ");

      return (
        person.name.toLowerCase().includes(query) ||
        person.email.toLowerCase().includes(query) ||
        person.accountStatus.toLowerCase().includes(query) ||
        person.membershipStatus.toLowerCase().includes(query) ||
        departmentText.toLowerCase().includes(query)
      );
    });
  }, [overview, search]);

  const summary = overview?.summary;

  return (
    <div className="people-dashboard">
      <section className="management-workspace-section people-overview-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">PEOPLE OVERVIEW</span>
            <h2>Organization workforce</h2>
            <p>
              Organization-wide membership and account information for{" "}
              {overview?.organization.name ?? "your organization"}.
            </p>
          </div>

          <button
            type="button"
            className="people-refresh-button"
            onClick={() => void loadOverview()}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh data"}
          </button>
        </div>

        <div className="people-access-note">
          <span className="people-access-note-mark" aria-hidden="true">
            i
          </span>
          <p>
            You have {isHead ? "People Head" : "People Member"} access. This
            dashboard is read-only for all department roles.
          </p>
        </div>

        {loadError && (
          <div
            className="management-notice management-notice-error"
            role="alert"
          >
            <div>
              <strong>People data could not be loaded</strong>
              <p>{loadError}</p>
            </div>
            <button
              type="button"
              className="people-retry-button"
              onClick={() => void loadOverview()}
              disabled={loading}
            >
              Retry
            </button>
          </div>
        )}

        <div className="people-metric-grid">
          <article className="people-metric-card">
            <span>TOTAL MEMBERSHIPS</span>
            <strong>{loading ? "—" : (summary?.totalMembers ?? 0)}</strong>
            <small>All organization memberships</small>
          </article>

          <article className="people-metric-card people-metric-positive">
            <span>ACTIVE MEMBERSHIPS</span>
            <strong>{loading ? "—" : (summary?.activeMembers ?? 0)}</strong>
            <small>Currently active memberships</small>
          </article>

          <article className="people-metric-card people-metric-muted">
            <span>INACTIVE MEMBERSHIPS</span>
            <strong>{loading ? "—" : (summary?.inactiveMembers ?? 0)}</strong>
            <small>Inactive organization memberships</small>
          </article>

          <article className="people-metric-card people-metric-positive">
            <span>ACTIVE ACCOUNTS</span>
            <strong>{loading ? "—" : (summary?.activeAccounts ?? 0)}</strong>
            <small>User accounts marked active</small>
          </article>

          <article className="people-metric-card people-metric-warning">
            <span>SUSPENDED ACCOUNTS</span>
            <strong>{loading ? "—" : (summary?.suspendedAccounts ?? 0)}</strong>
            <small>User accounts marked suspended</small>
          </article>

          <article className="people-metric-card">
            <span>DEPARTMENTS</span>
            <strong>{loading ? "—" : (summary?.departmentCount ?? 0)}</strong>
            <small>Departments in this organization</small>
          </article>
        </div>
      </section>

      <section className="management-workspace-section people-distribution-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">TEAM STRUCTURE</span>
            <h2>Department distribution</h2>
            <p>
              Membership distribution and role composition across the
              organization.
            </p>
          </div>

          <span className="management-count">
            {loading
              ? "Loading"
              : `${overview?.departmentDistribution.length ?? 0} departments`}
          </span>
        </div>

        {loading ? (
          <div className="people-loading-state">
            Loading department distribution...
          </div>
        ) : overview && overview.departmentDistribution.length > 0 ? (
          <div className="people-table-wrap">
            <table className="people-data-table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Total</th>
                  <th>Active</th>
                  <th>Inactive</th>
                  <th>Heads</th>
                  <th>Members</th>
                </tr>
              </thead>
              <tbody>
                {overview.departmentDistribution.map((department) => (
                  <tr key={department.departmentId}>
                    <td className="people-table-primary">
                      {department.departmentName}
                    </td>
                    <td>{department.totalMembers}</td>
                    <td>{department.activeMembers}</td>
                    <td>{department.inactiveMembers}</td>
                    <td>{department.heads}</td>
                    <td>{department.members}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>No department distribution available</h3>
            <p>Department membership information will appear here.</p>
          </div>
        )}
      </section>

      <section className="management-workspace-section people-directory-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">ORGANIZATION DIRECTORY</span>
            <h2>People directory</h2>
            <p>
              Organization members, account status, and department memberships.
            </p>
          </div>

          <span className="management-count">
            {loading
              ? "Loading"
              : `${filteredMembers.length} of ${overview?.members.length ?? 0} people`}
          </span>
        </div>

        <label className="people-search-field">
          <span className="people-search-icon" aria-hidden="true">
            Search
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, department, or status..."
            aria-label="Search organization directory"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear directory search"
            >
              Clear
            </button>
          )}
        </label>

        {loading ? (
          <div className="people-loading-state">
            Loading organization directory...
          </div>
        ) : filteredMembers.length > 0 ? (
          <div className="people-directory-list">
            {filteredMembers.map((person) => (
              <article className="people-directory-card" key={person.id}>
                <div className="people-directory-person">
                  <div className="people-avatar" aria-hidden="true">
                    {getInitials(person.name) || "?"}
                  </div>

                  <div className="people-directory-identity">
                    <strong>{person.name}</strong>
                    <a href={`mailto:${person.email}`}>{person.email}</a>
                    <span>Joined {formatDate(person.joinedAt)}</span>
                  </div>
                </div>

                <div className="people-directory-statuses">
                  <span
                    className={`people-status-pill people-status-${person.accountStatus.toLowerCase()}`}
                  >
                    Account: {statusLabel(person.accountStatus)}
                  </span>
                  <span
                    className={`people-status-pill people-status-${person.membershipStatus.toLowerCase()}`}
                  >
                    Membership: {statusLabel(person.membershipStatus)}
                  </span>
                </div>

                <div className="people-directory-departments">
                  <span className="people-directory-label">DEPARTMENTS</span>
                  {person.departments.length > 0 ? (
                    <div className="people-department-tags">
                      {person.departments.map((department) => (
                        <span
                          className="people-department-tag"
                          key={department.id}
                        >
                          <span className="people-department-name">
                            {department.name}
                          </span>
                          <small className="people-department-role">
                            {department.role}
                          </small>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="people-no-departments">
                      No department memberships
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>
              {search ? "No matching people found" : "No organization members"}
            </h3>
            <p>
              {search
                ? "Try a different name, email address, department, or status."
                : "Organization directory entries will appear here when memberships are available."}
            </p>
          </div>
        )}
      </section>

      <div className="people-directory-footnote">
        Account creation dates and organization membership dates are shown
        separately. Inactive memberships remain visible for directory
        transparency.
      </div>
    </div>
  );
}
