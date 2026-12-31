import { beforeEach, expect, test, vi } from "vitest";
import { api, onSessionExpired, setSession } from "./api";

const session = {
  access_token: "old",
  refresh_token: "refresh-old",
  expires_in: 900,
  refresh_expires_in: 3600,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  setSession(null);
  onSessionExpired(() => {});
});

test("parallel private requests share one rotating refresh and retry with the new token", async () => {
  setSession(session);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/refresh")) {
      await gate;
      return json({
        ...session,
        access_token: "new",
        refresh_token: "refresh-new",
      });
    }
    return new Headers(init?.headers).get("Authorization") === "Bearer new"
      ? json({ ok: true })
      : json({}, 401);
  });
  vi.stubGlobal("fetch", fetcher);
  const one = api("/private-one", {}, true),
    two = api("/private-two", {}, true);
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/refresh")),
    ).toHaveLength(1),
  );
  release();
  expect(await Promise.all([one, two])).toEqual([{ ok: true }, { ok: true }]);
  expect(fetcher).toHaveBeenCalledTimes(5);
});

test("a rejected refreshed token ends the session without an infinite retry", async () => {
  setSession(session);
  const expired = vi.fn();
  onSessionExpired(expired);
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith("/refresh")
      ? json({ ...session, access_token: "new" })
      : json({}, 401),
  );
  vi.stubGlobal("fetch", fetcher);
  await expect(api("/private", {}, true)).rejects.toMatchObject({
    status: 401,
  });
  expect(expired).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledTimes(3);
  await expect(api("/private", {}, true)).rejects.toMatchObject({
    status: 401,
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("a refresh response cannot restore a session after local sign out", async () => {
  setSession(session);
  let release!: (response: Response) => void;
  const gate = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith("/refresh") ? gate : json({}, 401),
  );
  vi.stubGlobal("fetch", fetcher);
  const pending = api("/private", {}, true);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  setSession(null);
  release(json({ ...session, access_token: "new" }));
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("binary email bodies and their explicit content type survive authentication refresh", async () => {
  setSession(session);
  const file = new File(
    ["From: a@example.test\nSubject: Test\n\nBody"],
    "mail.eml",
    { type: "message/rfc822" },
  );
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/refresh"))
      return json({ ...session, access_token: "new" });
    return new Headers(init?.headers).get("Authorization") === "Bearer new"
      ? json({ id: 1 })
      : json({}, 401);
  });
  vi.stubGlobal("fetch", fetcher);
  await expect(
    api(
      "/email-imports",
      {
        method: "POST",
        body: file,
        headers: { "Content-Type": "message/rfc822" },
      },
      true,
    ),
  ).resolves.toEqual({ id: 1 });
  const uploads = fetcher.mock.calls.filter(([url]) =>
    url.endsWith("/email-imports"),
  );
  expect(uploads).toHaveLength(2);
  for (const [, init] of uploads) {
    expect(init?.body).toBe(file);
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "message/rfc822",
    );
  }
});

test("public reads do not send bearer credentials and validation errors omit input values", async () => {
  setSession(session);
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
    json(
      {
        detail: [
          {
            loc: ["body", "username"],
            msg: "Invalid username",
            input: "private-value",
          },
        ],
      },
      422,
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  await expect(api("/jobs")).rejects.toThrow("username: Invalid username");
  const init = fetcher.mock.calls[0][1] as RequestInit;
  expect(new Headers(init.headers).has("Authorization")).toBe(false);
});
