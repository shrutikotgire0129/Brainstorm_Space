"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Department = {
  membershipId: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  role: "HEAD" | "MEMBER";
};

type ManagementData = {
  user: {
    id: string;
    name: string;
    email: string;
    role: "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
  };
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  departments: Department[];
};

type ApiResponse = {
  success?: boolean;
  message?: string;
  data?: ManagementData;
};

type PageState =
  | { status: "loading" }
  | { status: "ready"; data: ManagementData }
  | { status: "unauthenticated"; message: string }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string };

const departmentDescriptions: Record<string, string> = {
  technology:
    "Technology, engineering, infrastructure, and product development.",
  operations: "Operational processes, coordination, and execution.",
  people: "People operations, team development, and organizational culture.",
  design: "Design direction, user experience, and visual systems.",
  marketing: "Brand strategy, communications, and marketing initiatives.",
};

const departmentInitials: Record<string, string> = {
  technology: "TE",
  operations: "OP",
  people: "PE",
  design: "DE",
  marketing: "MA",
};

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export default function ManagementPage() {
  const [pageState, setPageState] = useState<PageState>({
    status: "loading",
  });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadManagementAccess() {
      try {
        const response = await fetch("/api/management/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Accept: "application/json",
          },
          signal: controller.signal,
        });

        const payload = (await response.json()) as ApiResponse;

        if (response.status === 401) {
          setPageState({
            status: "unauthenticated",
            message:
              payload.message ||
              "Please sign in to access the management portal.",
          });
          return;
        }

        if (response.status === 403) {
          setPageState({
            status: "forbidden",
            message:
              payload.message ||
              "Internal management access has not been enabled for this account.",
          });
          return;
        }

        if (!response.ok || !payload.success || !payload.data) {
          throw new Error(
            payload.message || "Unable to load management information.",
          );
        }

        setPageState({
          status: "ready",
          data: payload.data,
        });
      } catch (error) {
        if (controller.signal.aborted) return;

        setPageState({
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Something went wrong while loading the management portal.",
        });
      }
    }

    void loadManagementAccess();

    return () => controller.abort();
  }, [retryCount]);

  function retryLoading() {
    setPageState({ status: "loading" });
    setRetryCount((current) => current + 1);
  }

  if (pageState.status === "loading") {
    return (
      <main className="management-page">
        <div className="management-loading">
          <div className="management-spinner" />
          <p>Loading your management workspace...</p>
        </div>
      </main>
    );
  }

  if (pageState.status === "unauthenticated") {
    return (
      <AccessMessage
        eyebrow="SIGN-IN REQUIRED"
        title="Your workspace is waiting."
        description={pageState.message}
        primaryLabel="Go to sign in"
        primaryHref="/account"
      />
    );
  }

  if (pageState.status === "forbidden") {
    return (
      <AccessMessage
        eyebrow="ACCESS RESTRICTED"
        title="Management access is not enabled."
        description={pageState.message + " If you expected access, contact your organization administrator."}
        primaryLabel="Back to workspace"
        primaryHref="/"
      />
    );
  }

  if (pageState.status === "error") {
    return (
      <main className="management-page">
        <div className="management-message-card">
          <div className="management-message-icon management-message-icon-error">
            !
          </div>
          <span className="management-eyebrow">CONNECTION ISSUE</span>
          <h1>We couldn&apos;t load your workspace.</h1>
          <p>{pageState.message}</p>
          <button
            type="button"
            className="management-primary-button"
            onClick={retryLoading}
          >
            Try again
          </button>
          <Link href="/" className="management-secondary-link">
            Return to workspace
          </Link>
        </div>
      </main>
    );
  }

  const { user, organization, departments } = pageState.data;

  return (
    <main className="management-page">
      <header className="management-header">
        <Link
          href="/"
          className="management-brand"
          aria-label="Brainstorm Space home"
        >
          <span className="management-brand-mark">B</span>
          <span>
            Brainstorm <span className="management-brand-accent">Space</span>
          </span>
        </Link>

        <nav className="management-header-nav" aria-label="Main navigation">
          <span className="management-portal-label">INTERNAL MANAGEMENT</span>
          <Link href="/account" className="management-account-link">
            Account
          </Link>
        </nav>
      </header>

      <div className="management-container">
        <section className="management-welcome">
          <div>
            <div className="management-eyebrow">
              <span className="management-eyebrow-dot" />
              INTERNAL WORKSPACE
            </div>
            <h1>
              Welcome back, <span>{user.name.split(" ")[0]}.</span>
            </h1>
            <p>
              Your organization&apos;s management workspace and department
              access, in one place.
            </p>
          </div>

          <div className="management-user-card">
            <div className="management-user-avatar">
              {getInitials(user.name)}
            </div>
            <div className="management-user-details">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
          </div>
        </section>

        <section className="management-organization-card">
          <div className="management-organization-icon">B</div>
          <div className="management-organization-details">
            <span>YOUR ORGANIZATION</span>
            <h2>{organization.name}</h2>
          </div>
          <div className="management-access-indicator">
            <span />
            Active membership
          </div>
        </section>

        <section className="management-section">
          <div className="management-section-heading">
            <div>
              <span className="management-eyebrow">YOUR ACCESS</span>
              <h2>Departments</h2>
              <p>
                You can access the departments listed below based on your
                assigned membership.
              </p>
            </div>
            <span className="management-count">
              {departments.length}{" "}
              {departments.length === 1 ? "department" : "departments"}
            </span>
          </div>

          {departments.length > 0 ? (
            <div className="management-department-grid">
              {departments.map((department) => (
                <article
                  key={department.membershipId}
                  className="management-department-card"
                >
                  <div className="management-department-card-top">
                    <div className="management-department-icon">
                      {departmentInitials[department.departmentSlug] ||
                        department.departmentName.slice(0, 2).toUpperCase()}
                    </div>
                    <span
                      className={
                        department.role === "HEAD"
                          ? "management-role management-role-head"
                          : "management-role management-role-member"
                      }
                    >
                      {department.role === "HEAD"
                        ? "Department Head"
                        : "Member"}
                    </span>
                  </div>

                  <h3>{department.departmentName}</h3>
                  <p>
                    {departmentDescriptions[department.departmentSlug] ||
                      `Your assigned ${department.departmentName} department workspace.`}
                  </p>

                  <div className="management-department-card-footer">
                    <span>Access enabled</span>
                    <span className="management-access-check">✓</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="management-empty-state">
              <div className="management-empty-icon">◇</div>
              <h3>No department memberships yet</h3>
              <p>
                Your organization membership is active, but no department has
                been assigned to your account. Contact an administrator to
                arrange department access.
              </p>
            </div>
          )}
        </section>

        <section className="management-notice">
          <div className="management-notice-icon">i</div>
          <div>
            <strong>Access is department-specific</strong>
            <p>
              Your department membership determines what you can access in this
              portal. It does not grant access to private whiteboards or other
              departments.
            </p>
          </div>
        </section>

        <footer className="management-footer">
          <span>Brainstorm Space · Internal Management</span>
          <Link href="/">Back to collaborative workspace</Link>
        </footer>
      </div>
    </main>
  );
}

function AccessMessage({
  eyebrow,
  title,
  description,
  primaryLabel,
  primaryHref,
}: {
  eyebrow: string;
  title: string;
  description: string;
  primaryLabel: string;
  primaryHref: string;
}) {
  return (
    <main className="management-page">
      <header className="management-header">
        <Link href="/" className="management-brand">
          <span className="management-brand-mark">B</span>
          <span>
            Brainstorm <span className="management-brand-accent">Space</span>
          </span>
        </Link>
        <Link href="/" className="management-account-link">
          Back to home
        </Link>
      </header>

      <div className="management-message-wrapper">
        <div className="management-message-card">
          <div className="management-message-icon">◇</div>
          <span className="management-eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{description}</p>
          <Link href={primaryHref} className="management-primary-button">
            {primaryLabel}
          </Link>
          <Link href="/" className="management-secondary-link">
            Return to Brainstorm Space
          </Link>
        </div>
      </div>
    </main>
  );
}
