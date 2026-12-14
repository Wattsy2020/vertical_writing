import limits from "./limits.json";

const byId = (id) => document.getElementById(id);
const text = byId("text");
const height = byId("height");
const result = byId("result");
const copy = byId("copy");
const submit = byId("convert");
const feedback = byId("feedback");
const copied = byId("copy-status");
const format = (n) => n.toLocaleString("en");
let pending;
let copyTimer;

byId("limit").textContent = format(limits.characters);
for (let n = 1; n <= limits.height; n++) {
  height.add(new Option(n, n, false, n === limits.defaultHeight));
}

function reset() {
  pending?.abort();
  pending = undefined;
  clearTimeout(copyTimer);
  result.textContent = "";
  result.hidden = copy.disabled = true;
  byId("empty").hidden = false;
  copied.textContent = "";
  copy.querySelector("span").textContent = "Copy";
  submit.querySelector("span").textContent = "Convert";
  const length = [...text.value].length;
  const over = length > limits.characters;
  byId("count").textContent = format(length);
  text.setAttribute("aria-invalid", String(over));
  feedback.textContent = over
    ? "Remove " + format(length - limits.characters) + " characters to continue."
    : "";
  submit.disabled = over;
}
text.addEventListener("input", reset);
height.addEventListener("change", reset);
byId("example").addEventListener("click", () => {
  text.value =
    "春はあけぼの。\nやうやう白くなりゆく山ぎは、すこしあかりて、\n紫だちたる雲のほそくたなびきたる。";
  reset();
  text.focus();
});
reset();

const messages = {
  400: "Check your text and column height, then try again.",
  413: "This layout is too large. Shorten your text or use taller columns.",
  429: "Too many requests. Wait a minute and try again.",
  503: "The converter is busy. Please try again shortly.",
};
byId("converter").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  reset();
  if (!text.value.trim()) {
    feedback.textContent = "Enter some text to convert.";
    return;
  }
  const controller = new AbortController();
  pending = controller;
  submit.disabled = true;
  submit.querySelector("span").textContent = "Converting…";
  const notice = setTimeout(() => {
    if (pending === controller)
      feedback.textContent = "Starting the converter. This can take a few seconds.";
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
      feedback.textContent =
        messages[response.status] ?? "Couldn’t convert the text. Please try again.";
      return;
    }
    const output = await response.text();
    if (controller.signal.aborted) return;
    feedback.textContent = "";
    result.textContent = output;
    byId("empty").hidden = true;
    result.hidden = copy.disabled = false;
    result.scrollLeft = result.scrollWidth;
    result.scrollTop = 0;
    result.focus({ preventScroll: true });
    if (matchMedia("(max-width: 760px)").matches) result.scrollIntoView({ block: "nearest" });
  } catch {
    if (!controller.signal.aborted)
      feedback.textContent = "Couldn’t reach the converter. Please try again.";
  } finally {
    clearTimeout(notice);
    if (pending === controller) {
      pending = undefined;
      submit.disabled = false;
      submit.querySelector("span").textContent = "Convert";
    }
  }
});

copy.addEventListener("click", async () => {
  const output = result.textContent;
  try {
    await navigator.clipboard.writeText(output);
    if (output !== result.textContent) return;
    copied.textContent = "";
    copy.querySelector("span").textContent = "Copied!";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copy.querySelector("span").textContent = "Copy";
    }, 2000);
  } catch {
    if (output !== result.textContent) return;
    window.getSelection()?.selectAllChildren(result);
    copied.textContent = "Text selected. Use your device’s Copy command.";
  }
});
