import { useState, type FormEvent } from "react";
import {
  Banknote,
  BriefcaseBusiness,
  Check,
  CheckCheck,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { api, message, query, requestKey } from "./api";
import {
  CompanyMark,
  Empty,
  ErrorNotice,
  Loading,
  Modal,
  salary,
  typeLabels,
  useResource,
} from "./ui";
import type { Company, Job, User } from "./types";

export function JobDetails({
  job,
  close,
  user,
  signIn,
  notify,
}: {
  job: Job;
  close: () => void;
  user: User | null;
  signIn: () => void;
  notify: (text: string) => void;
}) {
  const [letter, setLetter] = useState("");
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState("");
  const [key] = useState(requestKey);
  async function apply(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = JSON.stringify({ cover_letter: letter || null });
      await api(
        `/jobs/${job.id}/applications`,
        { method: "POST", headers: { "Idempotency-Key": key(body) }, body },
        true,
      );
      setApplied(true);
      notify("Application sent. You can track it in My applications.");
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Role overview" close={close} wide>
      <div className="detail-intro">
        <CompanyMark name={job.company} large />
        <div>
          <p className="eyebrow">{job.company}</p>
          <h3>{job.title}</h3>
        </div>
      </div>
      <div className="job-tags">
        <span>
          <MapPin size={15} />
          {job.location}
        </span>
        {job.remote && <span className="tag-green">Remote</span>}
        {job.job_type && <span>{typeLabels[job.job_type]}</span>}
      </div>
      <section className="detail-section">
        <h4>About the role</h4>
        <p className="preserve-lines">
          {job.description ||
            "The company has not added a description for this role yet."}
        </p>
        <div className="detail-pay">
          <Banknote size={20} />
          <div>
            <small>Listed salary range</small>
            <strong>{salary(job.salary_min, job.salary_max)}</strong>
          </div>
        </div>
      </section>
      {applied ? (
        <div className="success-panel">
          <CheckCheck size={25} />
          <h4>Application submitted</h4>
          <p>
            Your application is with {job.company}. Follow its progress in My
            applications.
          </p>
          <button className="button primary" onClick={close}>
            Done
          </button>
        </div>
      ) : !user ? (
        <div className="apply-footer">
          <p>Sign in to submit an application for this role.</p>
          <button className="button primary" onClick={signIn}>
            Sign in to apply
          </button>
        </div>
      ) : (
        <form onSubmit={apply} className="stack-form">
          <label>
            A note to the team <span className="optional">Optional</span>
            <textarea
              value={letter}
              onChange={(event) => setLetter(event.target.value)}
              maxLength={4000}
              rows={4}
              placeholder="Tell them a little about yourself and why this role feels right."
            />
          </label>
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <div className="apply-footer">
            <span className="field-hint">
              Applying as <strong>{user.username}</strong>
            </span>
            <button className="button primary" disabled={busy}>
              {busy ? "Sending…" : "Send application"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Jobs({
  open,
  user,
  signIn,
}: {
  open: (job: Job) => void;
  user: User | null;
  signIn: () => void;
}) {
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [remote, setRemote] = useState(false);
  const [kind, setKind] = useState("");
  const [company, setCompany] = useState("");
  const [minimum, setMinimum] = useState("");
  const [after, setAfter] = useState<number>();
  const [previous, setPrevious] = useState<(number | undefined)[]>([]);
  const [mobileFilters, setMobileFilters] = useState(false);
  const companies = useResource<Company[]>("/companies?limit=100");
  const filters = query({
    q: search,
    remote: remote || undefined,
    job_type: kind,
    company_id: company,
    min_salary: minimum,
    after_id: after,
    limit: 9,
  });
  const jobs = useResource<{ items: Job[]; next_after_id: number | null }>(
    `/jobs/feed${filters}`,
  );
  function resetPage() {
    setAfter(undefined);
    setPrevious([]);
  }
  function clear() {
    setTerm("");
    setSearch("");
    setRemote(false);
    setKind("");
    setCompany("");
    setMinimum("");
    resetPage();
  }
  const activeCount = [remote, kind, company, minimum].filter(Boolean).length;
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <div className="hero-kicker">
            <span className="little-line" /> YOUR NEXT CHAPTER
          </div>
          <h1>
            Find work that
            <br />
            <span>works for you.</span>
          </h1>
          <p>
            Good opportunities. A little less guesswork.
            <br />
            Your next move starts right here.
          </p>
          <form
            className="search-box"
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(term.trim());
              resetPage();
            }}
          >
            <Search size={22} />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label="Search roles, keywords or locations"
              placeholder="Role, keyword, or location"
            />
            <button className="button primary">Find a role</button>
          </form>
          <div className="popular">
            <span>A good place to start:</span>
            {["Backend", "Engineer", "Intern"].map((value) => (
              <button
                key={value}
                onClick={() => {
                  setTerm(value);
                  setSearch(value);
                  resetPage();
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <span className="art-star">
            <Sparkles size={34} strokeWidth={1.5} />
          </span>
          <div className="art-note note-one">
            <div className="tiny-mark">W</div>
            <div>
              A fresh opportunity<small>Something worth exploring.</small>
            </div>
            <Check size={17} />
          </div>
          <div className="art-main">
            <div className="art-main-icon">
              <BriefcaseBusiness size={40} strokeWidth={1.5} />
            </div>
            <p>
              More than a job.
              <br />
              <strong>Your next chapter.</strong>
            </p>
            <div className="art-pills">
              <span>Your skills</span>
              <span>Your pace</span>
            </div>
          </div>
          <div className="art-note note-two">
            <span className="round-check">
              <Check size={18} />
            </span>
            <div>
              Make your move<small>One application at a time.</small>
            </div>
          </div>
          <span className="art-caption">GOOD WORK STARTS HERE.</span>
        </div>
      </section>
      <section className="jobs-section" aria-label="Job listings">
        <div className="section-top">
          <div>
            <p className="eyebrow">EXPLORE OPPORTUNITIES</p>
            <h2>Find your next role.</h2>
          </div>
          <button
            className="button secondary mobile-filter-button"
            onClick={() => setMobileFilters(!mobileFilters)}
            aria-expanded={mobileFilters}
            aria-controls="job-filters"
          >
            <SlidersHorizontal size={17} />
            Filters{activeCount > 0 && ` (${activeCount})`}
          </button>
        </div>
        <div className="job-layout">
          <aside
            id="job-filters"
            className={`filters ${mobileFilters ? "filters-open" : ""}`}
          >
            <div className="filter-heading">
              <h3>Filter roles</h3>
              <button onClick={clear}>Reset</button>
            </div>
            <p>Refine your search.</p>
            <div className="filter-group">
              <h4>Work preference</h4>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={remote}
                  onChange={(event) => {
                    setRemote(event.target.checked);
                    resetPage();
                  }}
                />
                <span>Remote opportunities</span>
              </label>
            </div>
            <div className="filter-group">
              <h4>Job type</h4>
              {Object.entries(typeLabels).map(([value, label]) => (
                <label className="checkbox-label" key={value}>
                  <input
                    type="radio"
                    name="job-type"
                    checked={kind === value}
                    onChange={() => {
                      setKind(kind === value ? "" : value);
                      resetPage();
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
              {kind && (
                <button
                  className="text-button"
                  onClick={() => {
                    setKind("");
                    resetPage();
                  }}
                >
                  Any job type
                </button>
              )}
            </div>
            <div className="filter-group">
              <label>
                Company
                <select
                  value={company}
                  onChange={(event) => {
                    setCompany(event.target.value);
                    resetPage();
                  }}
                >
                  <option value="">All companies</option>
                  {companies.data?.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="filter-group">
              <label>
                Minimum listed pay
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={minimum}
                  placeholder="Any salary"
                  onChange={(event) => {
                    setMinimum(event.target.value);
                    resetPage();
                  }}
                />
              </label>
              <small className="field-hint">
                Matches roles whose maximum pay meets this amount.
              </small>
            </div>
            <div className="sidebar-note">
              <Sparkles size={21} />
              <h4>Keep your search organised.</h4>
              <p>
                Apply for roles and track hiring decisions in one workspace.
              </p>
              {!user && <button onClick={signIn}>Create your account</button>}
            </div>
          </aside>
          <div className="results">
            <div className="results-top">
              <div>
                <h3>
                  {search ? `Results for “${search}”` : "Open opportunities"}
                </h3>
                <span>
                  {jobs.loading
                    ? "Loading roles…"
                    : jobs.error
                      ? "Results unavailable"
                      : `${jobs.data?.items.length ?? 0} roles on this page · Page ${previous.length + 1}`}
                </span>
              </div>
              <span className="sort-label">Posting order · Oldest first</span>
            </div>
            {(search || activeCount > 0) && (
              <div className="active-filters">
                {search && (
                  <button
                    onClick={() => {
                      setTerm("");
                      setSearch("");
                      resetPage();
                    }}
                  >
                    {search}
                    <X size={13} />
                  </button>
                )}
                {remote && (
                  <button
                    onClick={() => {
                      setRemote(false);
                      resetPage();
                    }}
                  >
                    Remote
                    <X size={13} />
                  </button>
                )}
                {kind && (
                  <button
                    onClick={() => {
                      setKind("");
                      resetPage();
                    }}
                  >
                    {typeLabels[kind]}
                    <X size={13} />
                  </button>
                )}
                {company && (
                  <button
                    onClick={() => {
                      setCompany("");
                      resetPage();
                    }}
                    aria-label="Remove company filter"
                  >
                    {companies.data?.find((item) => String(item.id) === company)
                      ?.name || "Company"}
                    <X size={13} />
                  </button>
                )}
                {minimum && (
                  <button
                    onClick={() => {
                      setMinimum("");
                      resetPage();
                    }}
                    aria-label="Remove minimum pay filter"
                  >
                    Minimum pay: {Number(minimum).toLocaleString("en-IN")}
                    <X size={13} />
                  </button>
                )}
              </div>
            )}
            {jobs.error ? (
              <ErrorNotice retry={jobs.refresh}>{jobs.error}</ErrorNotice>
            ) : jobs.loading ? (
              <Loading text="Finding opportunities…" />
            ) : !jobs.data?.items.length ? (
              <Empty
                title={
                  search || activeCount
                    ? "No matching roles"
                    : "No open roles yet"
                }
                action={
                  <button className="button secondary" onClick={clear}>
                    Clear filters
                  </button>
                }
              >
                Try a different keyword or open up your filters.
              </Empty>
            ) : (
              <div className="job-grid">
                {jobs.data.items.map((job) => (
                  <JobCard key={job.id} job={job} open={() => open(job)} />
                ))}
              </div>
            )}
            <div className="pagination">
              <button
                className="button secondary"
                disabled={!previous.length || jobs.loading}
                onClick={() => {
                  setAfter(previous[previous.length - 1]);
                  setPrevious(previous.slice(0, -1));
                }}
              >
                Previous
              </button>
              <span>Page {previous.length + 1}</span>
              <button
                className="button secondary"
                disabled={!jobs.data?.next_after_id || jobs.loading}
                onClick={() => {
                  setPrevious([...previous, after]);
                  setAfter(jobs.data!.next_after_id!);
                }}
              >
                Next page
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function JobCard({ job, open }: { job: Job; open: () => void }) {
  return (
    <article className="job-card">
      <div className="card-top">
        <CompanyMark name={job.company} />
        <span className="type-label">
          {job.job_type ? typeLabels[job.job_type] : "Open role"}
        </span>
      </div>
      <p className="card-company">{job.company}</p>
      <h3>
        <button onClick={open}>{job.title}</button>
      </h3>
      <p className="card-location">
        <MapPin size={14} />
        {job.location}
      </p>
      <div className="card-tags">
        {job.remote ? (
          <span className="tag-green">Remote</span>
        ) : (
          <span>On location</span>
        )}
      </div>
      <div className="card-bottom">
        <div>
          <small>Listed pay</small>
          <strong>{salary(job.salary_min, job.salary_max)}</strong>
        </div>
        <button
          className="view-button"
          onClick={open}
          aria-label={`View ${job.title} at ${job.company}`}
        >
          View role
        </button>
      </div>
    </article>
  );
}
