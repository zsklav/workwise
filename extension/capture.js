/* Shared pure extractor. This file also runs as a classic isolated-world content script. */
globalThis.WorkWiseCapture = (() => {
  const hosts = new Set([
    "boards.greenhouse.io",
    "job-boards.greenhouse.io",
    "boards.eu.greenhouse.io",
    "jobs.lever.co",
    "jobs.eu.lever.co",
  ]);
  const clean = (value, max = 200) =>
    typeof value === "string"
      ? value.replace(/\s+/g, " ").trim().slice(0, max)
      : "";
  function canonicalUrl(value, base) {
    const url = new URL(value, base);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      value.includes("\\")
    )
      throw new Error("Use an http(s) job URL without embedded credentials.");
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    if (
      ["jobs.lever.co", "jobs.eu.lever.co"].includes(url.hostname) &&
      url.pathname.endsWith("/apply")
    )
      url.pathname = url.pathname.slice(0, -6);
    const allowed = new Set(["gh_jid", "jobid", "job_id", "id"]);
    if (
      url.hostname === "greenhouse.io" ||
      url.hostname.endsWith(".greenhouse.io")
    ) {
      allowed.add("for");
      allowed.add("token");
    }
    const pairs = [...url.searchParams]
      .filter(([key]) => allowed.has(key.toLowerCase()))
      .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
    url.search = new URLSearchParams(pairs).toString();
    return url.toString();
  }
  function provider(href) {
    const host = new URL(href).hostname;
    return host.endsWith(".greenhouse.io")
      ? "greenhouse"
      : host.endsWith(".lever.co")
        ? "lever"
        : "generic";
  }
  function text(document, selectors) {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      const value = clean(node?.textContent);
      if (value) return value;
    }
    return "";
  }
  function postingNodes(value, result = [], depth = 0) {
    if (!value || depth > 6 || result.length > 20) return result;
    if (Array.isArray(value))
      for (const item of value.slice(0, 30))
        postingNodes(item, result, depth + 1);
    else if (typeof value === "object") {
      const types = Array.isArray(value["@type"])
        ? value["@type"]
        : [value["@type"]];
      if (
        types.some(
          (type) =>
            type === "JobPosting" || type === "https://schema.org/JobPosting",
        )
      )
        result.push(value);
      if (value["@graph"]) postingNodes(value["@graph"], result, depth + 1);
    }
    return result;
  }
  function locationOf(value) {
    if (Array.isArray(value)) value = value[0];
    if (typeof value === "string") return clean(value);
    const address = value?.address;
    if (typeof address === "string") return clean(address);
    return clean(
      [
        address?.addressLocality,
        address?.addressRegion,
        typeof address?.addressCountry === "string"
          ? address.addressCountry
          : address?.addressCountry?.name,
      ]
        .filter(Boolean)
        .join(", "),
    );
  }
  function extract(document, href) {
    let current;
    try {
      current = canonicalUrl(href);
    } catch {
      return null;
    }
    const kind = provider(href);
    const nodes = [];
    for (const script of [
      ...document.querySelectorAll('script[type="application/ld+json"]'),
    ].slice(0, 12)) {
      if (script.textContent.length > 150000) continue;
      try {
        postingNodes(JSON.parse(script.textContent), nodes);
      } catch {
        /* malformed structured data is not a failure */
      }
    }
    const posting =
      nodes.length === 1
        ? nodes[0]
        : nodes.find((node) => {
            try {
              return node.url && canonicalUrl(node.url, href) === current;
            } catch {
              return false;
            }
          });
    let company = clean(
      typeof posting?.hiringOrganization === "string"
        ? posting.hiringOrganization
        : posting?.hiringOrganization?.name,
    );
    let role = clean(posting?.title);
    let location =
      locationOf(posting?.jobLocation) ||
      (posting?.jobLocationType === "TELECOMMUTE" ? "Remote" : "");
    if (kind === "greenhouse") {
      role ||= text(document, [
        ".app-title",
        '[data-testid="job-title"]',
        "h1",
      ]);
      company ||= text(document, [
        ".company-name",
        '[data-testid="company-name"]',
      ]);
      location ||= text(document, [
        ".location",
        '[data-testid="job-location"]',
      ]);
    } else if (kind === "lever") {
      role ||= text(document, [".posting-headline h2", ".posting-headline h1"]);
      company ||= clean(
        document
          .querySelector(".main-header-logo img[alt]")
          ?.getAttribute("alt"),
      );
      location ||= text(document, [
        ".posting-categories .location",
        ".posting-categories .location-type",
      ]);
    }
    if (!role && nodes.length <= 1) role = text(document, ["h1"]);
    // A receipt heading is not a job title. Never fabricate the company from a domain.
    if (
      /thank(s| you)|application (submitted|received)|successfully submitted/i.test(
        role,
      )
    )
      return null;
    if (!role) return null;
    return { company, role, location, job_url: current, provider: kind };
  }
  function visible(node) {
    if (node.closest('[hidden], [aria-hidden="true"]')) return false;
    for (let current = node; current; current = current.parentElement) {
      const style =
        current.ownerDocument.defaultView?.getComputedStyle(current);
      if (
        style?.display === "none" ||
        style?.visibility === "hidden" ||
        style?.opacity === "0"
      )
        return false;
    }
    return true;
  }
  function confirmation(document) {
    const liveForm = [...document.querySelectorAll("form")].some(
      (form) =>
        visible(form) &&
        /submit application|apply now|send application/i.test(form.textContent),
    );
    const selectors = [
      "#application_confirmation",
      "#application_confirmation_message",
      ".application-confirmation",
      ".application-success",
      ".post-apply-message",
      '[data-testid="application-confirmation"]',
      '[data-qa="application-confirmation"]',
      '[role="status"]',
      '[role="alert"]',
      "h1",
      "h2",
    ];
    for (const node of document.querySelectorAll(selectors.join(","))) {
      if (!visible(node)) continue;
      const value = clean(node.textContent, 1000);
      const heading = /^H[12]$/.test(node.tagName);
      if (heading && (liveForm || value.length > 200)) continue;
      if (/not (been )?submitted|could not|unable to|failed|error/i.test(value))
        continue;
      if (
        /\bthank(?: you|s) for applying\b|\byour application (?:has been |was )?(?:successfully )?(?:submitted|received)\b|\bapplication submitted successfully\b/i.test(
          value,
        )
      )
        return true;
    }
    return false;
  }
  return {
    clean,
    canonicalUrl,
    extract,
    confirmation,
    provider,
    supported: (href) => {
      try {
        return hosts.has(new URL(href).hostname);
      } catch {
        return false;
      }
    },
  };
})();
