import { useEffect, useState } from "react";
import {
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { api, message, onSessionExpired, setSession } from "./api";
import Auth from "./Auth";
import Jobs, { JobDetails } from "./Jobs";
import { Applications, Employer, Inbox } from "./Dashboards";
import { Empty } from "./ui";
import type { Job, User } from "./types";

type Page = "jobs" | "applications" | "employer" | "inbox";
const pages: { id: Page; label: string }[] = [
  { id: "jobs", label: "Find a role" },
  { id: "applications", label: "My applications" },
  { id: "employer", label: "For employers" },
  { id: "inbox", label: "Inbox" },
];
function currentPage(): Page {
  const value = location.hash.slice(1);
  return pages.some((page) => page.id === value) ? (value as Page) : "jobs";
}

export default function App() {
  const [page, setPage] = useState<Page>(currentPage);
  const [user, setUser] = useState<User | null>(null);
  const [auth, setAuth] = useState(false);
  const [job, setJob] = useState<Job>();
  const [notice, setNotice] = useState("");
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const update = () => {
      setPage(currentPage());
      setMenu(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("hashchange", update);
    onSessionExpired(() => {
      setUser(null);
      setNotice("Your session has ended. Sign in again to continue.");
    });
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" }, true);
      setSession(null);
      setUser(null);
      setNotice("You’re signed out on all sessions.");
    } catch (error) {
      setNotice(message(error));
    }
  }
  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <a href="#jobs" className="wordmark" aria-label="WorkWise home">
            <span className="brand-symbol">
              <svg viewBox="0 0 40 40" aria-hidden="true">
                <path d="m8 13 5 14 7-10 7 10 5-14" />
              </svg>
            </span>
            workwise<span className="brand-period">.</span>
          </a>
          <nav aria-label="Main navigation" className={menu ? "nav-open" : ""}>
            {pages.map((item) => (
              <a
                href={`#${item.id}`}
                key={item.id}
                aria-current={page === item.id ? "page" : undefined}
                className={page === item.id ? "active" : ""}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            {user ? (
              <>
                <span className="account-name">
                  <span className="user-avatar small-avatar">
                    {user.username[0].toUpperCase()}
                  </span>
                  {user.username}
                </span>
                <button
                  className="icon-button"
                  aria-label="Sign out everywhere"
                  onClick={logout}
                >
                  <LogOut size={19} />
                </button>
              </>
            ) : (
              <button className="button primary" onClick={() => setAuth(true)}>
                Get started
              </button>
            )}
            <button
              className="icon-button menu-button"
              aria-label={menu ? "Close navigation" : "Open navigation"}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="main-wrap">
        {page === "jobs" ? (
          <Jobs open={setJob} user={user} signIn={() => setAuth(true)} />
        ) : !user ? (
          <section className="dashboard">
            <Empty
              title={
                page === "employer"
                  ? "Great teams start with a connection."
                  : page === "inbox"
                    ? "Your updates, in one place."
                    : "Keep your next move in sight."
              }
              action={
                <button
                  className="button primary"
                  onClick={() => setAuth(true)}
                >
                  Sign in to continue
                </button>
              }
            >
              {page === "employer"
                ? "Sign in to create your company, post opportunities, and meet applicants."
                : "Sign in to see your applications and the latest updates."}
            </Empty>
          </section>
        ) : page === "applications" ? (
          <Applications key={user.id} />
        ) : page === "employer" ? (
          <Employer key={user.id} notify={setNotice} />
        ) : (
          <Inbox key={user.id} />
        )}
        <section className="bottom-banner">
          <div>
            <span className="banner-icon">
              <Building2 size={24} />
            </span>
            <div>
              <h3>Good people make great teams.</h3>
              <p>Your next teammate might be right around the corner.</p>
            </div>
          </div>
          <a className="button secondary" href="#employer">
            Post an opportunity
          </a>
        </section>
      </main>
      <footer className="site-footer">
        <a className="footer-brand" href="#jobs">
          workwise.
        </a>
        <p>A little more possibility. A little less guesswork.</p>
        <span>
          <BriefcaseBusiness size={15} />
          Good work starts here.
        </span>
      </footer>
      {auth && (
        <Auth
          close={() => setAuth(false)}
          signedIn={(user) => {
            setUser(user);
            setAuth(false);
            setNotice(
              `Welcome, ${user.username}. Let’s find your next chapter.`,
            );
          }}
        />
      )}
      {job && !auth && (
        <JobDetails
          key={job.id}
          job={job}
          close={() => setJob(undefined)}
          user={user}
          signIn={() => setAuth(true)}
          notify={setNotice}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={20} />
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            onClick={() => setNotice("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
