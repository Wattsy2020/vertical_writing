const messages = {
  en: {
    convert: "Convert",
    converting: "Converting…",
    starting: "Starting the converter. This can take a few seconds.",
    empty: "Enter some text to convert.",
    over: (n) => `Remove ${n.toLocaleString("en")} ${n === 1 ? "character" : "characters"} to continue.`,
    400: "Check your text and column height, then try again.",
    413: "This layout is too large. Shorten your text or use taller columns.",
    429: "Too many requests. Wait a minute and try again.",
    503: "The converter is busy. Please try again shortly.",
    failure: "Couldn’t convert the text. Please try again.",
    offline: "Couldn’t reach the converter. Please try again.",
    copy: "Copy",
    copied: "Copied!",
    selected: "Text selected. Use your device’s Copy command.",
  },
  ja: {
    convert: "変換",
    converting: "変換中…",
    starting: "変換の準備をしています。数秒かかることがあります。",
    empty: "変換する文章を入力してください。",
    over: (n) => `文字数の上限を超えています。あと${n.toLocaleString("ja")}文字減らしてください。`,
    400: "入力した文章と1列の文字数を確認して、もう一度お試しください。",
    413: "変換結果が大きすぎます。文章を短くするか、1列の文字数を増やしてください。",
    429: "リクエストが多すぎます。1分ほど待ってから、もう一度お試しください。",
    503: "ただいま混み合っています。しばらくしてから、もう一度お試しください。",
    failure: "変換できませんでした。もう一度お試しください。",
    offline: "サーバーに接続できませんでした。もう一度お試しください。",
    copy: "コピー",
    copied: "コピーしました",
    selected: "文章を選択しました。端末のコピー機能を使ってください。",
  },
};

function browserLanguage() {
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of languages) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "ja" || language === "en") return language;
  }
  return "en";
}

export function initLanguage(onChange) {
  const button = document.getElementById("language");
  const key = "tategaki.language";
  let preference;
  try {
    const saved = localStorage.getItem(key);
    if (saved === "ja" || saved === "en") preference = saved;
  } catch {
    // Storage may be blocked. The switch still works for this page.
  }

  // Keep the original English markup as the fallback for each static label.
  const labels = [...document.querySelectorAll("[data-ja]")].map((node) => {
    const { attr, ja } = node.dataset;
    const en = attr ? node.getAttribute(attr) : node.textContent.trim();
    return { node, attr, en, ja };
  });
  function apply(language) {
    document.documentElement.lang = language;
    for (const { node, attr, en, ja } of labels) {
      const value = language === "ja" ? ja : en;
      if (attr) node.setAttribute(attr, value);
      else node.textContent = value;
    }
    button.lang = language === "ja" ? "en" : "ja";
    button.hidden = false;
    onChange(messages[language]);
  }

  apply(preference ?? browserLanguage());
  window.addEventListener("languagechange", () => {
    if (!preference) apply(browserLanguage());
  });
  button.addEventListener("click", () => {
    preference = button.lang;
    apply(preference);
    try {
      localStorage.setItem(key, preference);
    } catch {
      // Keep the in-memory preference when storage is unavailable.
    }
  });
}
