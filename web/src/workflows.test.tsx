import { beforeEach, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Auth from "./Auth";
import Jobs, { JobDetails } from "./Jobs";
import { Employer, Inbox } from "./Dashboards";
import { setSession } from "./api";
import type { Job, User } from "./types";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const tokens = {
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 900,
  refresh_expires_in: 3600,
};
const person: User = {
  id: 2,
  username: "candidate",
  role: "member",
  is_active: true,
  email: null,
};
const company = { id: 1, name: "Demo Studio", description: null, version: 1 };
const job: Job = {
  id: 10,
  version: 1,
  title: "Backend Engineer",
  company_id: 1,
  company: company.name,
  location: "Bengaluru",
  description: "Build useful things.",
  salary_min: 800000,
  salary_max: 1200000,
  remote: true,
  job_type: "full_time",
};
const application = {
  id: 30,
  job_id: 10,
  applicant_id: 2,
  applicant_username: "candidate",
  job_title: job.title,
  company: company.name,
  cover_letter: "A private note.",
  job_deleted: false,
  status: "applied",
  version: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

beforeEach(() => setSession(tokens));

test("sign in uses the form login contract, reads the user, and keeps tokens out of browser storage", async () => {
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === "/v1/auth/login") return json(tokens);
    if (url === "/v1/auth/me") return json(person);
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  const signedIn = vi.fn();
  const user = userEvent.setup();
  render(<Auth close={vi.fn()} signedIn={signedIn} />);
  await user.type(screen.getByLabelText("Username"), person.username);
  await user.type(screen.getByLabelText("Password"), "a long demo passphrase");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(signedIn).toHaveBeenCalledWith(person));
  const login = fetcher.mock.calls.find(([url]) => url.endsWith("/login"))!;
  expect(String((login[1] as RequestInit).body)).toContain(
    "grant_type=password&username=candidate",
  );
  expect(storage).not.toHaveBeenCalled();
});

test("application retries reuse the operation key, while an edited note gets a new key", async () => {
  let attempts = 0;
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => {
    attempts++;
    if (attempts === 1) throw new TypeError("Network response lost");
    if (attempts === 2) return json({ detail: "Please revise your note" }, 422);
    return json(application, 201);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(
    <JobDetails
      job={job}
      close={vi.fn()}
      user={person}
      signIn={vi.fn()}
      notify={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText(/A note to the team/), "My first note");
  await user.click(screen.getByRole("button", { name: "Send application" }));
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: "Send application" }));
  await screen.findByText("Please revise your note");
  await user.type(
    screen.getByLabelText(/A note to the team/),
    " with a new detail",
  );
  await user.click(screen.getByRole("button", { name: "Send application" }));
  await screen.findByText("Application submitted");
  const keys = fetcher.mock.calls.map(([, init]) =>
    new Headers((init as RequestInit).headers).get("Idempotency-Key"),
  );
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test("changing a filter resets the cursor and sends the actual feed parameters", async () => {
  const fetcher = vi.fn(async (url: string) =>
    url.includes("/companies")
      ? json([company])
      : json({ items: [job], next_after_id: 10 }),
  );
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Jobs open={vi.fn()} user={null} signIn={vi.fn()} />);
  await screen.findByRole("button", {
    name: "View Backend Engineer at Demo Studio",
  });
  await user.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(([url]) => url.includes("after_id=10")),
    ).toBe(true),
  );
  await screen.findByText("Page 2");
  await user.click(screen.getByLabelText("Remote opportunities"));
  await waitFor(() => {
    const url = fetcher.mock.calls
      .filter(([url]) => url.includes("/jobs/feed"))
      .at(-1)![0];
    expect(url).toContain("remote=true");
    expect(url).not.toContain("after_id");
  });
  expect(screen.getByText("Page 1")).toBeInTheDocument();
});

test("an employer conflict reloads the latest version before the next review action", async () => {
  let reads = 0;
  let writes = 0;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/companies/mine")) return json([company]);
    if (url.startsWith("/v1/jobs?")) return json([job]);
    if (url.includes("/applications/summary")) {
      reads++;
      return json([
        {
          ...application,
          status:
            reads === 1 ? "applied" : reads === 2 ? "shortlisted" : "hired",
          version: reads,
        },
      ]);
    }
    if (url === "/v1/applications/30" && init?.method === "PATCH") {
      writes++;
      return writes === 1
        ? json({ detail: "Conflict" }, 409)
        : json({ ...application, status: "hired", version: 3 });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Employer notify={vi.fn()} />);
  await user.click(
    await screen.findByRole("button", { name: "View applications" }),
  );
  await user.click(await screen.findByRole("button", { name: "Shortlist" }));
  await screen.findByText(/The latest version has been loaded/);
  await user.click(await screen.findByRole("button", { name: "Mark hired" }));
  await screen.findByText("Hired", { selector: ".status" });
  const patches = fetcher.mock.calls.filter(
    ([, init]) => init?.method === "PATCH",
  );
  expect(JSON.parse(String(patches[0][1]?.body))).toEqual({
    version: 1,
    status: "shortlisted",
  });
  expect(JSON.parse(String(patches[1][1]?.body))).toEqual({
    version: 2,
    status: "hired",
  });
});

test("an unavailable notification service shows a recoverable state", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json({ detail: "Notifications unavailable" }, 503)),
  );
  render(<Inbox />);
  expect(
    await screen.findByText("Your inbox is taking a moment."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("inbox presents application updates, preserves unknown messages and updates the read marker", async () => {
  const note = {
    event_id: "event-1",
    job_id: 10,
    company_id: 1,
    message: "Application #30 for job #10: shortlisted.",
    occurred_at: "2026-12-01T10:00:00Z",
    created_at: "2026-12-01T10:00:00Z",
    read_at: null,
  };
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PATCH"
      ? json({ ...note, read_at: "2026-12-01T11:00:00Z" })
      : json([
          note,
          {
            ...note,
            event_id: "event-2",
            message: "A future event message.",
            read_at: "2026-12-01T10:30:00Z",
          },
        ]),
  );
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Inbox />);
  await screen.findByText("Application shortlisted");
  expect(screen.getByText("Application #30 · Job #10")).toBeInTheDocument();
  expect(screen.getByText("A future event message.")).toBeInTheDocument();
  expect(screen.getByText("1 unread on this page")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Mark read" }));
  await screen.findByText("0 unread on this page");
  expect(
    screen.queryByRole("button", { name: "Mark read" }),
  ).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
