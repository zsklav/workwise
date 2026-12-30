import { useState, type FormEvent } from "react";
import {
  Bell,
  Building2,
  Check,
  FileCheck2,
  MapPin,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { api, ApiError, message, query, requestKey } from "./api";
import { ApplicationTabs } from "./ExternalTracker";
import {
  CompanyMark,
  date,
  Empty,
  ErrorNotice,
  Loading,
  Modal,
  Status,
  typeLabels,
  useResource,
} from "./ui";
import type {
  ApplicationStatus,
  ApplicationSummary,
  Company,
  Job,
  Notification,
} from "./types";

export function Applications() {
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState("");
  const result = useResource<ApplicationSummary[]>(
    `/applications/mine/summary${query({ limit: 20, offset, status })}`,
    true,
  );
  return (
    <section className="dashboard">
      <PageHeading
        eyebrow="CANDIDATE WORKSPACE"
        title="My applications"
        description="Track your applications and the latest hiring decisions."
        refresh={result.refresh}
      />
      <ApplicationTabs />
      <div className="dashboard-toolbar">
        <h3>
          Application history{" "}
          <span className="page-count">
            {result.loading
              ? "Loading…"
              : result.error
                ? "Unavailable"
                : `${result.data?.length ?? 0} on this page`}
          </span>
        </h3>
        <label className="visually-hidden" htmlFor="application-status">
          Filter application status
        </label>
        <select
          id="application-status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">All statuses</option>
          <option value="applied">Applied</option>
          <option value="shortlisted">Shortlisted</option>
          <option value="hired">Hired</option>
          <option value="rejected">Not selected</option>
        </select>
      </div>
      {result.error ? (
        <ErrorNotice retry={result.refresh}>{result.error}</ErrorNotice>
      ) : result.loading ? (
        <Loading />
      ) : !result.data?.length ? (
        <Empty
          title={
            status ? "No applications with this status" : "No applications yet"
          }
          action={
            <a className="button primary" href="#jobs">
              Browse open roles
            </a>
          }
        >
          {status
            ? "Choose another status to see your other applications."
            : "Explore open roles and submit your first application to start tracking its progress here."}
        </Empty>
      ) : (
        <div className="application-list">
          {result.data.map((item) => (
            <article className="application-row" key={item.id}>
              <CompanyMark name={item.company} />
              <div className="application-main">
                <p>{item.company}</p>
                <h3>{item.job_title}</h3>
                <span>
                  Applied {date(item.created_at)}
                  {item.job_deleted && " · Listing closed"}
                  {item.updated_at !== item.created_at &&
                    ` · Updated ${date(item.updated_at)}`}
                </span>
                {item.cover_letter && (
                  <p className="application-letter">{item.cover_letter}</p>
                )}
              </div>
              <Status value={item.status} />
            </article>
          ))}
        </div>
      )}
      <Pages
        offset={offset}
        count={result.data?.length || 0}
        busy={result.loading}
        change={setOffset}
      />
    </section>
  );
}

export function Inbox() {
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const result = useResource<Notification[]>(
    `/notifications${query({ limit: 20, offset })}`,
    true,
  );
  async function mark(id: string) {
    setBusy(id);
    setError("");
    try {
      const updated = await api<Notification>(
        `/notifications/${id}/read`,
        { method: "PATCH" },
        true,
      );
      result.setData(
        result.data?.map((item) => (item.event_id === id ? updated : item)),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="dashboard">
      <PageHeading
        eyebrow="ACTIVITY"
        title="Notifications"
        description="Application updates and hiring activity, in one place."
        refresh={result.refresh}
      />
      {!result.loading && !result.error && !!result.data?.length && (
        <div className="dashboard-toolbar">
          <h3>Recent updates</h3>
          <span className="page-count">
            {result.data.filter((item) => !item.read_at).length} unread on this
            page
          </span>
        </div>
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {result.loading ? (
        <Loading />
      ) : result.error ? (
        <Empty
          title="Your inbox is taking a moment."
          action={
            <button className="button secondary" onClick={result.refresh}>
              Try again
            </button>
          }
        >
          Notifications may be unavailable in this deployment. Your application
          status is still available in My applications.
        </Empty>
      ) : !result.data?.length ? (
        <Empty title="No notifications yet">
          Updates will appear here as your applications progress.
        </Empty>
      ) : (
        <div className="notification-list">
          {result.data.map((item) => (
            <article
              className={`notification-row ${item.read_at ? "" : "unread"}`}
              key={item.event_id}
            >
              <span className="notification-icon">
                <Bell size={20} />
              </span>
              <div>
                <NotificationMessage item={item} />
                <small>
                  {date(item.occurred_at)}
                  {item.read_at ? " · Read" : " · Unread"}
                </small>
              </div>
              {!item.read_at && (
                <button
                  className="button secondary small"
                  disabled={busy === item.event_id}
                  onClick={() => mark(item.event_id)}
                >
                  <Check size={15} />
                  Mark read
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      <Pages
        offset={offset}
        count={result.data?.length || 0}
        busy={result.loading}
        change={setOffset}
      />
    </section>
  );
}

function NotificationMessage({ item }: { item: Notification }) {
  // Translate the known event message without additional per-row API requests.
  // Keep unknown/future messages intact rather than guessing their meaning.
  const match =
    /^Application #(\d+) for job #(\d+): (applied|shortlisted|hired|rejected)\.$/.exec(
      item.message,
    );
  const titles: Record<string, string> = {
    applied: "Application received",
    shortlisted: "Application shortlisted",
    hired: "Application marked as hired",
    rejected: "Application not selected",
  };
  if (!match) return <p>{item.message}</p>;
  return (
    <>
      <p className="notification-title">{titles[match[3]]}</p>
      <p className="notification-detail">
        Application #{match[1]} · Job #{match[2]}
      </p>
    </>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  refresh,
}: {
  eyebrow: string;
  title: string;
  description: string;
  refresh: () => void;
}) {
  return (
    <div className="dashboard-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <button className="button secondary" onClick={refresh}>
        <RefreshCw size={16} />
        Refresh
      </button>
    </div>
  );
}

function Pages({
  offset,
  count,
  busy,
  change,
}: {
  offset: number;
  count: number;
  busy: boolean;
  change: (offset: number) => void;
}) {
  if (!offset && count < 20) return null;
  return (
    <div className="pagination">
      <button
        className="button secondary"
        disabled={!offset || busy}
        onClick={() => change(Math.max(0, offset - 20))}
      >
        Previous
      </button>
      <span>Page {Math.floor(offset / 20) + 1}</span>
      <button
        className="button secondary"
        disabled={count < 20 || busy}
        onClick={() => change(offset + 20)}
      >
        Next page
      </button>
    </div>
  );
}

function CompanyForm({
  close,
  saved,
}: {
  close: () => void;
  saved: (company: Company) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      saved(
        await api<Company>(
          "/companies",
          {
            method: "POST",
            body: JSON.stringify({
              name: String(form.get("name")).trim(),
              description: String(form.get("description")).trim() || null,
            }),
          },
          true,
        ),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Create a company" close={close}>
      <p className="modal-description">
        Create a company to start posting opportunities.
      </p>
      <form className="stack-form" onSubmit={submit}>
        <label>
          Company name
          <input
            name="name"
            required
            maxLength={200}
            placeholder="Your company's name"
          />
        </label>
        <label>
          About the company <span className="optional">Optional</span>
          <textarea
            name="description"
            rows={3}
            placeholder="What are you building?"
          />
        </label>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button className="button primary full" disabled={busy}>
          {busy ? "Creating…" : "Create company"}
        </button>
      </form>
    </Modal>
  );
}

function JobForm({
  company,
  close,
  saved,
}: {
  company: Company;
  close: () => void;
  saved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key] = useState(requestKey);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const pay = (field: string) =>
      form.get(field) ? Number(form.get(field)) : null;
    const payload = {
      company_id: company.id,
      title: String(form.get("title")).trim(),
      location: String(form.get("location")).trim(),
      description: String(form.get("description")).trim() || null,
      job_type: form.get("job_type") || null,
      remote: form.get("remote") === "on",
      salary_min: pay("salary_min"),
      salary_max: pay("salary_max"),
    };
    const body = JSON.stringify(payload);
    try {
      await api(
        "/jobs",
        { method: "POST", headers: { "Idempotency-Key": key(body) }, body },
        true,
      );
      saved();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Post a role" close={close} wide>
      <p className="modal-description">
        Post a role at <strong>{company.name}</strong>.
      </p>
      <form className="stack-form" onSubmit={submit}>
        <label>
          Job title
          <input name="title" required placeholder="e.g. Backend Engineer" />
        </label>
        <div className="form-columns">
          <label>
            Location
            <input name="location" required placeholder="e.g. Bengaluru" />
          </label>
          <label>
            Job type
            <select name="job_type">
              <option value="">Not specified</option>
              {Object.entries(typeLabels).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="checkbox-label">
          <input name="remote" type="checkbox" />
          <span>This role can be done remotely</span>
        </label>
        <div className="form-columns">
          <label>
            Minimum pay <span className="optional">Optional</span>
            <input
              type="number"
              name="salary_min"
              min="0"
              max="100000000"
              step="1"
              placeholder="e.g. 800000"
            />
          </label>
          <label>
            Maximum pay <span className="optional">Optional</span>
            <input
              type="number"
              name="salary_max"
              min="0"
              max="100000000"
              step="1"
              placeholder="e.g. 1200000"
            />
          </label>
        </div>
        <label>
          About the role
          <textarea
            name="description"
            rows={5}
            placeholder="What will this person work on, and what makes a good fit?"
          />
        </label>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button className="button primary full" disabled={busy}>
          {busy ? "Publishing…" : "Publish opportunity"}
        </button>
      </form>
    </Modal>
  );
}

function Candidates({ job, close }: { job: Job; close: () => void }) {
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState("");
  const result = useResource<ApplicationSummary[]>(
    `/jobs/${job.id}/applications/summary${query({ limit: 20, offset })}`,
    true,
  );
  const transitions: Record<ApplicationStatus, ApplicationStatus[]> = {
    applied: ["shortlisted", "rejected"],
    shortlisted: ["hired", "rejected"],
    hired: [],
    rejected: [],
  };
  async function review(item: ApplicationSummary, status: ApplicationStatus) {
    setBusy(item.id);
    setError("");
    try {
      await api(
        `/applications/${item.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ version: item.version, status }),
        },
        true,
      );
      result.refresh();
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 409
          ? "This application changed. The latest version has been loaded; review it before trying again."
          : message(error),
      );
      if (error instanceof ApiError && error.status === 409) result.refresh();
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <Modal title="Review applications" close={close} wide>
      <p className="modal-description">
        Applications for <strong>{job.title}</strong>.
      </p>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {result.error ? (
        <ErrorNotice retry={result.refresh}>{result.error}</ErrorNotice>
      ) : result.loading ? (
        <Loading />
      ) : !result.data?.length ? (
        <Empty title="No applications yet">
          Candidate applications and cover notes for this role will appear here.
        </Empty>
      ) : (
        <div className="candidate-list">
          {result.data.map((item) => (
            <article className="candidate-card" key={item.id}>
              <div className="candidate-top">
                <div className="user-avatar">
                  {item.applicant_username[0].toUpperCase()}
                </div>
                <div>
                  <h3>{item.applicant_username}</h3>
                  <small>Applied {date(item.created_at)}</small>
                </div>
                <Status value={item.status} />
              </div>
              <p className="preserve-lines">
                {item.cover_letter || "No cover note was included."}
              </p>
              {transitions[item.status].length > 0 && (
                <div className="candidate-actions">
                  {transitions[item.status].map((status) => (
                    <button
                      className={`button ${status === "rejected" ? "secondary" : "primary"} small`}
                      key={status}
                      disabled={busy === item.id}
                      onClick={() => review(item, status)}
                    >
                      {status === "shortlisted"
                        ? "Shortlist"
                        : status === "hired"
                          ? "Mark hired"
                          : "Decline"}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <Pages
        offset={offset}
        count={result.data?.length || 0}
        busy={result.loading}
        change={setOffset}
      />
    </Modal>
  );
}

export function Employer({ notify }: { notify: (text: string) => void }) {
  const [companyOffset, setCompanyOffset] = useState(0);
  const [selected, setSelected] = useState<number>();
  const [offset, setOffset] = useState(0);
  const [modal, setModal] = useState<"company" | "job" | null>(null);
  const [candidateJob, setCandidateJob] = useState<Job>();
  const companies = useResource<Company[]>(
    `/companies/mine${query({ limit: 20, offset: companyOffset })}`,
    true,
  );
  const current =
    companies.data?.find((company) => company.id === selected) ||
    companies.data?.[0];
  const jobs = useResource<Job[]>(
    `/jobs${query({ company_id: current?.id, limit: 20, offset })}`,
    false,
    !!current,
  );
  return (
    <section className="dashboard">
      <PageHeading
        eyebrow="EMPLOYER WORKSPACE"
        title="Hiring workspace"
        description="Manage your companies, publish roles and review applications."
        refresh={() => {
          companies.refresh();
          jobs.refresh();
        }}
      />
      <div className="employer-top">
        <div>
          <Building2 size={22} />
          <h3>Your companies</h3>
        </div>
        <button
          className="button secondary"
          onClick={() => setModal("company")}
        >
          <Plus size={17} />
          Add company
        </button>
      </div>
      {companies.error ? (
        <ErrorNotice retry={companies.refresh}>{companies.error}</ErrorNotice>
      ) : companies.loading ? (
        <Loading />
      ) : !companies.data?.length ? (
        <Empty
          title="Create your company profile"
          action={
            <button
              className="button primary"
              onClick={() => setModal("company")}
            >
              Create your first company
            </button>
          }
        >
          Create a company, post a role, and find your next teammate.
        </Empty>
      ) : (
        <>
          <div className="company-tabs">
            {companies.data.map((company) => (
              <button
                key={company.id}
                className={current?.id === company.id ? "selected" : ""}
                onClick={() => {
                  setSelected(company.id);
                  setOffset(0);
                }}
              >
                <CompanyMark name={company.name} />
                <span>{company.name}</span>
              </button>
            ))}
          </div>
          <Pages
            offset={companyOffset}
            count={companies.data.length}
            busy={companies.loading}
            change={(value) => {
              setCompanyOffset(value);
              setSelected(undefined);
              setOffset(0);
            }}
          />
          <div className="dashboard-toolbar">
            <h3>Roles at {current?.name}</h3>
            <button className="button primary" onClick={() => setModal("job")}>
              <Plus size={17} />
              Post a role
            </button>
          </div>
          {jobs.error ? (
            <ErrorNotice retry={jobs.refresh}>{jobs.error}</ErrorNotice>
          ) : jobs.loading ? (
            <Loading />
          ) : !jobs.data?.length ? (
            <Empty
              title="No open roles yet"
              action={
                <button
                  className="button primary"
                  onClick={() => setModal("job")}
                >
                  Post your first role
                </button>
              }
            >
              Publish a role at {current?.name} to start receiving applications.
            </Empty>
          ) : (
            <div className="employer-jobs">
              {jobs.data.map((job) => (
                <article className="employer-job" key={job.id}>
                  <span className="employer-job-icon">
                    <FileCheck2 size={23} />
                  </span>
                  <div>
                    <h3>{job.title}</h3>
                    <p>
                      <MapPin size={14} />
                      {job.location}
                      {job.job_type && ` · ${typeLabels[job.job_type]}`}
                    </p>
                  </div>
                  <button
                    className="button secondary"
                    onClick={() => setCandidateJob(job)}
                  >
                    <Users size={16} />
                    View applications
                  </button>
                </article>
              ))}
            </div>
          )}
          <Pages
            offset={offset}
            count={jobs.data?.length || 0}
            busy={jobs.loading}
            change={setOffset}
          />
        </>
      )}
      {modal === "company" && (
        <CompanyForm
          close={() => setModal(null)}
          saved={(company) => {
            setModal(null);
            setSelected(company.id);
            setCompanyOffset(0);
            companies.refresh();
            notify("Company created. You can now publish a role.");
          }}
        />
      )}
      {modal === "job" && current && (
        <JobForm
          company={current}
          close={() => setModal(null)}
          saved={() => {
            setModal(null);
            jobs.refresh();
            notify("Your opportunity is live.");
          }}
        />
      )}
      {candidateJob && (
        <Candidates
          job={candidateJob}
          close={() => setCandidateJob(undefined)}
        />
      )}
    </section>
  );
}
