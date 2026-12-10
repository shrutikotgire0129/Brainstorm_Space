"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

type CampaignStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED";
type ContentStatus = "IDEA" | "DRAFT" | "IN_REVIEW" | "SCHEDULED" | "PUBLISHED";
type LeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "CONVERTED" | "LOST";

type Campaign = {
  id: string;
  name: string;
  objective: string;
  channel: string;
  startDate: string | null;
  endDate: string | null;
  status: CampaignStatus;
  createdAt: string;
  updatedAt: string;
};

type ContentEntry = {
  id: string;
  title: string;
  channel: string;
  contentType: string;
  plannedDate: string | null;
  status: ContentStatus;
  createdAt: string;
  updatedAt: string;
};

type Lead = {
  id: string;
  contactName: string;
  email: string | null;
  company: string | null;
  source: string;
  status: LeadStatus;
  createdAt: string;
  updatedAt: string;
};

type RecentActivity = {
  id: string;
  type: "CAMPAIGN" | "CONTENT" | "LEAD";
  title: string;
  status: string;
  createdAt: string;
};

type MarketingAnalytics = {
  campaigns: {
    total: number;
    active: number;
  };
  contentByStatus: Array<{
    status: ContentStatus;
    count: number;
  }>;
  leadsByStatus: Array<{
    status: LeadStatus;
    count: number;
  }>;
  leadConversionRate: number;
  recentActivity: RecentActivity[];
};

type MarketingDashboardProps = {
  slug: string;
  isHead: boolean;
  onToast?: (message: string) => void;
};

type ModuleKind = "campaign" | "content" | "lead";

type EditorState = {
  kind: ModuleKind;
  mode: "create" | "edit" | "delete";
  id?: string;
} | null;

type FormValues = Record<string, string>;

type FieldConfig = {
  name: string;
  label: string;
  type?: "text" | "email" | "date" | "select" | "textarea";
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
};

const campaignStatuses: CampaignStatus[] = [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
];

const contentStatuses: ContentStatus[] = [
  "IDEA",
  "DRAFT",
  "IN_REVIEW",
  "SCHEDULED",
  "PUBLISHED",
];

const leadStatuses: LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "CONVERTED",
  "LOST",
];

const campaignStatusLabels: Record<CampaignStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  PAUSED: "Paused",
  COMPLETED: "Completed",
};

const contentStatusLabels: Record<ContentStatus, string> = {
  IDEA: "Idea",
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  SCHEDULED: "Scheduled",
  PUBLISHED: "Published",
};

const leadStatusLabels: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CONVERTED: "Converted",
  LOST: "Lost",
};

const campaignFields: FieldConfig[] = [
  { name: "name", label: "Campaign name", required: true },
  { name: "objective", label: "Objective", type: "textarea", required: true },
  { name: "channel", label: "Channel", required: true },
  { name: "startDate", label: "Start date", type: "date" },
  { name: "endDate", label: "End date", type: "date" },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: campaignStatuses.map((value) => ({
      value,
      label: campaignStatusLabels[value],
    })),
  },
];

const contentFields: FieldConfig[] = [
  { name: "title", label: "Content title", required: true },
  { name: "channel", label: "Channel", required: true },
  { name: "contentType", label: "Content type", required: true },
  { name: "plannedDate", label: "Planned date", type: "date" },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: contentStatuses.map((value) => ({
      value,
      label: contentStatusLabels[value],
    })),
  },
];

const leadFields: FieldConfig[] = [
  { name: "contactName", label: "Contact name", required: true },
  { name: "email", label: "Email address", type: "email" },
  { name: "company", label: "Company" },
  { name: "source", label: "Lead source", required: true },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: leadStatuses.map((value) => ({
      value,
      label: leadStatusLabels[value],
    })),
  },
];

const emptyAnalytics: MarketingAnalytics = {
  campaigns: { total: 0, active: 0 },
  contentByStatus: contentStatuses.map((status) => ({ status, count: 0 })),
  leadsByStatus: leadStatuses.map((status) => ({ status, count: 0 })),
  leadConversionRate: 0,
  recentActivity: [],
};

function emptyValues(kind: ModuleKind): FormValues {
  if (kind === "campaign") {
    return {
      name: "",
      objective: "",
      channel: "",
      startDate: "",
      endDate: "",
      status: "DRAFT",
    };
  }

  if (kind === "content") {
    return {
      title: "",
      channel: "",
      contentType: "",
      plannedDate: "",
      status: "IDEA",
    };
  }

  return {
    contactName: "",
    email: "",
    company: "",
    source: "",
    status: "NEW",
  };
}

function dateInputValue(value: string | null): string {
  if (!value) return "";
  return value.slice(0, 10);
}

function formatDate(value: string | null): string {
  if (!value) return "Not scheduled";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function statusLabel(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function apiRequest<T>(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const result = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    message?: string;
  } | null;

  if (!response.ok || !result?.success) {
    throw new Error(
      result?.message || `Request failed with status ${response.status}.`,
    );
  }

  return result.data as T;
}

export default function MarketingDashboard({
  slug,
  isHead,
  onToast,
}: MarketingDashboardProps) {
  const baseUrl = `/api/management/departments/${encodeURIComponent(slug)}`;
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

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [content, setContent] = useState<ContentEntry[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [analytics, setAnalytics] =
    useState<MarketingAnalytics>(emptyAnalytics);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState("");
  const [editor, setEditor] = useState<EditorState>(null);
  const [formValues, setFormValues] = useState<FormValues>({});
  const [localToast, setLocalToast] = useState("");

  const notify = useCallback(
    (message: string) => {
      if (onToast) {
        onToast(message);
      } else {
        setLocalToast(message);
      }
    },
    [onToast],
  );

  const fetchDashboardData = useCallback(async () => {
    return Promise.all([
      apiRequest<Campaign[]>(`${baseUrl}/campaigns`),
      apiRequest<ContentEntry[]>(`${baseUrl}/content`),
      apiRequest<Lead[]>(`${baseUrl}/leads`),
      apiRequest<MarketingAnalytics>(`${baseUrl}/analytics`),
    ]);
  }, [baseUrl]);

  const loadDashboard = useCallback(async () => {
    const lifecycleVersion = lifecycleRef.current;

    setLoading(true);
    setLoadError("");

    try {
      const [campaignData, contentData, leadData, analyticsData] =
        await fetchDashboardData();

      if (lifecycleRef.current !== lifecycleVersion) return;

      setCampaigns(campaignData);
      setContent(contentData);
      setLeads(leadData);
      setAnalytics(analyticsData);
    } catch (error) {
      if (lifecycleRef.current !== lifecycleVersion) return;

      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load Marketing data.",
      );
    } finally {
      if (lifecycleRef.current === lifecycleVersion) {
        setLoading(false);
      }
    }
  }, [fetchDashboardData]);

  useEffect(() => {
    let cancelled = false;

    const loadInitialDashboard = async () => {
      try {
        const [campaignData, contentData, leadData, analyticsData] =
          await fetchDashboardData();

        if (cancelled) return;

        setCampaigns(campaignData);
        setContent(contentData);
        setLeads(leadData);
        setAnalytics(analyticsData);
      } catch (error) {
        if (cancelled) return;

        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load Marketing data.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadInitialDashboard();

    return () => {
      cancelled = true;
    };
  }, [fetchDashboardData]);

  const editorFields = useMemo(() => {
    if (!editor) return [];
    if (editor.kind === "campaign") return campaignFields;
    if (editor.kind === "content") return contentFields;
    return leadFields;
  }, [editor]);

  const editorTitle = useMemo(() => {
    if (!editor) return "";
    const names = {
      campaign: "campaign",
      content: "content entry",
      lead: "lead",
    };
    const name = names[editor.kind];

    if (editor.mode === "delete") return `Delete ${name}`;
    if (editor.mode === "edit") return `Edit ${name}`;
    return `Create ${name}`;
  }, [editor]);

  const openCreate = (kind: ModuleKind) => {
    if (!isHead) return;

    setEditor({ kind, mode: "create" });
    setFormValues(emptyValues(kind));
    setEditorError("");
  };

  const openEdit = (kind: ModuleKind, item: Campaign | ContentEntry | Lead) => {
    if (!isHead) return;

    const values: FormValues = {};

    if (kind === "campaign") {
      const campaign = item as Campaign;
      values.name = campaign.name;
      values.objective = campaign.objective;
      values.channel = campaign.channel;
      values.startDate = dateInputValue(campaign.startDate);
      values.endDate = dateInputValue(campaign.endDate);
      values.status = campaign.status;
    } else if (kind === "content") {
      const entry = item as ContentEntry;
      values.title = entry.title;
      values.channel = entry.channel;
      values.contentType = entry.contentType;
      values.plannedDate = dateInputValue(entry.plannedDate);
      values.status = entry.status;
    } else {
      const lead = item as Lead;
      values.contactName = lead.contactName;
      values.email = lead.email ?? "";
      values.company = lead.company ?? "";
      values.source = lead.source;
      values.status = lead.status;
    }

    setEditor({ kind, mode: "edit", id: item.id });
    setFormValues(values);
    setEditorError("");
  };

  const openDelete = (kind: ModuleKind, id: string) => {
    if (!isHead) return;

    setEditor({ kind, mode: "delete", id });
    setEditorError("");
  };

  const closeEditor = () => {
    if (saving) return;
    setEditor(null);
    setEditorError("");
  };

  const updateField = (name: string, value: string) => {
    setFormValues((current) => ({ ...current, [name]: value }));
  };

  const submitEditor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!editor || !isHead || saving) return;

    const lifecycleVersion = lifecycleRef.current;
    setSaving(true);
    setEditorError("");

    try {
      const collection =
        editor.kind === "campaign"
          ? "campaigns"
          : editor.kind === "content"
            ? "content"
            : "leads";

      if (editor.mode === "delete") {
        if (!editor.id) throw new Error("The record ID is missing.");

        await apiRequest<unknown>(
          `${baseUrl}/${collection}/${encodeURIComponent(editor.id)}`,
          "DELETE",
        );

        if (lifecycleRef.current !== lifecycleVersion) return;

        setEditor(null);
        notify("Record deleted successfully.");
        await loadDashboard();
        return;
      }

      const payload: Record<string, unknown> = { ...formValues };

      if (editor.kind === "campaign") {
        payload.startDate = formValues.startDate || null;
        payload.endDate = formValues.endDate || null;
      } else if (editor.kind === "content") {
        payload.plannedDate = formValues.plannedDate || null;
      } else {
        payload.email = formValues.email || null;
        payload.company = formValues.company || null;
      }

      const isEdit = editor.mode === "edit";
      const url = isEdit
        ? `${baseUrl}/${collection}/${encodeURIComponent(editor.id ?? "")}`
        : `${baseUrl}/${collection}`;

      await apiRequest<unknown>(url, isEdit ? "PATCH" : "POST", payload);

      if (lifecycleRef.current !== lifecycleVersion) return;

      setEditor(null);
      notify(
        isEdit ? "Changes saved successfully." : "Record created successfully.",
      );
      await loadDashboard();
    } catch (error) {
      if (lifecycleRef.current !== lifecycleVersion) return;
      setEditorError(
        error instanceof Error ? error.message : "Unable to save this record.",
      );
    } finally {
      if (lifecycleRef.current === lifecycleVersion) {
        setSaving(false);
      }
    }
  };

  const contentCount = (status: ContentStatus) =>
    analytics.contentByStatus.find((item) => item.status === status)?.count ??
    0;

  const leadCount = (status: LeadStatus) =>
    analytics.leadsByStatus.find((item) => item.status === status)?.count ?? 0;

  const totalLeads = analytics.leadsByStatus.reduce(
    (total, item) => total + item.count,
    0,
  );

  const renderActions = (
    kind: ModuleKind,
    item: Campaign | ContentEntry | Lead,
  ) => {
    if (!isHead) return null;

    return (
      <div className="marketing-record-actions">
        <button
          type="button"
          className="management-secondary-button"
          onClick={() => openEdit(kind, item)}
        >
          Edit
        </button>
        <button
          type="button"
          className="management-danger-button"
          onClick={() => openDelete(kind, item.id)}
        >
          Delete
        </button>
      </div>
    );
  };

  const renderField = (field: FieldConfig) => {
    const value = formValues[field.name] ?? "";

    if (field.type === "textarea") {
      return (
        <textarea
          id={`marketing-${field.name}`}
          name={field.name}
          value={value}
          required={field.required}
          rows={3}
          onChange={(event) => updateField(field.name, event.target.value)}
        />
      );
    }

    if (field.type === "select") {
      return (
        <select
          id={`marketing-${field.name}`}
          name={field.name}
          value={value}
          required={field.required}
          onChange={(event) => updateField(field.name, event.target.value)}
        >
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }

    return (
      <input
        id={`marketing-${field.name}`}
        name={field.name}
        type={field.type ?? "text"}
        value={value}
        required={field.required}
        onChange={(event) => updateField(field.name, event.target.value)}
      />
    );
  };

  return (
    <div className="marketing-dashboard">
      <section className="management-workspace-section marketing-analytics-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">MARKETING OVERVIEW</span>
            <h2>Performance snapshot</h2>
            <p>Metrics calculated from records maintained in this workspace.</p>
          </div>
          <button
            type="button"
            className="management-marketing-refresh-button"
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh data"}
          </button>
        </div>

        {loadError && (
          <div
            className="management-notice management-notice-error"
            role="alert"
          >
            {loadError}
          </div>
        )}

        <div className="marketing-metric-grid">
          <article className="marketing-metric-card">
            <span>Total campaigns</span>
            <strong>{loading ? "—" : analytics.campaigns.total}</strong>
            <small>All recorded campaigns</small>
          </article>
          <article className="marketing-metric-card">
            <span>Active campaigns</span>
            <strong>{loading ? "—" : analytics.campaigns.active}</strong>
            <small>Currently marked active</small>
          </article>
          <article className="marketing-metric-card">
            <span>Total leads</span>
            <strong>{loading ? "—" : totalLeads}</strong>
            <small>Across all lead statuses</small>
          </article>
          <article className="marketing-metric-card">
            <span>Lead conversion</span>
            <strong>
              {loading ? "—" : `${analytics.leadConversionRate.toFixed(2)}%`}
            </strong>
            <small>Converted leads / all leads</small>
          </article>
        </div>
      </section>

      <section className="management-workspace-section marketing-module-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">PLANNING</span>
            <h2>Campaign management</h2>
            <p>
              Organize internal campaigns, objectives, channels, and timelines.
            </p>
          </div>
          {isHead && (
            <button
              type="button"
              className="management-primary-button"
              onClick={() => openCreate("campaign")}
            >
              Create campaign
            </button>
          )}
        </div>

        {campaigns.length > 0 ? (
          <div className="marketing-record-grid">
            {campaigns.map((campaign) => (
              <article className="marketing-record-card" key={campaign.id}>
                <div className="marketing-record-heading">
                  <div>
                    <span className="marketing-record-kicker">
                      {campaign.channel}
                    </span>
                    <h3>{campaign.name}</h3>
                  </div>
                  <span
                    className={`marketing-status status-${campaign.status.toLowerCase()}`}
                  >
                    {campaignStatusLabels[campaign.status]}
                  </span>
                </div>
                <p>{campaign.objective}</p>
                <div className="marketing-record-meta">
                  <span>Start: {formatDate(campaign.startDate)}</span>
                  <span>End: {formatDate(campaign.endDate)}</span>
                </div>
                {renderActions("campaign", campaign)}
              </article>
            ))}
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>No campaigns yet</h3>
            <p>
              {isHead
                ? "Create the first campaign to start tracking internal marketing work."
                : "Campaigns created by your department will appear here."}
            </p>
          </div>
        )}
      </section>

      <section className="management-workspace-section marketing-module-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">PUBLISHING WORKFLOW</span>
            <h2>Content calendar</h2>
            <p>Track content ideas, reviews, schedules, and published work.</p>
          </div>
          {isHead && (
            <button
              type="button"
              className="management-primary-button"
              onClick={() => openCreate("content")}
            >
              Add content
            </button>
          )}
        </div>

        <div className="marketing-status-summary">
          {contentStatuses.map((status) => (
            <article key={status}>
              <span>{contentStatusLabels[status]}</span>
              <strong>{loading ? "—" : contentCount(status)}</strong>
            </article>
          ))}
        </div>

        {content.length > 0 ? (
          <div className="marketing-table-wrap">
            <table className="marketing-data-table">
              <thead>
                <tr>
                  <th>Content</th>
                  <th>Channel</th>
                  <th>Type</th>
                  <th>Planned date</th>
                  <th>Status</th>
                  {isHead && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {content.map((entry) => (
                  <tr key={entry.id}>
                    <td className="marketing-table-primary">{entry.title}</td>
                    <td>{entry.channel}</td>
                    <td>{entry.contentType}</td>
                    <td>{formatDate(entry.plannedDate)}</td>
                    <td>
                      <span
                        className={`marketing-status status-${entry.status.toLowerCase()}`}
                      >
                        {contentStatusLabels[entry.status]}
                      </span>
                    </td>
                    {isHead && <td>{renderActions("content", entry)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>No content entries yet</h3>
            <p>Content planned by your Marketing team will appear here.</p>
          </div>
        )}
      </section>

      <section className="management-workspace-section marketing-module-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">RELATIONSHIP TRACKING</span>
            <h2>Lead management</h2>
            <p>
              Maintain a department-scoped record of contacts and lead progress.
            </p>
          </div>
          {isHead && (
            <button
              type="button"
              className="management-primary-button"
              onClick={() => openCreate("lead")}
            >
              Add lead
            </button>
          )}
        </div>

        <div className="marketing-status-summary marketing-lead-summary">
          {leadStatuses.map((status) => (
            <article key={status}>
              <span>{leadStatusLabels[status]}</span>
              <strong>{loading ? "—" : leadCount(status)}</strong>
            </article>
          ))}
        </div>

        {leads.length > 0 ? (
          <div className="marketing-table-wrap">
            <table className="marketing-data-table">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Company</th>
                  <th>Email</th>
                  <th>Source</th>
                  <th>Status</th>
                  {isHead && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => (
                  <tr key={lead.id}>
                    <td className="marketing-table-primary">
                      {lead.contactName}
                    </td>
                    <td>{lead.company || "—"}</td>
                    <td>{lead.email || "—"}</td>
                    <td>{lead.source}</td>
                    <td>
                      <span
                        className={`marketing-status status-${lead.status.toLowerCase()}`}
                      >
                        {leadStatusLabels[lead.status]}
                      </span>
                    </td>
                    {isHead && <td>{renderActions("lead", lead)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>No leads recorded</h3>
            <p>Leads added by your Marketing team will appear here.</p>
          </div>
        )}
      </section>

      <section className="management-workspace-section marketing-module-section">
        <div className="management-workspace-section-heading">
          <div>
            <span className="management-eyebrow">WORKSPACE INSIGHTS</span>
            <h2>Marketing activity</h2>
            <p>
              Recent campaign, content, and lead records from this department.
            </p>
          </div>
          <span className="management-count">
            {analytics.recentActivity.length} events
          </span>
        </div>

        {analytics.recentActivity.length > 0 ? (
          <div className="marketing-activity-list">
            {analytics.recentActivity.map((item) => (
              <article className="marketing-activity-item" key={item.id}>
                <span className="marketing-activity-type">
                  {item.type === "CAMPAIGN"
                    ? "C"
                    : item.type === "CONTENT"
                      ? "P"
                      : "L"}
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <span>
                    {statusLabel(item.status)} · {statusLabel(item.type)}
                  </span>
                </div>
                <time dateTime={item.createdAt}>
                  {formatDate(item.createdAt)}
                </time>
              </article>
            ))}
          </div>
        ) : (
          <div className="management-empty-state">
            <h3>No Marketing activity yet</h3>
            <p>New campaign, content, and lead records will appear here.</p>
          </div>
        )}
      </section>

      {editor && (
        <div
          className="management-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeEditor();
          }}
        >
          <section
            className="management-dialog marketing-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-editor-title"
          >
            <div className="management-dialog-heading">
              <div>
                <span className="management-eyebrow">MARKETING WORKSPACE</span>
                <h2 id="marketing-editor-title">{editorTitle}</h2>
              </div>
              <button
                type="button"
                className="management-dialog-close"
                onClick={closeEditor}
                disabled={saving}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>

            {editor.mode === "delete" ? (
              <>
                <p className="management-dialog-description">
                  This action permanently deletes this record from the Marketing
                  workspace. This cannot be undone.
                </p>

                {editorError && (
                  <div className="management-dialog-error" role="alert">
                    {editorError}
                  </div>
                )}

                <form onSubmit={submitEditor}>
                  <div className="management-dialog-actions">
                    <button
                      type="button"
                      onClick={closeEditor}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="management-danger-button"
                      disabled={saving}
                    >
                      {saving ? "Deleting..." : "Delete record"}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <form onSubmit={submitEditor}>
                <div className="marketing-form-grid">
                  {editorFields.map((field) => (
                    <label
                      className={`management-form-field ${
                        field.type === "textarea" ? "marketing-form-full" : ""
                      }`}
                      key={field.name}
                      htmlFor={`marketing-${field.name}`}
                    >
                      <span>
                        {field.label}
                        {field.required ? " *" : ""}
                      </span>
                      {renderField(field)}
                    </label>
                  ))}
                </div>

                {editorError && (
                  <div className="management-dialog-error" role="alert">
                    {editorError}
                  </div>
                )}

                <div className="management-dialog-actions">
                  <button type="button" onClick={closeEditor} disabled={saving}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="management-primary-button"
                    disabled={saving}
                  >
                    {saving
                      ? "Saving..."
                      : editor.mode === "edit"
                        ? "Save changes"
                        : "Create record"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {!onToast && localToast && (
        <div className="management-toast" role="status" aria-live="polite">
          {localToast}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setLocalToast("")}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
