(() => {
  if (globalThis.__workwiseCaptureMounted) return;
  globalThis.__workwiseCaptureMounted = true;
  const capture = globalThis.WorkWiseCapture;
  let last = "",
    timer,
    notice;
  async function scan() {
    const job = capture.extract(document, location.href);
    const confirmed = capture.confirmation(document);
    const signature = JSON.stringify([location.href, job, confirmed]);
    if (signature === last) return;
    last = signature;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "CAPTURE",
        page_url: location.href,
        job,
        confirmed,
      });
      if (confirmed && result?.detected && !notice) {
        notice = document.createElement("div");
        const root = notice.attachShadow({ mode: "closed" });
        const button = document.createElement("button");
        button.textContent = "Application detected · Review in WorkWise";
        button.style.cssText =
          "font:14px system-ui;background:#173e32;color:white;border:1px solid #fff;border-radius:10px;padding:15px 20px;box-shadow:0 4px 24px #0003;cursor:pointer";
        button.addEventListener("click", (event) => {
          if (event.isTrusted)
            chrome.runtime.sendMessage({ type: "OPEN_PREVIEW" });
        });
        root.append(button);
        notice.style.cssText =
          "position:fixed;bottom:22px;right:22px;z-index:2147483647;max-width:calc(100vw - 44px)";
        document.documentElement.append(notice);
      }
    } catch {
      /* Extension disabled/reloaded; never affect the application page. */
    }
  }
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 300);
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["hidden", "aria-hidden", "class"],
  });
  const poll = setInterval(scan, 2000);
  addEventListener(
    "pagehide",
    () => {
      observer.disconnect();
      clearInterval(poll);
      clearTimeout(timer);
    },
    { once: true },
  );
  scan();
})();
