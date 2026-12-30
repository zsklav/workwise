import { beforeEach, expect, test, vi } from "vitest";
import {
  Capture,
  correlate,
  payloadOf,
  serverOrigin,
} from "../../extension/core.js";
import greenhouse from "../../extension/fixtures/greenhouse.html?raw";
import lever from "../../extension/fixtures/lever.html?raw";

beforeEach(() => {
  document.body.innerHTML = "";
});
const load = (html) => {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  document.head.innerHTML = parsed.head.innerHTML;
};

test.each([
  [
    greenhouse,
    "https://job-boards.greenhouse.io/northwind/jobs/123",
    "Backend Intern",
    "Fictional Northwind Labs",
  ],
  [
    lever,
    "https://jobs.lever.co/orbit/job-123/apply",
    "Frontend Engineer",
    "Fictional Orbit Studio",
  ],
])(
  "extracts a role before a generic receipt and does not initially infer submission",
  (html, url, role, company) => {
    load(html);
    const result = Capture.extract(document, url);
    expect(result).toMatchObject({ role, company });
    expect(Capture.confirmation(document)).toBe(false);
    document.querySelector('script[type="application/ld+json"]').remove();
    document.querySelectorAll("h1,h2").forEach((node) => node.remove());
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div role="status">Your application has been successfully submitted.</div>',
    );
    expect(Capture.confirmation(document)).toBe(true);
    expect(Capture.extract(document, url)).toBeNull();
  },
);

test.each([
  "Thank you for subscribing!",
  "Your application could not be submitted.",
  "Submit application",
  "Your application has not been submitted.",
])("does not mistake unrelated/failed content for success: %s", (text) => {
  document.body.innerHTML = `<h1>${text}</h1>`;
  expect(Capture.confirmation(document)).toBe(false);
});

test("hidden success messages and listings with multiple uncorrelated jobs are ignored", () => {
  document.body.innerHTML =
    '<div role="status" hidden>Thank you for applying!</div><script type="application/ld+json">[{"@type":"JobPosting","title":"One"},{"@type":"JobPosting","title":"Two"}]</script>';
  expect(Capture.confirmation(document)).toBe(false);
  expect(Capture.extract(document, "https://example.org/jobs")).toBeNull();
  document.body.innerHTML =
    '<div style="display:none"><h1>Thank you for applying!</h1></div>';
  expect(Capture.confirmation(document)).toBe(false);
});

test("sanitizes captured URLs, retains role IDs and rejects dangerous links", () => {
  expect(
    Capture.canonicalUrl(
      "https://jobs.lever.co/demo/123/apply?utm_source=a&token=secret#form",
    ),
  ).toBe("https://jobs.lever.co/demo/123");
  expect(
    Capture.canonicalUrl(
      "https://job-boards.greenhouse.io/embed/job_app?for=demo&token=123&utm_source=a",
    ),
  ).toContain("for=demo&token=123");
  expect(() => Capture.canonicalUrl("javascript:alert(1)")).toThrow();
  expect(() =>
    Capture.canonicalUrl("https://name:password@example.org/job"),
  ).toThrow();
  expect(() => serverOrigin("http://public.example.org")).toThrow();
  expect(() => serverOrigin("https://example.org/path")).toThrow();
  expect(serverOrigin("http://localhost:8001")).toBe("http://localhost:8001");
});

test("a receipt correlates only with a recent same-role same-origin draft", () => {
  const draft = {
    state: "draft",
    captured_at: Date.now(),
    page_origin: "https://jobs.lever.co",
    job_url: "https://jobs.lever.co/demo/123",
  };
  expect(
    correlate(draft, { page_url: "https://jobs.lever.co/demo/123/apply" }),
  ).toBe(draft);
  expect(
    correlate(draft, { page_url: "https://jobs.lever.co/demo/456" }),
  ).toBeNull();
  expect(
    correlate(draft, { page_url: "https://other.example/confirmation" }),
  ).toBeNull();
  expect(
    correlate(draft, { page_url: "https://jobs.lever.co/confirmation" }),
  ).toBeNull();
  expect(
    correlate({ ...draft, captured_at: 0 }, { page_url: draft.job_url }),
  ).toBeNull();
});

test("unconfirmed captures remain Saved unless the user explicitly chooses Applied", () => {
  document.body.innerHTML =
    '<h1>Platform Engineer</h1><input name="password" value="private-form-answer">';
  const generic = Capture.extract(document, "https://example.org/job");
  expect(generic).toMatchObject({ role: "Platform Engineer", company: "" });
  expect(JSON.stringify(generic)).not.toContain("private-form-answer");
  const fields = {
    company: "Demo",
    role: "Engineer",
    job_url: "https://example.org/job",
    status: "saved",
  };
  expect(payloadOf({ fields })).toMatchObject({
    status: "saved",
    submission_detected: false,
  });
  expect(payloadOf({ fields: { ...fields, status: "applied" } })).toMatchObject(
    { status: "applied", submission_detected: false },
  );
});

function browserMock() {
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const area = () => {
    const values = {};
    return {
      values,
      get: vi.fn(async (key) => ({
        [key]: values[key] ? copy(values[key]) : undefined,
      })),
      set: vi.fn(async (incoming) => Object.assign(values, copy(incoming))),
      remove: vi.fn(async (key) => {
        delete values[key];
      }),
      setAccessLevel: vi.fn(async () => {}),
    };
  };
  const local = area(),
    session = area();
  return {
    storage: { local, session },
    runtime: {
      id: "test-extension",
      getURL: (path) => `chrome-extension://test-extension/${path}`,
      onMessage: { addListener: vi.fn() },
    },
    permissions: {
      contains: vi.fn(async () => true),
      onRemoved: { addListener: vi.fn() },
    },
    scripting: {
      executeScript: vi.fn(async () => {}),
      unregisterContentScripts: vi.fn(async () => {}),
      registerContentScripts: vi.fn(async () => {}),
      getRegisteredContentScripts: vi.fn(async () => []),
    },
    tabs: {
      create: vi.fn(),
      get: vi.fn(),
      onRemoved: { addListener: vi.fn() },
    },
    action: {
      setBadgeText: vi.fn(async () => {}),
      setBadgeBackgroundColor: vi.fn(async () => {}),
    },
  };
}
const popup = {
  id: "test-extension",
  url: "chrome-extension://test-extension/popup.html",
};
const content = (tabId = 1) => ({
  id: "test-extension",
  tab: { id: tabId },
  frameId: 0,
  url: "https://jobs.lever.co/demo/123",
});
const event = {
  type: "CAPTURE",
  page_url: "https://jobs.lever.co/demo/123",
  job: {
    company: "Demo",
    role: "Engineer",
    job_url: "https://jobs.lever.co/demo/123",
  },
  confirmed: false,
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });

async function worker() {
  vi.resetModules();
  return (await import("../../extension/background.js")).handle;
}

test("worker keeps tab drafts separate and refuses content-script access to sessions", async () => {
  const chrome = browserMock();
  vi.stubGlobal("chrome", chrome);
  const handle = await worker();
  await handle(event, content(1));
  await handle(
    {
      ...event,
      page_url: "https://jobs.lever.co/demo/456",
      job: {
        ...event.job,
        role: "Designer",
        job_url: "https://jobs.lever.co/demo/456",
      },
    },
    { ...content(2), url: "https://jobs.lever.co/demo/456" },
  );
  await handle({ ...event, confirmed: true, job: null }, content(1));
  const state = await handle({ type: "LOAD" }, popup);
  expect(state.drafts).toHaveLength(2);
  expect(
    state.drafts.find((draft) => draft.role === "Engineer").confirmed_at,
  ).toBeTruthy();
  expect(
    state.drafts.find((draft) => draft.role === "Designer").confirmed_at,
  ).toBeUndefined();
  await expect(handle({ type: "LOAD" }, content(1))).rejects.toThrow(
    "Untrusted",
  );
  await expect(handle(event, { ...content(), frameId: 1 })).rejects.toThrow(
    "Untrusted",
  );
  expect(chrome.storage.local.setAccessLevel).toHaveBeenCalledWith({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  expect(state).not.toHaveProperty("tokens");
  chrome.storage.local.values.workwise.drafts[0].captured_at = 0;
  expect((await handle({ type: "LOAD" }, popup)).drafts).toHaveLength(1);
  expect(chrome.storage.local.values.workwise.drafts).toHaveLength(1);
});

test("offline saves survive a worker restart, keep the retry key, and cannot cross accounts", async () => {
  const chrome = browserMock();
  vi.stubGlobal("chrome", chrome);
  let user = 2,
    saves = 0;
  const fetcher = vi.fn(async (url, init) => {
    if (url.endsWith("/auth/login"))
      return json({
        access_token: "private-access",
        refresh_token: "private-refresh",
      });
    if (url.endsWith("/auth/me"))
      return json({ id: user, username: `candidate_${user}` });
    if (url.endsWith("/external-applications")) {
      saves++;
      if (saves === 1) throw new TypeError("Offline");
      return json({ id: 45 });
    }
    throw new Error("Unexpected fixture route");
  });
  vi.stubGlobal("fetch", fetcher);
  let handle = await worker();
  await handle(
    { type: "LOGIN", username: "candidate", password: "password-value" },
    popup,
  );
  await handle(event, content());
  const draft = (await handle({ type: "LOAD" }, popup)).drafts[0];
  await expect(
    handle({ type: "SAVE", id: draft.id, fields: draft.fields }, popup),
  ).rejects.toThrow("unreachable");
  const pending = (await handle({ type: "LOAD" }, popup)).drafts[0];
  expect(pending.state).toBe("pending");
  expect(JSON.stringify(chrome.storage.local.values)).not.toMatch(
    /private-access|private-refresh|password-value/,
  );
  user = 3;
  await handle(
    { type: "LOGIN", username: "other", password: "password-value" },
    popup,
  );
  expect((await handle({ type: "LOAD" }, popup)).drafts).toHaveLength(0);
  await expect(handle({ type: "SAVE", id: draft.id }, popup)).rejects.toThrow(
    "unavailable",
  );
  user = 2;
  await handle(
    { type: "LOGIN", username: "candidate", password: "password-value" },
    popup,
  );
  handle = await worker();
  await handle({ type: "SAVE", id: draft.id, fields: draft.fields }, popup);
  const requests = fetcher.mock.calls.filter(([url]) =>
    url.endsWith("/external-applications"),
  );
  expect(requests).toHaveLength(2);
  expect(requests[0][1].headers["Idempotency-Key"]).toBe(
    requests[1][1].headers["Idempotency-Key"],
  );
  expect(requests[0][1].body).toBe(requests[1][1].body);
  expect((await handle({ type: "LOAD" }, popup)).drafts[0]).toMatchObject({
    state: "saved",
    saved_id: 45,
  });
});
