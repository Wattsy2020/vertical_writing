import limits from "./limits.json";
import { initLanguage } from "./i18n.js";

const byId = (id) => document.getElementById(id);
const text = byId("text");
const height = byId("height");
const result = byId("result");
const copy = byId("copy");
const submit = byId("convert");
const feedback = byId("feedback");
const copied = byId("copy-status");
const format = (n) => n.toLocaleString(document.documentElement.lang);
let ui;
let feedbackKey;
let copyState = "copy";
let pending;
let copyTimer;

for (let n = 1; n <= limits.height; n++) {
  height.add(new Option(n, n, false, n === limits.defaultHeight));
}

function renderStatus() {
  const length = [...text.value].length;
  const over = length > limits.characters;
  byId("count").textContent = format(length);
  text.setAttribute("aria-invalid", String(over || feedbackKey === "empty"));
  submit.disabled = over || !!pending;
  submit.querySelector("span").textContent = pending ? ui.converting : ui.convert;
  feedback.textContent = over ? ui.over(length - limits.characters) : ui[feedbackKey] ?? "";
  copy.querySelector("span").textContent = copyState === "copied" ? ui.copied : ui.copy;
  copied.textContent = copyState === "selected" ? ui.selected : "";
}

initLanguage((messages) => {
  ui = messages;
  byId("limit").textContent = format(limits.characters);
  renderStatus();
});

function reset() {
  pending?.abort();
  pending = undefined;
  clearTimeout(copyTimer);
  result.textContent = "";
  result.hidden = copy.disabled = true;
  byId("empty").hidden = false;
  copyState = "copy";
  feedbackKey = undefined;
  renderStatus();
}
text.addEventListener("input", reset);
height.addEventListener("change", reset);
byId("example").addEventListener("click", () => {
  text.value =
    "春はあけぼの。\nやうやう白くなりゆく山ぎは、すこしあかりて、\n紫だちたる雲のほそくたなびきたる。";
  reset();
  text.focus();
});

byId("converter").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  reset();
  if (!text.value.trim()) {
    feedbackKey = "empty";
    renderStatus();
    text.focus();
    return;
  }
  const controller = new AbortController();
  pending = controller;
  renderStatus();
  const notice = setTimeout(() => {
    if (pending === controller) {
      feedbackKey = "starting";
      renderStatus();
    }
  }, 1000);
  try {
    const response = await fetch("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.value, height: Number(height.value) }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]),
    });
    if (controller.signal.aborted) return;
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("text/plain")) {
      feedbackKey = ui[response.status] ? response.status : "failure";
      return;
    }
    const output = await response.text();
    if (controller.signal.aborted) return;
    feedbackKey = undefined;
    result.textContent = output;
    byId("empty").hidden = true;
    result.hidden = copy.disabled = false;
    result.scrollLeft = result.scrollWidth;
    result.scrollTop = 0;
    result.focus({ preventScroll: true });
    if (matchMedia("(max-width: 760px)").matches) result.scrollIntoView({ block: "nearest" });
  } catch {
    if (!controller.signal.aborted) feedbackKey = "offline";
  } finally {
    clearTimeout(notice);
    if (pending === controller) {
      pending = undefined;
      renderStatus();
    }
  }
});

copy.addEventListener("click", async () => {
  const output = result.textContent;
  try {
    await navigator.clipboard.writeText(output);
    if (output !== result.textContent) return;
    copyState = "copied";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copyState = "copy";
      renderStatus();
    }, 2000);
  } catch {
    if (output !== result.textContent) return;
    window.getSelection()?.selectAllChildren(result);
    clearTimeout(copyTimer);
    copyState = "selected";
  }
  renderStatus();
});
