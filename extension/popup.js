import { Capture, serverOrigin } from "./core.js";

const $ = (id) => document.getElementById(id);
let data,
  tab,
  selected,
  busy = false,
  dirty = false;
const fields = [
  "company",
  "role",
  "location",
  "job_url",
  "status",
  "applied_on",
  "notes",
];
const send = async (message) => {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok)
    throw new Error(
      result?.error || "The extension could not complete this action.",
    );
  return result;
};
function feedback(text, error = false) {
  $("feedback").textContent = text;
  $("feedback").className = error ? "error" : "";
  $("feedback").setAttribute("role", error ? "alert" : "status");
  $("feedback").hidden = !text;
}
async function action(operation) {
  busy = true;
  feedback("");
  document.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
  });
  try {
    await operation();
  } catch (error) {
    feedback(error.message, true);
  } finally {
    busy = false;
    document.querySelectorAll("button").forEach((button) => {
      button.disabled = false;
    });
    await load(false);
  }
}
function renderDraft() {
  const item = data.drafts.find((draft) => draft.id === selected);
  $("draft-panel").hidden = !item;
  $("empty").hidden = Boolean(item);
  if (!item) return;
  fields.forEach((name) => {
    $(name).value = item.fields[name] || "";
  });
  $("evidence").textContent = item.confirmed_at
    ? "A submission confirmation was detected for this captured role. Review the details before saving."
    : "No matching submission confirmation was detected. Keep this as Saved, or choose Applied only if you submitted it.";
  $("sync-state").textContent =
    item.state === "saved"
      ? `Synced · Record #${item.saved_id}`
      : item.state === "pending"
        ? "Pending · Retry when connected"
        : "Local draft · Not synced";
  $("save").textContent =
    item.state === "saved"
      ? "Already saved — edit in WorkWise"
      : item.state === "pending"
        ? "Retry save to WorkWise"
        : "Save to WorkWise";
  $("save").disabled = busy || item.state === "saved";
  dirty = false;
}
async function load(render = true) {
  const previousUser = data?.user?.id,
    previousSelected = selected;
  data = await send({ type: "LOAD", tabId: tab?.id });
  $("server").value = data.server;
  $("auth-panel").hidden = Boolean(data.user);
  $("account-panel").hidden = !data.user;
  $("account").textContent = data.user
    ? `Signed in as ${data.user.username}`
    : "";
  $("tracker").href = data.server + "/app/#external";
  const ids = data.drafts.map((draft) => draft.id);
  selected = ids.includes(selected)
    ? selected
    : ids.includes(data.active)
      ? data.active
      : ids[0];
  $("drafts").replaceChildren(
    ...data.drafts.map((draft) => {
      const option = document.createElement("option");
      option.value = draft.id;
      option.textContent = `${draft.company || "Company missing"} · ${draft.role} (${draft.state})`;
      return option;
    }),
  );
  $("drafts").value = selected || "";
  if (previousUser !== data.user?.id || previousSelected !== selected)
    dirty = false;
  if (render || !dirty) renderDraft();
}

$("server-form").addEventListener("submit", (event) => {
  event.preventDefault();
  // Permission request stays directly in the user gesture, before background I/O.
  let origin;
  try {
    origin = serverOrigin($("server").value.trim());
  } catch (error) {
    feedback(error.message, true);
    return;
  }
  chrome.permissions
    .request({ origins: [origin + "/*"] })
    .then((granted) => {
      if (!granted) return feedback("Server access was not granted.", true);
      action(async () => {
        await send({ type: "SET_SERVER", server: origin });
        dirty = false;
        feedback("WorkWise server updated. Sign in to connect your tracker.");
      });
    })
    .catch((error) => feedback(error.message, true));
});
$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  action(async () => {
    await send({
      type: "LOGIN",
      username: $("username").value,
      password: $("password").value,
    });
    $("password").value = "";
    feedback("Connected. Review a capture before saving.");
  });
});
$("disconnect").addEventListener("click", () =>
  action(async () => {
    await send({ type: "DISCONNECT" });
    feedback(
      "Extension disconnected. Other WorkWise sessions remain signed in.",
    );
  }),
);
$("capture").addEventListener("click", () =>
  action(async () => {
    if (!tab?.id || !/^https?:/.test(tab.url || ""))
      throw new Error(
        "Open a job web page first, then use the extension toolbar button.",
      );
    await send({ type: "CAPTURE_NOW", tabId: tab.id });
    dirty = false;
    feedback(
      "Capture requested. Review the draft below; if the page is still loading, refresh drafts after it finishes.",
    );
  }),
);
$("enable").addEventListener("click", () => {
  if (!tab?.id || !Capture.supported(tab.url)) return;
  const origin = new URL(tab.url).origin;
  chrome.permissions
    .request({ origins: [origin + "/*"] })
    .then((granted) => {
      if (!granted) return feedback("Automatic capture was not enabled.", true);
      action(async () => {
        await send({ type: "ENABLE", tabId: tab.id });
        feedback(
          "Enabled on this origin. Job details are captured before confirmation; nothing is sent to WorkWise until you Save.",
        );
      });
    })
    .catch((error) => feedback(error.message, true));
});
$("save-form").addEventListener("submit", (event) => {
  event.preventDefault();
  action(async () => {
    await send({
      type: "SAVE",
      id: selected,
      fields: Object.fromEntries(fields.map((name) => [name, $(name).value])),
    });
    dirty = false;
    feedback("Saved to WorkWise. Open your external tracker to view it.");
  });
});
$("discard").addEventListener("click", () =>
  action(async () => {
    await send({ type: "DISCARD", id: selected });
    selected = undefined;
    dirty = false;
    feedback(
      "Local draft discarded. A previously synced record remains in WorkWise.",
    );
  }),
);
$("drafts").addEventListener("change", () => {
  selected = $("drafts").value;
  renderDraft();
});
$("refresh").addEventListener("click", () => {
  if (dirty)
    feedback(
      "You have unsaved edits. Save them or reselect the draft to discard those edits.",
      true,
    );
  else action(() => load());
});
$("save-form").addEventListener("input", () => {
  dirty = true;
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.workwise && !busy && !dirty)
    load().catch((error) => feedback(error.message, true));
});

try {
  selected = new URL(location.href).searchParams.get("draft") || undefined;
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $("enable").hidden = !Capture.supported(tab?.url);
  if (tab?.url?.startsWith(chrome.runtime.getURL("")))
    $("site-hint").textContent =
      "Review your recent captures here. Use the toolbar button from a job page to capture another role.";
  await load();
} catch (error) {
  feedback(error.message, true);
}
