# WorkWise Application Capture

Load this folder unpacked in Chrome/Edge. No build step is needed.

Start the updated WorkWise backend, open the popup, confirm the API origin
(default `http://127.0.0.1:8001`) and sign in. Capture job details before applying;
review a matching confirmation and click **Save to WorkWise**. The web app shows
the private record under **My applications → External tracker**.

See [installation, fictional demo, permissions and limits](../docs/extension.md).

Automatic detection is opt-in on supported Greenhouse/Lever origins. Generic
pages use explicit capture; fields remain editable. No form input values or
resumes are collected. Local drafts expire after seven days. Unsynced saves need
a manual retry. Email sync and automated follow-ups are outside this MVP.
