import { useState, type FormEvent } from "react";
import {
  AppWindow,
  BookmarkPlus,
  Check,
  ExternalLink,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, ApiError, message, query, requestKey } from "./api";
import {
  CompanyMark,
  date,
  Empty,
  ErrorNotice,
  Loading,
  Modal,
  useResource,
} from "./ui";

export const externalStatuses = {
  saved: "Saved",
  applied: "Applied",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};
export interface ExternalApplication {
  id: number;
  version: number;
  company: string;
  role: string;
  location: string | null;
  job_url: string;
  source: "browser_capture" | "manual";
  submission_detected: boolean;
  status: keyof typeof externalStatuses;
  applied_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export function ApplicationTabs({ external = false }: { external?: boolean }) {
  return (
    <nav className="application-tabs" aria-label="Application source">
      <a href="#applications" aria-current={!external ? "page" : undefined}>
        WorkWise applications
      </a>
      <a href="#external" aria-current={external ? "page" : undefined}>
        External tracker
      </a>
    </nav>
  );
}

function Editor({
  item,
  close,
  saved,
}: {
  item?: ExternalApplication;
  close: () => void;
  saved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key] = useState(requestKey);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = JSON.stringify({
      company: String(form.get("company")).trim(),
      role: String(form.get("role")).trim(),
      location: String(form.get("location")).trim() || null,
      job_url: String(form.get("job_url")).trim(),
      status: form.get("status"),
      applied_on: form.get("applied_on") || null,
      notes: String(form.get("notes")).trim() || null,
      source: item?.source || "manual",
      submission_detected: item?.submission_detected || false,
      ...(item ? { version: item.version } : {}),
    });
    try {
      await api(
        item ? `/external-applications/${item.id}` : "/external-applications",
        {
          method: item ? "PUT" : "POST",
          body,
          headers: item ? undefined : { "Idempotency-Key": key(body) },
        },
        true,
      );
      saved();
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 409 && item
          ? "This record changed or matches an existing role. Close this dialog and refresh your tracker before trying again."
          : message(error),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={item ? "Edit external application" : "Track an external role"}
      close={close}
      wide
    >
      <p className="modal-description">
        Private to your account. These details are self-reported and are not
        verified by the employer.
      </p>
      <form className="stack-form" onSubmit={submit}>
        <div className="form-columns">
          <label>
            Company
            <input
              name="company"
              required
              maxLength={200}
              defaultValue={item?.company}
            />
          </label>
          <label>
            Role
            <input
              name="role"
              required
              maxLength={200}
              defaultValue={item?.role}
            />
          </label>
        </div>
        <label>
          Job URL
          <input
            name="job_url"
            type="url"
            required
            maxLength={2048}
            defaultValue={item?.job_url}
            placeholder="https://company.example/careers/role"
          />
        </label>
        <label>
          Location <span className="optional">Optional</span>
          <input
            name="location"
            maxLength={200}
            defaultValue={item?.location || ""}
          />
        </label>
        <div className="form-columns">
          <label>
            Status
            <select name="status" defaultValue={item?.status || "saved"}>
              {Object.entries(externalStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Applied on <span className="optional">If known</span>
            <input
              type="date"
              name="applied_on"
              defaultValue={item?.applied_on || ""}
            />
          </label>
        </div>
        <label>
          Notes <span className="optional">Optional</span>
          <textarea
            name="notes"
            rows={4}
            maxLength={4000}
            defaultValue={item?.notes || ""}
            placeholder="Recruiter contact, interview details or your next step."
          />
        </label>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button className="button primary full" disabled={busy}>
          {busy ? "Saving…" : item ? "Save changes" : "Add to tracker"}
        </button>
      </form>
    </Modal>
  );
}

export default function ExternalTracker() {
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<ExternalApplication | "new">();
  const [removing, setRemoving] = useState<ExternalApplication>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const result = useResource<ExternalApplication[]>(
    `/external-applications${query({ limit: 20, offset, status })}`,
    true,
  );
  async function remove() {
    if (!removing) return;
    setBusy(true);
    setError("");
    try {
      await api(
        `/external-applications/${removing.id}?version=${removing.version}`,
        { method: "DELETE" },
        true,
      );
      setRemoving(undefined);
      setNotice("Application removed from your tracker.");
      result.refresh();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dashboard">
      <div className="dashboard-heading">
        <div>
          <p className="eyebrow">PERSONAL WORKSPACE</p>
          <h1>External applications</h1>
          <p>
            Track roles you discover beyond WorkWise. Only you can access these
            records.
          </p>
        </div>
        <button className="button secondary" onClick={result.refresh}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <ApplicationTabs external />
      <div className="capture-callout">
        <AppWindow size={23} />
        <div>
          <h3>Capture while you apply.</h3>
          <p>
            Confirm a capture in the WorkWise extension to add it here. Add
            missing roles manually, and update their status as you hear back.
          </p>
        </div>
      </div>
      <div className="dashboard-toolbar">
        <h3>
          Your tracked roles{" "}
          <span className="page-count">
            {result.loading
              ? "Loading…"
              : result.error
                ? "Unavailable"
                : `${result.data?.length || 0} on this page`}
          </span>
        </h3>
        <div className="tracker-actions">
          <label className="visually-hidden" htmlFor="external-status">
            Filter external status
          </label>
          <select
            id="external-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setOffset(0);
            }}
          >
            {Object.entries({ "": "All statuses", ...externalStatuses }).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
          <button className="button primary" onClick={() => setEditing("new")}>
            <Plus size={16} />
            Add application
          </button>
        </div>
      </div>
      {notice && (
        <div className="tracker-notice" role="status">
          <Check size={16} />
          {notice}
        </div>
      )}
      {result.error ? (
        <ErrorNotice retry={result.refresh}>{result.error}</ErrorNotice>
      ) : result.loading ? (
        <Loading />
      ) : !result.data?.length ? (
        <Empty
          title={
            status
              ? "No tracked roles with this status"
              : "Your external search starts here"
          }
          action={
            <button
              className="button primary"
              onClick={() => setEditing("new")}
            >
              <BookmarkPlus size={17} />
              Track a role
            </button>
          }
        >
          Capture a job with the extension or add one manually. Saving a job
          does not mean an application was submitted.
        </Empty>
      ) : (
        <div className="external-list">
          {result.data.map((item) => (
            <article className="external-card" key={item.id}>
              <div className="external-card-heading">
                <CompanyMark name={item.company} />
                <div>
                  <p>{item.company}</p>
                  <h3>{item.role}</h3>
                </div>
                <span className={`status external-status-${item.status}`}>
                  {externalStatuses[item.status]}
                </span>
              </div>
              <div className="external-meta">
                {item.location && (
                  <span>
                    <MapPin size={14} />
                    {item.location}
                  </span>
                )}
                <span>
                  {item.applied_on
                    ? `Applied ${item.applied_on}`
                    : "Application date not recorded"}
                </span>
                <span>
                  {item.source === "browser_capture"
                    ? "Browser capture"
                    : "Added manually"}
                </span>
              </div>
              {item.submission_detected && (
                <p className="capture-evidence">
                  Confirmation message detected in browser · User-reviewed
                  record
                </p>
              )}
              {item.notes && <p className="external-notes">{item.notes}</p>}
              <div className="external-card-footer">
                <span>Updated {date(item.updated_at)}</span>
                <div>
                  <a
                    className="button secondary small"
                    href={item.job_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={14} />
                    Open role
                  </a>
                  <button
                    className="button secondary small"
                    onClick={() => setEditing(item)}
                    aria-label={`Edit ${item.role} at ${item.company}`}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                  <button
                    className="icon-button"
                    onClick={() => {
                      setRemoving(item);
                      setError("");
                    }}
                    aria-label={`Remove ${item.role} at ${item.company}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {(offset > 0 || result.data?.length === 20) && (
        <div className="pagination">
          <button
            className="button secondary"
            disabled={!offset || result.loading}
            onClick={() => setOffset(offset - 20)}
          >
            Previous
          </button>
          <span>Page {offset / 20 + 1}</span>
          <button
            className="button secondary"
            disabled={result.data?.length !== 20 || result.loading}
            onClick={() => setOffset(offset + 20)}
          >
            Next page
          </button>
        </div>
      )}
      {editing && (
        <Editor
          item={editing === "new" ? undefined : editing}
          close={() => setEditing(undefined)}
          saved={() => {
            if (editing === "new") {
              setOffset(0);
              setStatus("");
            }
            setEditing(undefined);
            setNotice("Tracker updated.");
            result.refresh();
          }}
        />
      )}
      {removing && (
        <Modal
          title="Remove this application?"
          close={() => {
            if (!busy) setRemoving(undefined);
          }}
        >
          <p className="modal-description">
            This permanently removes {removing.role} at {removing.company} from
            your private tracker. It does not withdraw an application from the
            employer.
          </p>
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <div className="candidate-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setRemoving(undefined)}
            >
              Cancel
            </button>
            <button className="button primary" disabled={busy} onClick={remove}>
              {busy ? "Removing…" : "Remove application"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
