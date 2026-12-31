import { beforeEach, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EmailImports from "./EmailImports";
import { setSession } from "./api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const application = {
  id: 7,
  version: 3,
  company: "Fictional Northwind Labs",
  role: "Backend Intern",
  location: "Remote",
  job_url: "https://example.test/jobs/backend",
  source: "browser_capture",
  submission_detected: true,
  status: "applied",
  applied_on: "2026-12-28",
  notes: null,
  created_at: "2026-12-28T09:00:00Z",
  updated_at: "2026-12-28T09:00:00Z",
  last_email_at: null,
};
const email = {
  id: 4,
  version: 1,
  subject: "Interview invitation",
  sender: "Careers <careers@example.test>",
  sent_at: "2026-12-29T09:00:00Z",
  preview: "We invite you to an interview.",
  extracted_company: "Fictional Northwind Labs",
  extracted_role: "Backend Intern",
  application_reference: "WW-123",
  suggested_status: "interview",
  warnings: [],
  state: "pending",
  application_id: null,
  before_status: null,
  confirmed_status: null,
  application_version: null,
  reviewed_at: null,
  created_at: "2026-12-30T09:00:00Z",
};
const candidate = {
  application,
  reasons: ["Company matches", "Role matches"],
  warnings: [],
  status_update_blocked: false,
};
const detail = {
  email,
  candidates: [candidate],
  recommended_application_id: application.id,
  more_candidates: false,
};
const file = () =>
  new File(
    ["From: a@example.test\nSubject: Interview\n\nInvitation"],
    "interview.eml",
    { type: "message/rfc822" },
  );

beforeEach(() =>
  setSession({
    access_token: "access",
    refresh_token: "refresh",
    expires_in: 900,
    refresh_expires_in: 3600,
  }),
);

test("upload preserves .eml bytes and only explicit reviewed confirmation updates the tracker", async () => {
  const onConfirmed = vi.fn();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/confirm")) return json({ ...email, state: "confirmed" });
    if (init?.method === "POST") return json(email, 201);
    if (url.endsWith("/4")) return json(detail);
    return json([email]);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={onConfirmed} />);
  expect(fetcher).not.toHaveBeenCalled();
  const selected = file();
  await user.upload(screen.getByLabelText("Choose .eml file"), selected);
  await screen.findByRole("dialog", { name: "Review email update" });
  await screen.findByText("We invite you to an interview.");
  expect(fetcher.mock.calls[0][1]?.body).toBe(selected);
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get("Content-Type"),
  ).toBe("message/rfc822");
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get("Authorization"),
  ).toBe("Bearer access");
  expect(fetcher.mock.calls.some(([url]) => url.endsWith("/confirm"))).toBe(
    false,
  );
  expect(
    screen.getByRole("button", { name: "Confirm email update" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(
    screen.getByRole("button", { name: "Confirm email update" }),
  );
  await waitFor(() => expect(onConfirmed).toHaveBeenCalledOnce());
  const confirmation = fetcher.mock.calls.find(([url]) =>
    url.endsWith("/confirm"),
  )!;
  expect(JSON.parse(String(confirmation[1]?.body))).toEqual({
    version: 1,
    application_id: 7,
    application_version: 3,
    status: "interview",
    acknowledge_conflict: true,
  });
});

test("ambiguous same-company candidates require an explicit role choice", async () => {
  const second = {
    ...candidate,
    application: { ...application, id: 8, role: "Frontend Intern" },
  };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return json(email, 201);
    if (url.endsWith("/4"))
      return json({
        ...detail,
        candidates: [candidate, second],
        recommended_application_id: null,
      });
    return json([email]);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={vi.fn()} />);
  await user.upload(screen.getByLabelText("Choose .eml file"), file());
  const selection = await screen.findByLabelText(
    "Match to an existing application",
  );
  expect(selection).toHaveValue("");
  expect(screen.getByRole("checkbox")).toBeDisabled();
  await user.selectOptions(selection, "8");
  await user.click(screen.getByRole("checkbox"));
  expect(
    screen.getByRole("button", { name: "Confirm email update" }),
  ).toBeEnabled();
});

test("stale confirmation requires fresh preview and a new review acknowledgement", async () => {
  let changed = false;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/confirm")) {
      changed = true;
      return json({ detail: "Resource has changed" }, 409);
    }
    if (init?.method === "POST") return json(email, 201);
    if (url.endsWith("/4"))
      return json({
        ...detail,
        candidates: [
          {
            ...candidate,
            application: { ...application, version: changed ? 4 : 3 },
          },
        ],
      });
    return json([email]);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={vi.fn()} />);
  await user.upload(screen.getByLabelText("Choose .eml file"), file());
  await screen.findByText("We invite you to an interview.");
  await user.click(screen.getByRole("checkbox"));
  await user.click(
    screen.getByRole("button", { name: "Confirm email update" }),
  );
  await screen.findByRole("alert");
  expect(
    screen.getByRole("button", { name: "Confirm email update" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
  expect(
    screen.getByRole("button", { name: "Confirm email update" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(
    screen.getByRole("button", { name: "Confirm email update" }),
  );
  const calls = fetcher.mock.calls.filter(([url]) => url.endsWith("/confirm"));
  expect(JSON.parse(String(calls.at(-1)![1]?.body)).application_version).toBe(
    4,
  );
});

test("older email can keep the current status and never enables a rollback option", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json(email, 201);
      if (url.endsWith("/4"))
        return json({
          ...detail,
          email: { ...email, suggested_status: "applied" },
          candidates: [
            {
              ...candidate,
              application: { ...application, status: "interview" },
              status_update_blocked: true,
              warnings: ["A newer email was confirmed."],
            },
          ],
        });
      return json([email]);
    }),
  );
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={vi.fn()} />);
  await user.upload(screen.getByLabelText("Choose .eml file"), file());
  const status = await screen.findByLabelText("After confirmation");
  await waitFor(() => expect(status).toHaveValue("interview"));
  expect(screen.getByRole("option", { name: "Applied" })).toBeDisabled();
  expect(screen.getByText("A newer email was confirmed.")).toBeInTheDocument();
});

test("unknown status needs a choice and email markup is displayed as text", async () => {
  const untrusted =
    '<img src="https://tracking.example.test/open" onerror="alert(1)">';
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json(email, 201);
      if (url.endsWith("/4"))
        return json({
          ...detail,
          email: { ...email, suggested_status: null, preview: untrusted },
        });
      return json([email]);
    }),
  );
  const user = userEvent.setup();
  const { container } = render(<EmailImports onConfirmed={vi.fn()} />);
  await user.upload(screen.getByLabelText("Choose .eml file"), file());
  await screen.findByText(untrusted);
  await waitFor(() =>
    expect(
      screen.getByLabelText("Match to an existing application"),
    ).toHaveValue("7"),
  );
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByLabelText("After confirmation")).toHaveValue("");
  expect(screen.getByRole("checkbox")).toBeDisabled();
  await user.selectOptions(
    screen.getByLabelText("After confirmation"),
    "rejected",
  );
  await waitFor(() => expect(screen.getByRole("checkbox")).toBeEnabled());
});

test("oversized files are rejected before a network request", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={vi.fn()} />);
  await user.upload(
    screen.getByLabelText("Choose .eml file"),
    new File(["x".repeat(256 * 1024 + 1)], "large.eml", {
      type: "message/rfc822",
    }),
  );
  await screen.findByRole("alert");
  expect(fetcher).not.toHaveBeenCalled();
});

test("saved review history can be deleted without calling an application update", async () => {
  const confirmed = {
    ...email,
    state: "confirmed",
    version: 2,
    before_status: "applied",
    confirmed_status: "interview",
  };
  const onConfirmed = vi.fn();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/4")) return json({ ...detail, email: confirmed });
    return json([confirmed]);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<EmailImports onConfirmed={onConfirmed} />);
  await user.click(screen.getByRole("button", { name: "Show imports" }));
  await user.selectOptions(
    screen.getByLabelText("Email review status"),
    "confirmed",
  );
  await user.click(await screen.findByRole("button", { name: "View review" }));
  await screen.findByText("Confirmed: Applied → Interview.");
  await user.click(screen.getByRole("button", { name: "Delete import" }));
  await user.click(screen.getByRole("button", { name: "Confirm deletion" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, init]) =>
          url.endsWith("/4?version=2") && init?.method === "DELETE",
      ),
    ).toBe(true),
  );
  expect(onConfirmed).not.toHaveBeenCalled();
});
