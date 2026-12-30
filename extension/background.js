import {
  Capture,
  correlate,
  payloadOf,
  sameJob,
  serverOrigin,
} from "./core.js";

const DEFAULT_SERVER = "http://127.0.0.1:8001";
const MAX_DRAFTS = 50,
  WEEK = 7 * 86400000;
let lock = Promise.resolve(),
  refreshing = null;
const ready = chrome.storage.local.setAccessLevel({
  accessLevel: "TRUSTED_CONTEXTS",
});
const trusted = (sender) =>
  sender.id === chrome.runtime.id &&
  sender.url?.startsWith(chrome.runtime.getURL("popup.html"));

async function state() {
  await ready;
  const value = (await chrome.storage.local.get("workwise")).workwise || {};
  return { server: DEFAULT_SERVER, drafts: [], tabs: {}, manual: {}, ...value };
}
async function persist(value) {
  await chrome.storage.local.set({ workwise: value });
}
async function session() {
  return (await chrome.storage.session.get("session")).session;
}
async function setSession(value) {
  if (value) await chrome.storage.session.set({ session: value });
  else await chrome.storage.session.remove("session");
}

class ApiError extends Error {
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}
async function request(server, path, init = {}) {
  let response;
  try {
    response = await fetch(server + "/v1" + path, {
      ...init,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(
      0,
      "WorkWise is unreachable. Your reviewed draft is kept locally; retry when connected.",
    );
  }
  if (!response.ok) {
    let detail;
    try {
      detail = (await response.json()).detail;
    } catch {
      /* fallback */
    }
    throw new ApiError(
      response.status,
      typeof detail === "string"
        ? detail
        : response.status === 429
          ? "Too many requests. Please retry later."
          : `WorkWise returned ${response.status}. Check your details and try again.`,
    );
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new ApiError(
      0,
      "The configured server did not return API JSON. Check the WorkWise server URL.",
    );
  }
}
async function authenticated(value, path, init) {
  let auth = await session();
  if (!auth || auth.server !== value.server)
    throw new ApiError(401, "Sign in to this WorkWise server before saving.");
  const send = (token) =>
    request(value.server, path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  try {
    return await send(auth.tokens.access_token);
  } catch (error) {
    if (error.status !== 401) throw error;
    try {
      refreshing ||= request(value.server, "/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: auth.tokens.refresh_token }),
      }).finally(() => {
        refreshing = null;
      });
      const tokens = await refreshing;
      const current = await session();
      if (current?.id !== auth.id) throw new Error("Session changed");
      auth = { ...auth, tokens };
      await setSession(auth);
      return await send(tokens.access_token);
    } catch {
      await setSession(null);
      throw new ApiError(
        401,
        "Your session ended. Sign in again; your reviewed draft is still saved locally.",
      );
    }
  }
}
async function allowed(value, sender, pageUrl) {
  if (!sender.tab || sender.frameId !== 0 || sender.id !== chrome.runtime.id)
    return false;
  const page = new URL(pageUrl),
    actual = new URL(sender.url);
  if (
    !["http:", "https:"].includes(page.protocol) ||
    page.origin !== actual.origin
  )
    return false;
  const manual = value.manual[sender.tab.id];
  return (
    (manual?.origin === page.origin && Date.now() - manual.at < 2 * 3600000) ||
    (Capture.supported(pageUrl) &&
      (await chrome.permissions.contains({ origins: [page.origin + "/*"] })))
  );
}
async function inject(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["capture.js", "content.js"],
  });
}
async function register(origin) {
  if (
    !Capture.supported(origin) ||
    !(await chrome.permissions.contains({ origins: [origin + "/*"] }))
  )
    throw new Error("Enable a supported Greenhouse or Lever origin first.");
  const id = new URL(origin).hostname.replaceAll(".", "_");
  await chrome.scripting
    .unregisterContentScripts({ ids: [id] })
    .catch(() => {});
  await chrome.scripting.registerContentScripts([
    {
      id,
      matches: [origin + "/*"],
      js: ["capture.js", "content.js"],
      runAt: "document_idle",
      allFrames: false,
      persistAcrossSessions: true,
    },
  ]);
}

export async function handle(message, sender) {
  const value = await state();
  const retained = value.drafts.filter(
    (draft) => Date.now() - draft.captured_at < WEEK,
  );
  if (retained.length !== value.drafts.length) {
    value.drafts = retained;
    await persist(value);
  }
  if (!trusted(sender)) {
    if (
      !["CAPTURE", "OPEN_PREVIEW"].includes(message.type) ||
      !(await allowed(value, sender, message.page_url || sender.url))
    )
      throw new Error("Untrusted capture request.");
    if (message.type === "OPEN_PREVIEW") {
      const draftId = value.tabs[sender.tab.id];
      await chrome.tabs.create({
        url:
          chrome.runtime.getURL("popup.html") +
          (draftId ? `?draft=${encodeURIComponent(draftId)}` : ""),
      });
      return {};
    }
    const auth = await session();
    const owner = auth?.server === value.server ? auth.user.id : null;
    let draft = value.drafts.find(
      (item) => item.id === value.tabs[sender.tab.id],
    );
    if (
      draft?.owner != null &&
      (draft.owner !== owner || draft.server !== value.server)
    )
      draft = undefined;
    const job = message.job && {
      company: Capture.clean(message.job.company),
      role: Capture.clean(message.job.role),
      location: Capture.clean(message.job.location),
      job_url: Capture.canonicalUrl(message.job.job_url),
    };
    // Only capture a role URL from the same origin; no arbitrary cross-site association.
    if (job && new URL(job.job_url).origin !== new URL(message.page_url).origin)
      return {};
    const previousDraftId = draft?.id;
    if (job?.role && (!draft || !sameJob(draft, job))) {
      draft = {
        id: crypto.randomUUID(),
        ...job,
        captured_at: Date.now(),
        page_origin: new URL(message.page_url).origin,
        owner,
        server: owner == null ? null : value.server,
        state: "draft",
        fields: { ...job, status: "saved", applied_on: "", notes: "" },
      };
      if (value.drafts.length >= MAX_DRAFTS) {
        const evict = value.drafts.findLastIndex(
          (item) => item.state === "saved" || item.state === "draft",
        );
        if (evict < 0)
          throw new Error(
            "Local draft limit reached. Sync or discard a pending capture before adding more.",
          );
        value.drafts.splice(evict, 1);
      }
      value.drafts.unshift(draft);
      value.tabs[sender.tab.id] = draft.id;
    }
    if (
      message.confirmed &&
      previousDraftId === draft?.id &&
      correlate(draft, { page_url: message.page_url, job })
    ) {
      // Do not modify a reviewed/queued request payload; its retry must stay identical.
      if (draft.state === "draft") {
        draft.confirmed_at ||= new Date().toISOString();
        draft.fields.status = "applied";
        draft.fields.applied_on = draft.confirmed_at.slice(0, 10);
      }
      await chrome.action.setBadgeText({ tabId: sender.tab.id, text: "1" });
      await chrome.action.setBadgeBackgroundColor({
        tabId: sender.tab.id,
        color: "#173e32",
      });
    }
    await persist(value);
    return { detected: Boolean(draft?.confirmed_at) };
  }
  if (message.type === "LOAD") {
    const auth = await session();
    return {
      server: value.server,
      user: auth?.server === value.server ? auth.user : null,
      active: value.tabs[message.tabId],
      drafts: value.drafts.filter(
        (item) =>
          item.owner == null ||
          (item.owner === auth?.user.id && item.server === value.server),
      ),
    };
  }
  if (message.type === "SET_SERVER") {
    const origin = serverOrigin(message.server);
    if (!(await chrome.permissions.contains({ origins: [origin + "/*"] })))
      throw new Error("Grant access to this WorkWise server first.");
    if (origin !== value.server) await setSession(null);
    value.server = origin;
    await persist(value);
    return {};
  }
  if (message.type === "LOGIN") {
    const tokens = await request(value.server, "/auth/login", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "password",
        username: String(message.username).slice(0, 100),
        password: String(message.password).slice(0, 128),
      }),
    });
    const user = await request(value.server, "/auth/me", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    await setSession({
      id: crypto.randomUUID(),
      server: value.server,
      user,
      tokens,
    });
    return { user };
  }
  if (message.type === "DISCONNECT") {
    await setSession(null);
    return {};
  }
  if (message.type === "ENABLE" || message.type === "CAPTURE_NOW") {
    const tab = await chrome.tabs.get(message.tabId);
    const origin = new URL(tab.url).origin;
    if (!["http:", "https:"].includes(new URL(tab.url).protocol))
      throw new Error("Open a job web page first.");
    if (message.type === "ENABLE") await register(origin);
    else {
      value.manual[tab.id] = { origin, at: Date.now() };
      await persist(value);
    }
    await inject(tab.id);
    return {};
  }
  if (message.type === "DISCARD") {
    const auth = await session();
    const item = value.drafts.find((draft) => draft.id === message.id);
    if (
      item?.owner != null &&
      (item.owner !== auth?.user.id || item.server !== value.server)
    )
      throw new Error("This draft belongs to another account.");
    value.drafts = value.drafts.filter((draft) => draft.id !== message.id);
    await persist(value);
    return {};
  }
  if (message.type === "SAVE") {
    const auth = await session();
    if (!auth || auth.server !== value.server)
      throw new ApiError(401, "Sign in before saving this draft.");
    const draft = value.drafts.find((item) => item.id === message.id);
    if (
      !draft ||
      (draft.owner != null &&
        (draft.owner !== auth.user.id || draft.server !== value.server))
    )
      throw new Error("This draft is unavailable for the current account.");
    if (draft.state === "saved") return { saved: draft.saved_id };
    const fields = message.fields || draft.fields;
    const payload = payloadOf({ ...draft, fields });
    const body = JSON.stringify(payload);
    if (draft.pending?.body !== body)
      draft.pending = { body, key: crypto.randomUUID() };
    draft.fields = fields;
    draft.owner = auth.user.id;
    draft.server = value.server;
    draft.state = "pending";
    await persist(value); // Durable before network I/O; never report success early.
    try {
      const item = await authenticated(value, "/external-applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": draft.pending.key,
        },
        body: draft.pending.body,
      });
      draft.state = "saved";
      draft.saved_id = item.id;
      delete draft.pending;
      await persist(value);
      return { saved: item.id };
    } catch (error) {
      draft.state =
        error.status === 0 ||
        error.status === 401 ||
        error.status === 429 ||
        error.status >= 500
          ? "pending"
          : "review";
      await persist(value);
      throw error;
    }
  }
  throw new Error("Unknown extension action.");
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Serial storage operations prevent two tabs from dropping each other's drafts.
  const operation = lock.then(() => handle(message, sender));
  lock = operation.catch(() => {});
  operation.then(
    (data) => reply({ ok: true, ...data }),
    (error) =>
      reply({
        ok: false,
        error: error.message || "The extension could not complete this action.",
      }),
  );
  return true;
});
chrome.permissions.onRemoved.addListener(() => {
  lock = lock
    .then(async () => {
      const value = await state();
      value.manual = {};
      await persist(value);
      const scripts = await chrome.scripting.getRegisteredContentScripts();
      for (const script of scripts)
        if (!(await chrome.permissions.contains({ origins: script.matches })))
          await chrome.scripting.unregisterContentScripts({ ids: [script.id] });
    })
    .catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => {
  lock = lock
    .then(async () => {
      const value = await state();
      delete value.tabs[tabId];
      delete value.manual[tabId];
      await persist(value);
    })
    .catch(() => {});
});
