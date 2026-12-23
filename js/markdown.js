// Safe DOM-based Discord-style markdown renderer (zero raw innerHTML from untrusted text).

function isSafeUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateImageUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (!isSafeUrl(value)) throw new Error("Image URL must start with http:// or https://.");
  return value;
}

function appendInline(parent, text) {
  // Ordered token pattern: code, spoiler, bold, underline, strike, italic, url, mention, channel
  const pattern =
    /(`[^`\n]+`|\|\|[\s\S]+?\|\||\*\*[\s\S]+?\*\*|__[\s\S]+?__|~~[\s\S]+?~~|\*[^*\n]+\*|https?:\/\/[^\s<>()]+|@[a-z0-9_]{2,20}|#[a-z0-9-]{1,40})/gi;
  let lastIndex = 0;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];

    if (token.startsWith("`") && token.endsWith("`")) {
      const code = document.createElement("code");
      code.className = "inline-code";
      code.textContent = token.slice(1, -1);
      parent.append(code);
    } else if (token.startsWith("||") && token.endsWith("||")) {
      const spoiler = document.createElement("span");
      spoiler.className = "spoiler";
      spoiler.title = "Click to reveal spoiler";
      spoiler.tabIndex = 0;
      spoiler.textContent = token.slice(2, -2);
      const reveal = () => spoiler.classList.add("revealed");
      spoiler.addEventListener("click", reveal);
      spoiler.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          reveal();
        }
      });
      parent.append(spoiler);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const strong = document.createElement("strong");
      appendInline(strong, token.slice(2, -2));
      parent.append(strong);
    } else if (token.startsWith("__") && token.endsWith("__")) {
      const u = document.createElement("u");
      appendInline(u, token.slice(2, -2));
      parent.append(u);
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      const s = document.createElement("del");
      appendInline(s, token.slice(2, -2));
      parent.append(s);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      const em = document.createElement("em");
      appendInline(em, token.slice(1, -1));
      parent.append(em);
    } else if (/^https?:\/\//i.test(token)) {
      let cleanUrl = token;
      let trailing = "";
      while (/[.,!?;:'"]$/.test(cleanUrl)) {
        trailing = cleanUrl.slice(-1) + trailing;
        cleanUrl = cleanUrl.slice(0, -1);
      }
      if (isSafeUrl(cleanUrl)) {
        const a = document.createElement("a");
        a.href = cleanUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "md-link";
        a.textContent = cleanUrl;
        parent.append(a);
        if (trailing) parent.append(document.createTextNode(trailing));
      } else {
        parent.append(document.createTextNode(token));
      }
    } else if (token.startsWith("@")) {
      const pill = document.createElement("span");
      pill.className = "mention-pill";
      pill.textContent = token;
      parent.append(pill);
    } else if (token.startsWith("#")) {
      const pill = document.createElement("span");
      pill.className = "mention-pill channel-mention";
      pill.textContent = token;
      parent.append(pill);
    } else {
      parent.append(document.createTextNode(token));
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

export function renderMarkdown(rawText) {
  const fragment = document.createDocumentFragment();
  const text = String(rawText ?? "");
  const codeBlockRegex = /```([a-z0-9_-]*)\n?([\s\S]*?)```/gi;
  let lastIndex = 0;
  let match;

  const appendProse = chunk => {
    const lines = chunk.split("\n");
    let quoteLines = [];

    const flushQuote = () => {
      if (!quoteLines.length) return;
      const bq = document.createElement("blockquote");
      bq.className = "md-quote";
      quoteLines.forEach((line, idx) => {
        if (idx > 0) bq.append(document.createElement("br"));
        appendInline(bq, line);
      });
      fragment.append(bq);
      quoteLines = [];
    };

    lines.forEach((line, idx) => {
      if (line.startsWith("> ") || line === ">") {
        quoteLines.push(line.replace(/^>\s?/, ""));
      } else {
        flushQuote();
        if (idx > 0 && !(lines[idx - 1].startsWith("> ") || lines[idx - 1] === ">")) {
          fragment.append(document.createElement("br"));
        }
        appendInline(fragment, line);
      }
    });
    flushQuote();
  };

  while ((match = codeBlockRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      appendProse(text.slice(lastIndex, match.index).replace(/\n$/, ""));
    }
    const lang = match[1];
    const codeText = match[2].replace(/\n$/, "");
    const pre = document.createElement("pre");
    pre.className = "code-block";
    if (lang) pre.dataset.lang = lang;
    const code = document.createElement("code");
    code.textContent = codeText;
    pre.append(code);
    fragment.append(pre);
    lastIndex = codeBlockRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    appendProse(text.slice(lastIndex).replace(/^\n/, ""));
  }

  return fragment;
}
