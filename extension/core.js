import "./capture.js";
export const Capture = globalThis.WorkWiseCapture;

export function serverOrigin(value) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))
  )
    throw new Error(
      "Use an HTTPS server origin, or http://localhost:8001 for local development.",
    );
  return url.origin;
}

export function payloadOf(draft) {
  const fields = draft.fields || draft;
  const company = Capture.clean(fields.company),
    role = Capture.clean(fields.role);
  if (!company || !role)
    throw new Error(
      "Company and role are required. Review the capture before saving.",
    );
  const status = [
    "saved",
    "applied",
    "assessment",
    "interview",
    "offer",
    "rejected",
    "withdrawn",
  ].includes(fields.status)
    ? fields.status
    : "saved";
  return {
    company,
    role,
    location: Capture.clean(fields.location) || null,
    job_url: Capture.canonicalUrl(fields.job_url),
    source: "browser_capture",
    submission_detected: Boolean(draft.confirmed_at),
    status,
    applied_on: fields.applied_on || null,
    notes: Capture.clean(fields.notes, 4000) || null,
  };
}

export function correlate(previous, event, now = Date.now()) {
  // Receipts without job details are linked only to a recent draft from THIS tab.
  // The caller additionally checks frame, origin and optional site permission.
  if (
    !previous ||
    previous.state === "saved" ||
    now - previous.captured_at > 2 * 60 * 60 * 1000
  )
    return null;
  if (new URL(previous.page_origin).origin !== new URL(event.page_url).origin)
    return null;
  if (event.job && Capture.canonicalUrl(event.job.job_url) !== previous.job_url)
    return null;
  const page = new URL(Capture.canonicalUrl(event.page_url)),
    job = new URL(previous.job_url);
  if (
    page.href !== job.href &&
    !(job.pathname !== "/" && page.pathname.startsWith(job.pathname + "/"))
  )
    return null;
  return previous;
}

export function sameJob(a, b) {
  return (
    a.job_url === b.job_url &&
    a.role.toLowerCase() === b.role.toLowerCase() &&
    (!a.company ||
      !b.company ||
      a.company.toLowerCase() === b.company.toLowerCase())
  );
}
