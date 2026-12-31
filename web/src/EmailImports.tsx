import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Mail, Upload } from "lucide-react";
import { api, ApiError, message, query } from "./api";
import { externalStatuses, type ExternalApplication } from "./external";
import { ErrorNotice, Loading, Modal, useResource } from "./ui";

type Status = keyof typeof externalStatuses;
interface ImportedEmail {
  id: number;
  version: number;
  subject: string;
  sender: string;
  sent_at: string | null;
  preview: string;
  extracted_company: string | null;
  extracted_role: string | null;
  application_reference: string | null;
  suggested_status: Status | null;
  warnings: string[];
  state: "pending" | "confirmed" | "dismissed";
  application_id: number | null;
  before_status: Status | null;
  confirmed_status: Status | null;
  application_version: number | null;
  reviewed_at: string | null;
  created_at: string;
}
interface Candidate {
  application: ExternalApplication;
  reasons: string[];
  warnings: string[];
  status_update_blocked: boolean;
}
interface Review {
  email: ImportedEmail;
  candidates: Candidate[];
  recommended_application_id: number | null;
  more_candidates: boolean;
}

function emailDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Date unknown";
}

function ReviewEmail({
  id,
  close,
  changed,
}: {
  id: number;
  close: () => void;
  changed: (confirmed: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const result = useResource<Review>(
    `/email-imports/${id}${query({ search })}`,
    true,
  );
  const detail = result.data;
  const candidate = detail?.candidates.find(
    (row) => String(row.application.id) === selection,
  );

  useEffect(() => {
    if (!detail) return;
    const selected = detail.candidates.find(
      (row) => row.application.id === detail.recommended_application_id,
    );
    setSelection(selected ? String(selected.application.id) : "");
    setStatus(
      selected?.status_update_blocked
        ? selected.application.status
        : detail.email.suggested_status || "",
    );
    setReviewed(false);
    setConflict(false);
  }, [detail]);

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!detail || !candidate || !status || !reviewed) return;
    setBusy(true);
    setError("");
    try {
      await api(
        `/email-imports/${id}/confirm`,
        {
          method: "POST",
          body: JSON.stringify({
            version: detail.email.version,
            application_id: candidate.application.id,
            application_version: candidate.application.version,
            status,
            acknowledge_conflict: reviewed,
          }),
        },
        true,
      );
      changed(true);
    } catch (failure) {
      setError(message(failure));
      setConflict(failure instanceof ApiError && failure.status === 409);
    } finally {
      setBusy(false);
    }
  }
  async function discard(remove: boolean) {
    if (!detail) return;
    setBusy(true);
    setError("");
    try {
      await api(
        remove
          ? `/email-imports/${id}?version=${detail.email.version}`
          : `/email-imports/${id}/dismiss`,
        {
          method: remove ? "DELETE" : "POST",
          ...(remove
            ? {}
            : { body: JSON.stringify({ version: detail.email.version }) }),
        },
        true,
      );
      changed(false);
    } catch (failure) {
      setError(message(failure));
      setConflict(failure instanceof ApiError && failure.status === 409);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={deleting ? "Delete imported email?" : "Review email update"}
      close={() => {
        if (!busy) close();
      }}
      wide
    >
      {error && (
        <ErrorNotice
          retry={
            conflict
              ? () => {
                  setError("");
                  result.refresh();
                }
              : undefined
          }
        >
          {error}
        </ErrorNotice>
      )}
      {result.loading ? (
        <Loading />
      ) : result.error ? (
        <ErrorNotice retry={result.refresh}>{result.error}</ErrorNotice>
      ) : (
        detail &&
        (deleting ? (
          <div className="stack-form">
            <p>
              This deletes the saved preview and review history. The
              application's current status stays as it is.
            </p>
            <div className="candidate-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => setDeleting(false)}
              >
                Keep import
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => discard(true)}
              >
                Confirm deletion
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="modal-description">
              Only the selected email is imported. Sender and date are
              unverified; suggestions need your review.
            </p>
            <div className="email-evidence">
              <h3>{detail.email.subject}</h3>
              <p>{detail.email.sender}</p>
              <p>{emailDate(detail.email.sent_at)}</p>
              <pre className="email-preview">{detail.email.preview}</pre>
              <div className="email-extracted">
                <span>
                  Company: {detail.email.extracted_company || "Not detected"}
                </span>
                <span>
                  Role: {detail.email.extracted_role || "Not detected"}
                </span>
                {detail.email.application_reference && (
                  <span>Reference: {detail.email.application_reference}</span>
                )}
              </div>
            </div>
            {detail.email.warnings.length > 0 && (
              <ul className="email-warnings">
                {detail.email.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            {detail.email.state === "pending" ? (
              <>
                <form
                  className="email-search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = String(
                      new FormData(event.currentTarget).get("search") || "",
                    ).trim();
                    if (value === search) result.refresh();
                    else setSearch(value);
                  }}
                >
                  <label>
                    Search your tracked roles
                    <input
                      name="search"
                      maxLength={100}
                      placeholder="Company, role or job URL fragment"
                    />
                  </label>
                  <button className="button secondary" disabled={busy}>
                    Find role
                  </button>
                </form>
                {detail.more_candidates && (
                  <p className="email-hint">
                    Showing up to 20 roles. Refine your search to find the right
                    application.
                  </p>
                )}
                {!detail.candidates.length && (
                  <p className="email-hint">
                    No match yet. Search by company, role or job URL. If the
                    role is missing, add it to your external tracker, then
                    reopen this import.
                  </p>
                )}
                <form className="stack-form" onSubmit={confirm}>
                  <label>
                    Match to an existing application
                    <select
                      required
                      value={selection}
                      disabled={busy || conflict}
                      onChange={(event) => {
                        const row = detail.candidates.find(
                          (item) =>
                            String(item.application.id) === event.target.value,
                        );
                        setSelection(event.target.value);
                        setReviewed(false);
                        setStatus(
                          row?.status_update_blocked
                            ? row.application.status
                            : detail.email.suggested_status || "",
                        );
                      }}
                    >
                      <option value="">Choose the application</option>
                      {detail.candidates.map((row) => (
                        <option
                          value={row.application.id}
                          key={row.application.id}
                        >
                          {row.application.company} — {row.application.role}
                          {" · "}
                          {row.application.job_url.length > 72
                            ? "…" + row.application.job_url.slice(-72)
                            : row.application.job_url}
                        </option>
                      ))}
                    </select>
                  </label>
                  {candidate && (
                    <div className="email-match-details">
                      <p>{candidate.reasons.join(" · ")}</p>
                      <p>
                        Listing:{" "}
                        <a
                          href={candidate.application.job_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {candidate.application.job_url}
                        </a>
                      </p>
                      <p>
                        Current status:{" "}
                        <strong>
                          {externalStatuses[candidate.application.status]}
                        </strong>
                      </p>
                      {candidate.warnings.map((warning) => (
                        <p key={warning}>{warning}</p>
                      ))}
                    </div>
                  )}
                  <label>
                    After confirmation
                    <select
                      required
                      value={status}
                      disabled={busy || !candidate || conflict}
                      onChange={(event) => {
                        setStatus(event.target.value as Status);
                        setReviewed(false);
                      }}
                    >
                      <option value="">Choose a status</option>
                      {Object.entries(externalStatuses).map(
                        ([value, label]) => (
                          <option
                            key={value}
                            value={value}
                            disabled={
                              candidate?.status_update_blocked &&
                              value !== candidate.application.status
                            }
                          >
                            {candidate?.application.status === value
                              ? `Keep current: ${label}`
                              : label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  {candidate && status && (
                    <p className="email-transition">
                      {externalStatuses[candidate.application.status]} →{" "}
                      {externalStatuses[status]}. Confirming links this email
                      and saves a reviewed tracker revision.
                    </p>
                  )}
                  <label className="email-review-check">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy || !candidate || !status || conflict}
                      onChange={(event) => setReviewed(event.target.checked)}
                    />
                    I reviewed the target application, message timing and
                    proposed status.
                  </label>
                  <button
                    className="button primary full"
                    disabled={
                      busy || !reviewed || !candidate || !status || conflict
                    }
                  >
                    {busy ? "Saving review…" : "Confirm email update"}
                  </button>
                </form>
              </>
            ) : (
              <p className="email-review-result" role="status">
                {detail.email.state === "confirmed"
                  ? `Confirmed: ${externalStatuses[detail.email.before_status!]} → ${externalStatuses[detail.email.confirmed_status!]}.`
                  : "Dismissed. No application status was changed."}
              </p>
            )}
            <div className="email-review-footer">
              {detail.email.state === "pending" && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => discard(false)}
                >
                  Dismiss suggestion
                </button>
              )}
              <button
                className="button text"
                disabled={busy}
                onClick={() => setDeleting(true)}
              >
                Delete import
              </button>
            </div>
          </>
        ))
      )}
    </Modal>
  );
}

export default function EmailImports({
  onConfirmed,
}: {
  onConfirmed: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState("pending");
  const [offset, setOffset] = useState(0);
  const [reviewing, setReviewing] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const result = useResource<ImportedEmail[]>(
    `/email-imports${query({ state, limit: 10, offset })}`,
    true,
    expanded,
  );

  async function upload(file?: File) {
    if (!file) return;
    setError("");
    if (
      !file.name.toLowerCase().endsWith(".eml") ||
      file.size === 0 ||
      file.size > 256 * 1024
    ) {
      setError("Choose a nonempty .eml file up to 256 KiB.");
      return;
    }
    setBusy(true);
    try {
      const email = await api<ImportedEmail>(
        "/email-imports",
        {
          method: "POST",
          body: file,
          headers: { "Content-Type": "message/rfc822" },
        },
        true,
      );
      setExpanded(true);
      setOffset(0);
      setState("pending");
      result.refresh();
      setReviewing(email.id);
      setNotice(
        email.state === "pending"
          ? "Email imported for review. Your application status has not changed."
          : "This email was already imported. Opening its saved review.",
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <section className="email-workspace" aria-labelledby="email-import-heading">
      <div className="email-workspace-heading">
        <Mail size={22} aria-hidden="true" />
        <div>
          <h3 id="email-import-heading">Updates from your inbox</h3>
          <p>
            Import a selected .eml file, match a tracked role and review before
            updating.
          </p>
        </div>
        <div className="email-workspace-actions">
          <input
            ref={input}
            hidden
            aria-label="Choose .eml file"
            type="file"
            accept=".eml,message/rfc822"
            onChange={(event) => upload(event.target.files?.[0])}
          />
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Upload size={16} />
            {busy ? "Importing…" : "Import .eml"}
          </button>
          <button
            className="button text"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown size={15} />
            {expanded ? "Hide imports" : "Show imports"}
          </button>
        </div>
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {notice && (
        <p className="tracker-notice" role="status">
          {notice}
        </p>
      )}
      {expanded && (
        <div className="email-queue">
          <label className="email-queue-filter">
            Email review status
            <select
              value={state}
              onChange={(event) => {
                setState(event.target.value);
                setOffset(0);
              }}
            >
              <option value="pending">Needs review</option>
              <option value="confirmed">Confirmed</option>
              <option value="dismissed">Dismissed</option>
              <option value="">All imports</option>
            </select>
          </label>
          {result.loading ? (
            <Loading />
          ) : result.error ? (
            <ErrorNotice retry={result.refresh}>{result.error}</ErrorNotice>
          ) : !result.data?.length ? (
            <p className="email-hint">
              No emails in this view. Import a confirmation or update email to
              begin.
            </p>
          ) : (
            <ul className="email-import-list">
              {result.data.map((email) => (
                <li key={email.id}>
                  <div>
                    <strong>{email.subject}</strong>
                    <span>
                      {email.sender} · {emailDate(email.sent_at)}
                    </span>
                    {email.state === "confirmed" &&
                      email.before_status &&
                      email.confirmed_status && (
                        <span>
                          {externalStatuses[email.before_status]} →{" "}
                          {externalStatuses[email.confirmed_status]}
                        </span>
                      )}
                  </div>
                  <button
                    className="button secondary small"
                    onClick={() => setReviewing(email.id)}
                  >
                    {email.state === "pending" ? "Review" : "View review"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(offset > 0 || result.data?.length === 10) && (
            <div className="pagination">
              <button
                className="button secondary small"
                disabled={!offset || result.loading}
                onClick={() => setOffset(offset - 10)}
              >
                Previous imports
              </button>
              <span>Page {offset / 10 + 1}</span>
              <button
                className="button secondary small"
                disabled={result.data?.length !== 10 || result.loading}
                onClick={() => setOffset(offset + 10)}
              >
                Next imports
              </button>
            </div>
          )}
        </div>
      )}
      {reviewing !== undefined && (
        <ReviewEmail
          id={reviewing}
          close={() => setReviewing(undefined)}
          changed={(confirmed) => {
            setReviewing(undefined);
            setNotice(
              confirmed
                ? "Review confirmed. The application has been updated."
                : "Email review updated.",
            );
            result.refresh();
            if (confirmed) onConfirmed();
          }}
        />
      )}
    </section>
  );
}
