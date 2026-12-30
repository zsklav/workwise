import { beforeEach, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ExternalTracker from "./ExternalTracker";
import { setSession } from "./api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const item = {
  id: 1,
  version: 2,
  company: "External Studio",
  role: "Backend Intern",
  location: "Remote",
  job_url: "https://example.org/job",
  source: "browser_capture",
  submission_detected: true,
  status: "applied",
  applied_on: "2026-12-30",
  notes: "Contact recruiter on Friday",
  created_at: "2026-12-30T09:00:00Z",
  updated_at: "2026-12-30T09:00:00Z",
};
beforeEach(() =>
  setSession({
    access_token: "access",
    refresh_token: "refresh",
    expires_in: 900,
    refresh_expires_in: 3600,
  }),
);

test("external status filtering sends a private bounded read and preserves source labels", async () => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
    json([item]),
  );
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<ExternalTracker />);
  await screen.findByRole("heading", { name: "Backend Intern" });
  expect(screen.getByText("Browser capture")).toBeInTheDocument();
  expect(screen.getByText(/User-reviewed record/)).toBeInTheDocument();
  await user.selectOptions(
    screen.getByLabelText("Filter external status"),
    "interview",
  );
  await waitFor(() =>
    expect(fetcher.mock.calls.at(-1)![0]).toContain("status=interview"),
  );
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get("Authorization"),
  ).toBe("Bearer access");
});

test("manual creation uses a stable retry key and starts as Saved", async () => {
  let attempts = 0;
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      attempts++;
      if (attempts === 1) throw new TypeError("Offline");
      return json(item, 201);
    }
    return json([]);
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<ExternalTracker />);
  await user.selectOptions(
    screen.getByLabelText("Filter external status"),
    "interview",
  );
  await user.click(screen.getByRole("button", { name: "Add application" }));
  await user.type(
    screen.getByLabelText("Company", { exact: true }),
    "External Studio",
  );
  await user.type(
    screen.getByLabelText("Role", { exact: true }),
    "Backend Intern",
  );
  await user.type(screen.getByLabelText("Job URL"), "https://example.org/job");
  await user.click(screen.getByRole("button", { name: "Add to tracker" }));
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: "Add to tracker" }));
  await screen.findByText("Tracker updated.");
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([, init]) => !init?.method).at(-1)![0],
    ).not.toContain("status="),
  );
  const writes = fetcher.mock.calls.filter(
    ([, init]) => init?.method === "POST",
  );
  expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({
    source: "manual",
    status: "saved",
    submission_detected: false,
  });
  expect(new Headers(writes[0][1]?.headers).get("Idempotency-Key")).toBe(
    new Headers(writes[1][1]?.headers).get("Idempotency-Key"),
  );
});

test("stale edits show conflict guidance and removing a record requires explicit confirmation", async () => {
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT"
      ? json({ detail: "Conflict" }, 409)
      : init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : json([item]),
  );
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<ExternalTracker />);
  await user.click(
    await screen.findByRole("button", {
      name: "Edit Backend Intern at External Studio",
    }),
  );
  await user.selectOptions(
    screen.getByLabelText("Status", { exact: true }),
    "interview",
  );
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByText(/This record changed or matches an existing role/);
  const update = fetcher.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(JSON.parse(String(update[1]?.body))).toMatchObject({
    version: 2,
    status: "interview",
  });
  await user.click(screen.getByRole("button", { name: "Close dialog" }));
  await user.click(
    screen.getByRole("button", {
      name: "Remove Backend Intern at External Studio",
    }),
  );
  expect(
    fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE"),
  ).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Remove application" }));
  await screen.findByText("Application removed from your tracker.");
  expect(
    fetcher.mock.calls.find(([, init]) => init?.method === "DELETE")![0],
  ).toBe("/v1/external-applications/1?version=2");
});
