"use client";

import Link from "next/link";
import {
  Suspense,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { useParams } from "next/navigation";
import MarketingDashboard from "./MarketingDashboard";
import PeopleDashboard from "./PeopleDashboard";

type Role = "HEAD" | "MEMBER";
type ContentKind = "announcement" | "resource";
type ResourceType = "DOCUMENT" | "LINK" | "GUIDE" | "OTHER";

type ResourceCategory =
  | "LOGO"
  | "TYPOGRAPHY"
  | "COLOR_PALETTE"
  | "ICON"
  | "TEMPLATE"
  | "REFERENCE";

const resourceCategoryLabels: Record<ResourceCategory, string> = {
  LOGO: "Logo",
  TYPOGRAPHY: "Typography",
  COLOR_PALETTE: "Color palette",
  ICON: "Icon",
  TEMPLATE: "Template",
  REFERENCE: "Reference",
};

type Member = {
  id: string;
  name: string;
  role: Role;
};

type Department = {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
  members: Member[];
  currentUserRole: Role;
  organization: { id: string; name: string; slug: string };
};

type Announcement = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; name: string };
};

type Resource = {
  id: string;
  title: string;
  description: string | null;
  url: string;
  type: ResourceType;
  category: ResourceCategory | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; name: string };
};

type DesignReviewStatus = "DRAFT" | "IN_REVIEW" | "COMPLETED";

type DesignReview = {
  id: string;
  title: string;
  designUrl: string;
  status: DesignReviewStatus;
  findings: string;
  recommendations: string;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; name: string } | null;
};

type DesignReviewFormValues = {
  title: string;
  designUrl: string;
  status: DesignReviewStatus;
  findings: string;
  recommendations: string;
};

type DesignReviewEditorState =
  | { mode: "create" | "edit"; item?: DesignReview }
  | { mode: "delete"; item: DesignReview }
  | null;

const emptyDesignReviewForm: DesignReviewFormValues = {
  title: "",
  designUrl: "",
  status: "DRAFT",
  findings: "",
  recommendations: "",
};

type ActivityItem = {
  id: string;
  category: "announcement" | "resource";
  action: "published" | "added" | "updated";
  title: string;
  actor: string;
  occurredAt: string;
  sortTime: number;
};

type ApiResult<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type EditorState =
  | { kind: ContentKind; item?: Announcement | Resource }
  | { kind: "delete"; item: Announcement | Resource }
  | null;

type FormValues = {
  title: string;
  content: string;
  description: string;
  url: string;
  type: ResourceType;
  category: ResourceCategory | "";
};

const descriptions: Record<string, string> = {
  technology:
    "Technology, engineering, infrastructure, and product development.",
  operations:
    "Coordination, process management, and cross-functional execution that keep the organization running smoothly.",
  people: "People operations, team development, and organizational culture.",
  design: "Design direction, user experience, and visual systems.",
  marketing: "Brand strategy, communications, and marketing initiatives.",
};

const initials: Record<string, string> = {
  technology: "TE",
  operations: "OP",
  people: "PE",
  design: "DE",
  marketing: "MA",
};

const emptyForm: FormValues = {
  title: "",
  content: "",
  description: "",
  url: "",
  type: "LINK",
  category: "",
};

function getError(payload: ApiResult<unknown>, fallback: string) {
  return payload.message || fallback;
}

async function request<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const payload = (await response.json()) as ApiResult<T>;

  if (!response.ok || !payload.success) {
    throw new Error(getError(payload, "The request could not be completed."));
  }

  return payload.data as T;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function isAnnouncement(item: Announcement | Resource): item is Announcement {
  return "content" in item;
}

function DepartmentWorkspaceContent() {
  const params = useParams<{ departmentSlug: string }>();
  const slug = params.departmentSlug;

  const [department, setDepartment] = useState<Department | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [designReviews, setDesignReviews] = useState<DesignReview[]>([]);
  const [reviewEditor, setReviewEditor] =
    useState<DesignReviewEditorState>(null);
  const [reviewFormValues, setReviewFormValues] =
    useState<DesignReviewFormValues>(emptyDesignReviewForm);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [editor, setEditor] = useState<EditorState>(null);
  const [formValues, setFormValues] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [toast, setToast] = useState("");

  const baseUrl = `/api/management/departments/${encodeURIComponent(slug)}`;

  const loadWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const departmentData = await request<Department>(baseUrl, "GET");

        const [announcementData, resourceData, reviewData] = await Promise.all([
          request<Announcement[]>(`${baseUrl}/announcements`, "GET"),
          request<Resource[]>(`${baseUrl}/resources`, "GET"),
          departmentData.slug === "design"
            ? request<DesignReview[]>(`${baseUrl}/design-reviews`, "GET")
            : Promise.resolve([] as DesignReview[]),
        ]);

        if (signal?.aborted) return;

        setPageError("");
        setDepartment(departmentData);
        setAnnouncements(announcementData);
        setResources(resourceData);
        setDesignReviews(reviewData);
      } catch (error) {
        if (signal?.aborted) return;

        setPageError(
          error instanceof Error
            ? error.message
            : "Unable to load this department workspace.",
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [baseUrl],
  );

  useEffect(() => {
    const controller = new AbortController();

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadWorkspace(controller.signal);
      }
    });

    return () => controller.abort();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!toast) return;

    const timeout = window.setTimeout(() => setToast(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!editor) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        setEditor(null);
        setDialogError("");
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [editor, saving]);

  useEffect(() => {
    if (!reviewEditor) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !reviewSaving) {
        setReviewEditor(null);
        setReviewError("");
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [reviewEditor, reviewSaving]);

  function openEditor(kind: ContentKind, item?: Announcement | Resource) {
    setDialogError("");

    if (kind === "announcement" && item && isAnnouncement(item)) {
      setFormValues({
        ...emptyForm,
        title: item.title,
        content: item.content,
      });
    } else if (kind === "resource" && item && !isAnnouncement(item)) {
      setFormValues({
        ...emptyForm,
        title: item.title,
        description: item.description ?? "",
        url: item.url,
        type: item.type,
        category: item.category ?? "",
      });
    } else {
      setFormValues(emptyForm);
    }

    setEditor({ kind, item });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || editor.kind === "delete") return;

    setSaving(true);
    setDialogError("");

    const isEditing = Boolean(editor.item);
    const itemId = editor.item?.id;
    const endpoint =
      editor.kind === "announcement" ? "announcements" : "resources";

    const body =
      editor.kind === "announcement"
        ? {
            title: formValues.title.trim(),
            content: formValues.content.trim(),
          }
        : {
            title: formValues.title.trim(),
            description: formValues.description.trim(),
            url: formValues.url.trim(),
            type: formValues.type,
            ...(department?.slug === "design"
              ? { category: formValues.category }
              : {}),
          };

    try {
      await request(
        `${baseUrl}/${endpoint}${itemId ? `/${encodeURIComponent(itemId)}` : ""}`,
        isEditing ? "PATCH" : "POST",
        body,
      );

      setEditor(null);
      setToast(
        `${editor.kind === "announcement" ? "Announcement" : "Resource"} ${isEditing ? "updated" : "published"} successfully.`,
      );
      await loadWorkspace();
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "Unable to save changes.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editor || editor.kind !== "delete") return;

    const item = editor.item;
    const kind: ContentKind = isAnnouncement(item)
      ? "announcement"
      : "resource";

    setSaving(true);
    setDialogError("");

    try {
      await request(
        `${baseUrl}/${kind === "announcement" ? "announcements" : "resources"}/${encodeURIComponent(item.id)}`,
        "DELETE",
      );

      setEditor(null);
      setToast(
        `${kind === "announcement" ? "Announcement" : "Resource"} deleted.`,
      );
      await loadWorkspace();
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "Unable to delete this item.",
      );
    } finally {
      setSaving(false);
    }
  }

  function openDesignReviewEditor(item?: DesignReview) {
    setReviewError("");

    if (item) {
      setReviewFormValues({
        title: item.title,
        designUrl: item.designUrl,
        status: item.status,
        findings: item.findings,
        recommendations: item.recommendations,
      });

      setReviewEditor({ mode: "edit", item });
    } else {
      setReviewFormValues(emptyDesignReviewForm);
      setReviewEditor({ mode: "create" });
    }
  }

  async function handleDesignReviewSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !reviewEditor ||
      reviewEditor.mode === "delete" ||
      department?.slug !== "design"
    ) {
      return;
    }

    setReviewSaving(true);
    setReviewError("");

    const isEditing = reviewEditor.mode === "edit";
    const itemId = reviewEditor.item?.id;

    const body = {
      title: reviewFormValues.title.trim(),
      designUrl: reviewFormValues.designUrl.trim(),
      status: reviewFormValues.status,
      findings: reviewFormValues.findings.trim(),
      recommendations: reviewFormValues.recommendations.trim(),
    };

    try {
      await request(
        `${baseUrl}/design-reviews${
          itemId ? `/${encodeURIComponent(itemId)}` : ""
        }`,
        isEditing ? "PATCH" : "POST",
        body,
      );

      setReviewEditor(null);
      setToast(
        `Design review ${isEditing ? "updated" : "created"} successfully.`,
      );

      await loadWorkspace();
    } catch (error) {
      setReviewError(
        error instanceof Error
          ? error.message
          : "Unable to save the design review.",
      );
    } finally {
      setReviewSaving(false);
    }
  }

  async function handleDesignReviewDelete() {
    if (
      !reviewEditor ||
      reviewEditor.mode !== "delete" ||
      department?.slug !== "design"
    ) {
      return;
    }

    setReviewSaving(true);
    setReviewError("");

    try {
      await request(
        `${baseUrl}/design-reviews/${encodeURIComponent(reviewEditor.item.id)}`,
        "DELETE",
      );

      setReviewEditor(null);
      setToast("Design review deleted successfully.");

      await loadWorkspace();
    } catch (error) {
      setReviewError(
        error instanceof Error
          ? error.message
          : "Unable to delete the design review.",
      );
    } finally {
      setReviewSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="management-page">
        <div className="management-loading">
          <div className="management-spinner" />
          <p>Loading department workspace...</p>
        </div>
      </main>
    );
  }

  if (pageError || !department) {
    return (
      <main className="management-page">
        <header className="management-header">
          <Link href="/management" className="management-brand">
            <span className="management-brand-mark">B</span>
            <span>
              Brainstorm <span className="management-brand-accent">Space</span>
            </span>
          </Link>
        </header>
        <div className="management-message-wrapper">
          <div className="management-message-card">
            <div className="management-message-icon management-message-icon-error">
              !
            </div>
            <span className="management-eyebrow">WORKSPACE UNAVAILABLE</span>
            <h1>We couldn&apos;t open this department.</h1>
            <p>{pageError || "Department information is unavailable."}</p>
            <button
              type="button"
              className="management-primary-button"
              onClick={() => void loadWorkspace()}
            >
              Try again
            </button>
            <Link href="/management" className="management-secondary-link">
              Back to departments
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const isHead = department.currentUserRole === "HEAD";
  const description =
    descriptions[department.slug] ??
    `The ${department.name} department workspace.`;

  const recentActivity: ActivityItem[] = [
    ...announcements.map((item): ActivityItem => {
      const wasUpdated = item.updatedAt !== item.createdAt;
      const occurredAt = wasUpdated ? item.updatedAt : item.createdAt;
      const parsedTime = Date.parse(occurredAt);

      return {
        id: `announcement-${item.id}`,
        category: "announcement",
        action: wasUpdated ? "updated" : "published",
        title: item.title,
        actor: item.createdBy.name,
        occurredAt,
        sortTime: Number.isFinite(parsedTime) ? parsedTime : 0,
      };
    }),
    ...resources.map((item): ActivityItem => {
      const wasUpdated = item.updatedAt !== item.createdAt;
      const occurredAt = wasUpdated ? item.updatedAt : item.createdAt;
      const parsedTime = Date.parse(occurredAt);

      return {
        id: `resource-${item.id}`,
        category: "resource",
        action: wasUpdated ? "updated" : "added",
        title: item.title,
        actor: item.createdBy.name,
        occurredAt,
        sortTime: Number.isFinite(parsedTime) ? parsedTime : 0,
      };
    }),
  ]
    .sort((a, b) => b.sortTime - a.sortTime)
    .slice(0, 5);

  return (
    <main
      className={`management-page management-workspace-page${department.slug === "operations" ? " management-workspace-operations" : ""}${department.slug === "design" ? " management-workspace-design" : ""}${department.slug === "marketing" ? " management-workspace-marketing" : ""}${department.slug === "people" ? " management-workspace-people" : ""}`}
    >
      <header className="management-header">
        <Link href="/" className="management-brand">
          <span className="management-brand-mark">B</span>
          <span>
            Brainstorm <span className="management-brand-accent">Space</span>
          </span>
        </Link>
        <nav className="management-header-nav" aria-label="Main navigation">
          <span className="management-portal-label">INTERNAL MANAGEMENT</span>
          <Link href="/management" className="management-account-link">
            All departments
          </Link>
          <Link href="/account" className="management-account-link">
            Account
          </Link>
        </nav>
      </header>

      <div className="management-container">
        <div className="management-workspace-breadcrumb">
          <Link href="/management">Departments</Link>
          <span aria-hidden="true">/</span>
          <span>{department.name}</span>
        </div>

        <section className="management-workspace-hero">
          <div className="management-workspace-hero-main">
            <div className="management-department-icon management-workspace-icon">
              {initials[department.slug] ??
                department.name.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="management-eyebrow">
                <span className="management-eyebrow-dot" />
                {department.organization.name.toUpperCase()}
              </div>
              <h1>{department.name}</h1>
              <p>{description}</p>
            </div>
          </div>
          <span
            className={
              isHead
                ? "management-role management-role-head"
                : "management-role management-role-member"
            }
          >
            {isHead ? "Department Head" : "Department Member"}
          </span>
        </section>

        <section className="management-workspace-stats">
          <div>
            <span>
              {department.slug === "design"
                ? "DESIGN TEAM"
                : department.slug === "marketing"
                  ? "MARKETING TEAM"
                  : "TEAM MEMBERS"}
            </span>
            <strong>{department.memberCount}</strong>
            <small>Active department members</small>
          </div>

          <div>
            <span>
              {department.slug === "design"
                ? "DESIGN UPDATES"
                : department.slug === "marketing"
                  ? "MARKETING UPDATES"
                  : "ANNOUNCEMENTS"}
            </span>
            <strong>{announcements.length}</strong>
            <small>Updates shared with the team</small>
          </div>

          <div>
            <span>
              {department.slug === "design"
                ? "DESIGN RESOURCES"
                : department.slug === "marketing"
                  ? "MARKETING RESOURCES"
                  : "RESOURCES"}
            </span>
            <strong>{resources.length}</strong>
            <small>Resources available to members</small>
          </div>
        </section>

        {department.slug !== "marketing" && (
          <section className="management-workspace-section management-activity-section">
            <div className="management-workspace-section-heading">
              <div>
                <span className="management-eyebrow">LATEST CHANGES</span>
                <h2>Recent activity</h2>
                <p>Recently published or updated department content.</p>
              </div>
              <span className="management-count">
                {recentActivity.length}{" "}
                {recentActivity.length === 1 ? "event" : "events"}
              </span>
            </div>

            {recentActivity.length > 0 ? (
              <div className="management-activity-list">
                {recentActivity.map((item) => (
                  <article className="management-activity-item" key={item.id}>
                    <div
                      className="management-activity-marker"
                      aria-hidden="true"
                    >
                      {item.category === "announcement" ? "A" : "R"}
                    </div>

                    <div className="management-activity-content">
                      <span className="management-activity-category">
                        {item.category === "announcement"
                          ? "ANNOUNCEMENT"
                          : "RESOURCE"}
                      </span>
                      <p>
                        {item.action === "updated" ? (
                          <>
                            This{" "}
                            {item.category === "announcement"
                              ? "announcement"
                              : "resource"}{" "}
                            was updated. Originally{" "}
                            {item.category === "announcement"
                              ? "published"
                              : "added"}{" "}
                            by <strong>{item.actor}</strong>.
                          </>
                        ) : (
                          <>
                            <strong>{item.actor}</strong> {item.action}{" "}
                            {item.category === "announcement"
                              ? "an announcement"
                              : "a resource"}
                          </>
                        )}
                      </p>
                      <strong className="management-activity-title">
                        {item.title}
                      </strong>
                    </div>

                    <time
                      className="management-activity-date"
                      dateTime={item.occurredAt}
                    >
                      {formatDate(item.occurredAt)}
                    </time>
                  </article>
                ))}
              </div>
            ) : (
              <div className="management-empty-state">
                <h3>No recent activity</h3>
                <p>
                  Published announcements and shared resources will appear here.
                </p>
              </div>
            )}
          </section>
        )}

        {department.slug === "marketing" && (
          <MarketingDashboard
            slug={department.slug}
            isHead={isHead}
            onToast={setToast}
          />
        )}

        {department.slug === "people" && (
          <PeopleDashboard slug={department.slug} isHead={isHead} />
        )}

        <section className="management-workspace-section">
          <div className="management-workspace-section-heading">
            <div>
              <span className="management-eyebrow">THE TEAM</span>
              <h2>Leadership and members</h2>
              <p>People with active access to this department.</p>
            </div>
            <span className="management-count">
              {department.memberCount}{" "}
              {department.memberCount === 1 ? "person" : "people"}
            </span>
          </div>

          {department.members.length > 0 ? (
            <div className="management-member-grid">
              {department.members.map((member) => (
                <article className="management-member-card" key={member.id}>
                  <div className="management-user-avatar">
                    {getInitials(member.name)}
                  </div>
                  <div className="management-member-details">
                    <strong>{member.name}</strong>
                    <span>
                      {member.role === "HEAD"
                        ? "Department Head"
                        : "Department Member"}
                    </span>
                  </div>
                  {member.role === "HEAD" && (
                    <span className="management-role management-role-head">
                      HEAD
                    </span>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="management-empty-state">
              <h3>No active members</h3>
              <p>There are currently no active members in this department.</p>
            </div>
          )}
        </section>

        <section className="management-workspace-section">
          <div className="management-workspace-section-heading">
            <div>
              <span className="management-eyebrow">DEPARTMENT UPDATES</span>
              <h2>Announcements</h2>
              <p>Important updates shared with this department.</p>
            </div>
            {isHead && (
              <button
                type="button"
                className="management-primary-button"
                onClick={() => openEditor("announcement")}
              >
                + New announcement
              </button>
            )}
          </div>

          {announcements.length > 0 ? (
            <div className="management-content-list">
              {announcements.map((announcement) => (
                <article
                  className="management-content-card"
                  key={announcement.id}
                >
                  <div className="management-content-card-heading">
                    <div>
                      <h3>{announcement.title}</h3>
                      <span>
                        By {announcement.createdBy.name} ·{" "}
                        {formatDate(announcement.createdAt)}
                      </span>
                    </div>
                    {isHead && (
                      <div className="management-content-actions">
                        <button
                          type="button"
                          onClick={() =>
                            openEditor("announcement", announcement)
                          }
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="management-danger-text"
                          onClick={() => {
                            setDialogError("");
                            setEditor({
                              kind: "delete",
                              item: announcement,
                            });
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="management-announcement-content">
                    {announcement.content}
                  </p>
                  {announcement.updatedAt !== announcement.createdAt && (
                    <span className="management-updated-label">
                      Updated {formatDate(announcement.updatedAt)}
                    </span>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="management-empty-state">
              <h3>No announcements yet</h3>
              <p>
                {isHead
                  ? "Publish an announcement to share an update with your department."
                  : "Department announcements will appear here when published."}
              </p>
            </div>
          )}
        </section>

        <section className="management-workspace-section">
          <div className="management-workspace-section-heading">
            <div>
              <span className="management-eyebrow">SHARED KNOWLEDGE</span>
              <h2>Department resources</h2>
              <p>Documents, guides, and useful links for your team.</p>
            </div>
            {isHead && (
              <button
                type="button"
                className="management-primary-button"
                onClick={() => openEditor("resource")}
              >
                + Add resource
              </button>
            )}
          </div>

          {resources.length > 0 ? (
            <div className="management-resource-grid">
              {resources.map((resource) => (
                <article className="management-resource-card" key={resource.id}>
                  <div className="management-resource-card-top">
                    <div className="management-resource-card-labels">
                      <span className="management-resource-type">
                        {resource.type}
                      </span>
                      {department.slug === "design" && resource.category && (
                        <span className="management-design-resource-category">
                          {resourceCategoryLabels[resource.category]}
                        </span>
                      )}
                    </div>
                    {isHead && (
                      <div className="management-content-actions">
                        <button
                          type="button"
                          onClick={() => openEditor("resource", resource)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="management-danger-text"
                          onClick={() => {
                            setDialogError("");
                            setEditor({ kind: "delete", item: resource });
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                  <h3>{resource.title}</h3>
                  {resource.description && <p>{resource.description}</p>}
                  <div className="management-resource-footer">
                    <span>Added by {resource.createdBy.name}</span>
                    <a
                      href={resource.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open resource ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="management-empty-state">
              <h3>No resources shared yet</h3>
              <p>
                {isHead
                  ? "Add a document, guide, or useful link for your department."
                  : "Shared department resources will appear here."}
              </p>
            </div>
          )}
        </section>

        {department.slug === "design" && (
          <section className="management-workspace-section management-design-reviews">
            <div className="management-workspace-section-heading">
              <div>
                <span className="management-eyebrow">DESIGN QUALITY</span>
                <h2>UI/UX reviews</h2>
                <p>
                  Record design feedback, usability findings, and actionable
                  recommendations.
                </p>
              </div>

              {isHead && (
                <button
                  type="button"
                  className="management-primary-button"
                  onClick={() => openDesignReviewEditor()}
                >
                  + New review
                </button>
              )}
            </div>

            <div className="management-design-review-stats">
              <article>
                <span>TOTAL REVIEWS</span>
                <strong>{designReviews.length}</strong>
              </article>
              <article>
                <span>DRAFT</span>
                <strong>
                  {
                    designReviews.filter((review) => review.status === "DRAFT")
                      .length
                  }
                </strong>
              </article>
              <article>
                <span>IN REVIEW</span>
                <strong>
                  {
                    designReviews.filter(
                      (review) => review.status === "IN_REVIEW",
                    ).length
                  }
                </strong>
              </article>
              <article>
                <span>COMPLETED</span>
                <strong>
                  {
                    designReviews.filter(
                      (review) => review.status === "COMPLETED",
                    ).length
                  }
                </strong>
              </article>
            </div>

            {designReviews.length > 0 ? (
              <div className="management-design-review-list">
                {designReviews.map((review) => (
                  <article
                    className="management-content-card management-design-review-card"
                    key={review.id}
                  >
                    <div className="management-content-card-heading">
                      <div>
                        <h3>{review.title}</h3>
                        <span>
                          By {review.createdBy?.name ?? "Former member"} ·{" "}
                          Updated {formatDate(review.updatedAt)}
                        </span>
                      </div>

                      <div className="management-design-review-card-actions">
                        <span
                          className={`management-design-review-status management-design-review-status-${review.status.toLowerCase().replace("_", "-")}`}
                        >
                          {review.status === "IN_REVIEW"
                            ? "In review"
                            : review.status === "COMPLETED"
                              ? "Completed"
                              : "Draft"}
                        </span>

                        {isHead && (
                          <div className="management-content-actions">
                            <button
                              type="button"
                              onClick={() => openDesignReviewEditor(review)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="management-danger-text"
                              onClick={() => {
                                setReviewError("");
                                setReviewEditor({
                                  mode: "delete",
                                  item: review,
                                });
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <a
                      className="management-design-review-link"
                      href={review.designUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open design reference ↗
                    </a>

                    <div className="management-design-review-details">
                      <div>
                        <h4>Findings</h4>
                        <p>{review.findings || "No findings recorded yet."}</p>
                      </div>

                      <div>
                        <h4>Recommendations</h4>
                        <p>
                          {review.recommendations ||
                            "No recommendations recorded yet."}
                        </p>
                      </div>
                    </div>

                    <div className="management-design-review-footer">
                      <span>
                        {review.reviewedAt
                          ? `Reviewed ${formatDate(review.reviewedAt)}`
                          : `Created ${formatDate(review.createdAt)}`}
                      </span>
                      {review.status === "COMPLETED" && (
                        <span>Review completed</span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="management-empty-state">
                <h3>No UI/UX reviews yet</h3>
                <p>
                  {isHead
                    ? "Create a review to document design feedback and recommendations."
                    : "Design review records will appear here when they are created."}
                </p>
              </div>
            )}
          </section>
        )}

        {department.slug === "design" && (
          <section className="management-workspace-section management-design-guidelines">
            <div className="management-workspace-section-heading">
              <div>
                <span className="management-eyebrow">DESIGN STANDARDS</span>
                <h2>Brand guidelines</h2>
                <p>
                  The approved brand reference for consistent visual
                  communication.
                </p>
              </div>
            </div>

            <div className="management-empty-state">
              <h3>Brand guidelines not published yet</h3>
              <p>
                Approved logo usage, typography, color specifications, and
                visual standards have not been published here. The Design Head
                can add the approved guidelines as a Guide resource when they
                are ready.
              </p>
            </div>
          </section>
        )}

        <section className="management-notice">
          <div className="management-notice-icon">i</div>
          <div>
            <strong>Department-specific access</strong>
            <p>
              This workspace is limited to your assigned department. Membership
              does not grant access to other departments or private whiteboards.
            </p>
          </div>
        </section>

        <footer className="management-footer">
          <span>Brainstorm Space · Internal Management</span>
          <Link href="/management">Back to all departments</Link>
        </footer>
      </div>

      {editor && (
        <div
          className="management-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setEditor(null);
              setDialogError("");
            }
          }}
        >
          <section
            className="management-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="management-dialog-title"
          >
            <div className="management-dialog-heading">
              <div>
                <span className="management-eyebrow">
                  {editor.kind === "delete"
                    ? "CONFIRM ACTION"
                    : editor.item
                      ? "EDIT DEPARTMENT CONTENT"
                      : "NEW DEPARTMENT CONTENT"}
                </span>
                <h2 id="management-dialog-title">
                  {editor.kind === "delete"
                    ? "Delete this item?"
                    : `${editor.item ? "Edit" : "Create"} ${
                        editor.kind === "announcement"
                          ? "announcement"
                          : "resource"
                      }`}
                </h2>
              </div>
              <button
                type="button"
                className="management-dialog-close"
                aria-label="Close dialog"
                disabled={saving}
                onClick={() => {
                  setEditor(null);
                  setDialogError("");
                }}
              >
                ×
              </button>
            </div>

            {editor.kind === "delete" ? (
              <>
                <p className="management-dialog-description">
                  You are about to permanently delete{" "}
                  <strong>{editor.item.title}</strong>. This action cannot be
                  undone.
                </p>
                {dialogError && (
                  <p className="management-dialog-error" role="alert">
                    {dialogError}
                  </p>
                )}
                <div className="management-dialog-actions">
                  <button
                    type="button"
                    className="management-secondary-button"
                    disabled={saving}
                    onClick={() => setEditor(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="management-danger-button"
                    disabled={saving}
                    onClick={() => void handleDelete()}
                  >
                    {saving ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleSave}>
                <label className="management-form-field">
                  <span>Title</span>
                  <input
                    name="title"
                    value={formValues.title}
                    onChange={(event) =>
                      setFormValues((current) => ({
                        ...current,
                        title: event.target.value,
                      }))
                    }
                    maxLength={160}
                    required
                    autoFocus
                  />
                </label>

                {editor.kind === "announcement" ? (
                  <label className="management-form-field">
                    <span>Announcement</span>
                    <textarea
                      name="content"
                      value={formValues.content}
                      onChange={(event) =>
                        setFormValues((current) => ({
                          ...current,
                          content: event.target.value,
                        }))
                      }
                      rows={7}
                      maxLength={10000}
                      required
                    />
                    <small>Maximum 10,000 characters.</small>
                  </label>
                ) : (
                  <>
                    <label className="management-form-field">
                      <span>Description (optional)</span>
                      <textarea
                        name="description"
                        value={formValues.description}
                        onChange={(event) =>
                          setFormValues((current) => ({
                            ...current,
                            description: event.target.value,
                          }))
                        }
                        rows={3}
                        maxLength={2000}
                      />
                    </label>
                    <label className="management-form-field">
                      <span>Resource URL</span>
                      <input
                        name="url"
                        type="url"
                        value={formValues.url}
                        onChange={(event) =>
                          setFormValues((current) => ({
                            ...current,
                            url: event.target.value,
                          }))
                        }
                        maxLength={2048}
                        placeholder="https://example.com/resource"
                        required
                      />
                      <small>Use a valid HTTP or HTTPS link.</small>
                    </label>
                    {department?.slug === "design" && (
                      <label className="management-form-field">
                        <span>Asset category</span>
                        <select
                          name="category"
                          value={formValues.category}
                          onChange={(event) =>
                            setFormValues((current) => ({
                              ...current,
                              category: event.target.value as
                                | ResourceCategory
                                | "",
                            }))
                          }
                          required
                        >
                          <option value="">Select an asset category</option>
                          <option value="LOGO">Logo</option>
                          <option value="TYPOGRAPHY">Typography</option>
                          <option value="COLOR_PALETTE">Color palette</option>
                          <option value="ICON">Icon</option>
                          <option value="TEMPLATE">Template</option>
                          <option value="REFERENCE">Reference</option>
                        </select>
                        <small>
                          Choose the category that best describes this design
                          asset.
                        </small>
                      </label>
                    )}
                    <label className="management-form-field">
                      <span>Resource type</span>
                      <select
                        name="type"
                        value={formValues.type}
                        onChange={(event) =>
                          setFormValues((current) => ({
                            ...current,
                            type: event.target.value as ResourceType,
                          }))
                        }
                      >
                        <option value="LINK">Link</option>
                        <option value="DOCUMENT">Document</option>
                        <option value="GUIDE">Guide</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </label>
                  </>
                )}

                {dialogError && (
                  <p className="management-dialog-error" role="alert">
                    {dialogError}
                  </p>
                )}

                <div className="management-dialog-actions">
                  <button
                    type="button"
                    className="management-secondary-button"
                    disabled={saving}
                    onClick={() => {
                      setEditor(null);
                      setDialogError("");
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="management-primary-button"
                    disabled={saving}
                  >
                    {saving
                      ? "Saving..."
                      : editor.item
                        ? "Save changes"
                        : editor.kind === "announcement"
                          ? "Publish announcement"
                          : "Add resource"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {reviewEditor && (
        <div
          className="management-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !reviewSaving) {
              setReviewEditor(null);
              setReviewError("");
            }
          }}
        >
          <section
            className="management-dialog management-design-review-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="design-review-dialog-title"
          >
            <div className="management-dialog-heading">
              <div>
                <span className="management-eyebrow">
                  {reviewEditor.mode === "delete"
                    ? "CONFIRM ACTION"
                    : "DESIGN QUALITY"}
                </span>
                <h2 id="design-review-dialog-title">
                  {reviewEditor.mode === "delete"
                    ? "Delete this review?"
                    : reviewEditor.mode === "edit"
                      ? "Edit design review"
                      : "Create design review"}
                </h2>
              </div>

              <button
                type="button"
                className="management-dialog-close"
                aria-label="Close review dialog"
                disabled={reviewSaving}
                onClick={() => {
                  setReviewEditor(null);
                  setReviewError("");
                }}
              >
                ×
              </button>
            </div>

            {reviewEditor.mode === "delete" ? (
              <>
                <p className="management-dialog-description">
                  You are about to permanently delete{" "}
                  <strong>{reviewEditor.item.title}</strong>. This action cannot
                  be undone.
                </p>

                {reviewError && (
                  <p className="management-dialog-error" role="alert">
                    {reviewError}
                  </p>
                )}

                <div className="management-dialog-actions">
                  <button
                    type="button"
                    className="management-secondary-button"
                    disabled={reviewSaving}
                    onClick={() => {
                      setReviewEditor(null);
                      setReviewError("");
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="management-danger-button"
                    disabled={reviewSaving}
                    onClick={() => void handleDesignReviewDelete()}
                  >
                    {reviewSaving ? "Deleting..." : "Delete review"}
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleDesignReviewSave}>
                <label className="management-form-field">
                  <span>Review title</span>
                  <input
                    name="title"
                    value={reviewFormValues.title}
                    onChange={(event) =>
                      setReviewFormValues((current) => ({
                        ...current,
                        title: event.target.value,
                      }))
                    }
                    maxLength={160}
                    placeholder="e.g. Checkout flow usability review"
                    required
                    autoFocus
                  />
                </label>

                <label className="management-form-field">
                  <span>Design reference URL</span>
                  <input
                    name="designUrl"
                    type="url"
                    value={reviewFormValues.designUrl}
                    onChange={(event) =>
                      setReviewFormValues((current) => ({
                        ...current,
                        designUrl: event.target.value,
                      }))
                    }
                    maxLength={2048}
                    placeholder="https://example.com/design"
                    required
                  />
                  <small>
                    Link to the design, prototype, or screen being reviewed.
                  </small>
                </label>

                <label className="management-form-field">
                  <span>Review status</span>
                  <select
                    name="status"
                    value={reviewFormValues.status}
                    onChange={(event) =>
                      setReviewFormValues((current) => ({
                        ...current,
                        status: event.target.value as DesignReviewStatus,
                      }))
                    }
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="IN_REVIEW">In review</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </label>

                <label className="management-form-field">
                  <span>Findings</span>
                  <textarea
                    name="findings"
                    value={reviewFormValues.findings}
                    onChange={(event) =>
                      setReviewFormValues((current) => ({
                        ...current,
                        findings: event.target.value,
                      }))
                    }
                    rows={5}
                    maxLength={10000}
                    placeholder="Document usability issues, inconsistencies, accessibility concerns, or other observations."
                    required={reviewFormValues.status === "COMPLETED"}
                  />
                  <small>Maximum 10,000 characters.</small>
                </label>

                <label className="management-form-field">
                  <span>Recommendations</span>
                  <textarea
                    name="recommendations"
                    value={reviewFormValues.recommendations}
                    onChange={(event) =>
                      setReviewFormValues((current) => ({
                        ...current,
                        recommendations: event.target.value,
                      }))
                    }
                    rows={5}
                    maxLength={10000}
                    placeholder="Record specific improvements or suggested design changes."
                    required={reviewFormValues.status === "COMPLETED"}
                  />
                  <small>
                    Both findings and recommendations are required to complete a
                    review.
                  </small>
                </label>

                {reviewError && (
                  <p className="management-dialog-error" role="alert">
                    {reviewError}
                  </p>
                )}

                <div className="management-dialog-actions">
                  <button
                    type="button"
                    className="management-secondary-button"
                    disabled={reviewSaving}
                    onClick={() => {
                      setReviewEditor(null);
                      setReviewError("");
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="management-primary-button"
                    disabled={reviewSaving}
                  >
                    {reviewSaving
                      ? "Saving..."
                      : reviewEditor.mode === "edit"
                        ? "Save changes"
                        : "Create review"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {toast && (
        <div className="management-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </main>
  );
}

export default function DepartmentWorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="management-loading" role="status">
          Loading department workspace...
        </div>
      }
    >
      <DepartmentWorkspaceContent />
    </Suspense>
  );
}
