"use strict";
// Ported from Bento Term (Modules/BentoFilePreviewKit, Resources/PathPreview).
// PaloAlly adds `raw`: a Markdown file's source, wrapped and highlighted.
// File-preview renderer: code (hljs) + markdown (markdown-it). The native
// side calls bentoRender(payload) after the template loads; payload =
// {name, text, line, dark, raw}. Content arrives as a JS value (JSON), never as
// interpolated HTML — everything we inject goes through hljs escaping, or
// markdown-it (html:true) whose output is scrubbed by DOMPurify + a no-network
// hook before it reaches the DOM.

const LANG_BY_EXT = {
  swift: "swift", go: "go", rs: "rust", py: "python", rb: "ruby",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", java: "java", kt: "kotlin", kts: "kotlin",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp",
  m: "objectivec", mm: "objectivec", cs: "csharp", php: "php",
  sh: "bash", bash: "bash", zsh: "bash", json: "json", jsonl: "json",
  yaml: "yaml", yml: "yaml", toml: "ini", ini: "ini", conf: "ini",
  xml: "xml", html: "xml", htm: "xml", svg: "xml", plist: "xml",
  css: "css", scss: "scss", less: "less", sql: "sql", diff: "diff",
  patch: "diff", lua: "lua", pl: "perl", r: "r", scala: "scala",
  dart: "dart", ex: "elixir", exs: "elixir", erl: "erlang",
  ps1: "powershell", tex: "latex", vim: "vim", gradle: "gradle",
  cmake: "cmake", proto: "protobuf", graphql: "graphql", tf: "ini",
  mk: "makefile", entitlements: "xml", strings: "swift", log: "plaintext",
  md: "markdown", markdown: "markdown", mdown: "markdown", mkd: "markdown",
};
const LANG_BY_NAME = {
  makefile: "makefile", gnumakefile: "makefile", dockerfile: "dockerfile",
  cmakelists_txt: "cmake",
};
const MARKDOWN_EXTS = new Set(["md", "markdown", "mdown", "mkd"]);
const HILIGHT_MAX = 200000;   // beyond this, plain text (hljs gets slow)
const AUTO_MAX = 60000;       // auto-detection budget for unknown extensions

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

function bentoSetTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.getElementById("hl-light").disabled = !!dark;
  document.getElementById("hl-dark").disabled = !dark;
}

function highlightedCode(name, text) {
  const lang = LANG_BY_EXT[extOf(name)]
    || LANG_BY_NAME[name.toLowerCase().replace(/\./g, "_")];
  if (text.length <= HILIGHT_MAX && lang && hljs.getLanguage(lang)) {
    try {
      return hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
    } catch (e) { /* fall through */ }
  }
  if (text.length <= AUTO_MAX && !lang) {
    try {
      const auto = hljs.highlightAuto(text);
      if (auto.relevance >= 5) { return auto.value; }
    } catch (e) { /* fall through */ }
  }
  return escapeHtml(text);
}

function renderCode(root, payload, allowJump) {
  const html = highlightedCode(payload.name, payload.text);
  const lineCount = payload.text.split("\n").length;
  let gutter = "";
  for (let i = 1; i <= lineCount; i++) { gutter += i + "\n"; }
  root.innerHTML =
    '<div class="code-wrap"><div id="linemark"></div>' +
    '<pre class="gutter">' + gutter + "</pre>" +
    '<pre class="code"><code class="hljs">' + html + "</code></pre></div>";

  if (payload.line && payload.line >= 1 && payload.line <= lineCount) {
    const codeEl = document.querySelector(".code");
    const lh = parseFloat(getComputedStyle(codeEl).lineHeight) || 18;
    const padTop = parseFloat(getComputedStyle(codeEl).paddingTop) || 8;
    const top = padTop + (payload.line - 1) * lh;
    const mark = document.getElementById("linemark");
    mark.style.top = top + "px";
    mark.style.height = lh + "px";
    mark.style.display = "block";
    if (allowJump) { window.scrollTo(0, Math.max(0, top - window.innerHeight / 3)); }
  }
}

const md = window.markdownit({
  html: true,           // render embedded HTML — sanitized by bentoSanitize()
  linkify: true,
  highlight: function (str, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
      } catch (e) { /* fall through */ }
    }
    return "";
  },
});
// Math: $…$ in a line, $$…$$ in a line or on lines of its own. The rules
// only mark where a formula is (its TeX escaped into data-tex, shown as is
// until drawn); KaTeX draws them once the page is sanitized (renderMath),
// so DOMPurify never has to let KaTeX's markup through. A $ before a space,
// or a closing $ before a digit, is money, not math ("$5 and $10").
function mathInline(state, silent) {
  const src = state.src, start = state.pos;
  if (src.charCodeAt(start) !== 0x24 /* $ */) { return false; }
  const display = src.charCodeAt(start + 1) === 0x24;
  const mark = display ? "$$" : "$";
  if (!display && /\s/.test(src.charAt(start + 1) || " ")) { return false; }
  let from = start + mark.length;
  for (;;) {
    const end = src.indexOf(mark, from);
    if (end < 0) { return false; }
    if (src.charCodeAt(end - 1) === 0x5c /* \ */) { from = end + 1; continue; }
    if (!display) {
      if (/\s/.test(src.charAt(end - 1))) { return false; }
      if (/[0-9]/.test(src.charAt(end + 1))) { return false; }
    }
    const tex = src.slice(start + mark.length, end);
    if (!tex.trim()) { return false; }
    if (!silent) {
      const token = state.push(display ? "math_display" : "math_inline", "math", 0);
      token.markup = mark;
      token.content = tex;
    }
    state.pos = end + mark.length;
    return true;
  }
}

function mathBlock(state, startLine, endLine, silent) {
  const start = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  if (state.sCount[startLine] - state.blkIndent >= 4) { return false; }
  if (state.src.slice(start, start + 2) !== "$$") { return false; }
  const first = state.src.slice(start + 2, max).trim();
  let tex, last = startLine;
  if (first.length > 2 && first.endsWith("$$")) {
    tex = first.slice(0, -2);
  } else if (first.length === 0 || !first.includes("$$")) {
    const lines = first ? [first] : [];
    let closed = false;
    for (last = startLine + 1; last < endLine; last++) {
      const s = state.bMarks[last] + state.tShift[last], e = state.eMarks[last];
      if (s < e && state.sCount[last] < state.blkIndent) { break; }
      const line = state.src.slice(s, e).trim();
      if (line.endsWith("$$")) {
        if (line.length > 2) { lines.push(line.slice(0, -2)); }
        closed = true;
        break;
      }
      lines.push(line);
    }
    if (!closed) { return false; }
    tex = lines.join("\n");
  } else {
    return false;
  }
  if (!tex.trim()) { return false; }
  if (silent) { return true; }
  state.line = last + 1;
  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.content = tex;
  token.markup = "$$";
  token.map = [startLine, state.line];
  return true;
}

function mathPlaceholder(tag, tex, display, mark) {
  return "<" + tag + ' class="md-math' + (display ? " md-math-display" : "") +
    '" data-tex="' + escapeAttr(tex) + '">' + escapeHtml(mark + tex + mark) + "</" + tag + ">";
}

md.inline.ruler.before("escape", "math_inline", mathInline);
md.block.ruler.before("fence", "math_block", mathBlock,
  { alt: ["paragraph", "reference", "blockquote", "list"] });
md.renderer.rules.math_inline = function (t, i) { return mathPlaceholder("span", t[i].content, false, "$"); };
md.renderer.rules.math_display = function (t, i) { return mathPlaceholder("span", t[i].content, true, "$$"); };
md.renderer.rules.math_block = function (t, i) { return mathPlaceholder("div", t[i].content, true, "$$") + "\n"; };

// Draws the formulas marked in `root`. A formula KaTeX can't read stays as
// its source, in the error color (throwOnError: false); \href, \includegraphics
// and the like stay off (trust: false).
function renderMath(root) {
  if (!window.katex) { return; }
  root.querySelectorAll(".md-math").forEach(function (el) {
    try {
      katex.render(el.getAttribute("data-tex") || "", el, {
        displayMode: el.classList.contains("md-math-display"),
        throwOnError: false, trust: false, strict: "ignore", output: "html",
      });
    } catch (e) { /* the source stays */ }
  });
}

// A bare address ends where address characters end. linkify runs one on
// through letters and punctuation of any script, so in Chinese, where nothing
// separates it from the sentence, `装：https://a.b/ota/，然后打开` linked
// `https://a.b/ota/，然后打开`. An address is ASCII only (RFC 3986), less
// sentence punctuation at its end; what follows becomes text again (and may
// hold the next address). Same rules as BareLinks in PaloAllyKit.
const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
function asciiLinkEnd(s) {
  let end = 0;
  while (end < s.length && URL_CHAR.test(s[end])) { end++; }
  const count = (str, c) => str.split(c).length - 1;
  while (end > 0) {
    const last = s[end - 1];
    if ("?!.,:*_~'\"".includes(last)) {
      end--;
    } else if (last === ")" || last === "]") {
      const seg = s.slice(0, end);
      if (count(seg, last) > count(seg, last === ")" ? "(" : "[")) { end--; } else { break; }
    } else if (last === ";") {
      const m = /&[A-Za-z0-9]+;$/.exec(s.slice(0, end));
      end -= m ? m[0].length : 1;
    } else {
      break;
    }
  }
  return end;
}
// linkify-it's matches, each cut there. markdown-it asks `match` (bare
// addresses in text) and `matchAtStart` (an address the inline parser reached).
function cutMatch(m) {
  if (!m || !/[^\x00-\x7f]/.test(m.raw)) { return m; }
  const end = asciiLinkEnd(m.raw);
  const shown = m.raw.slice(0, end);
  if (!/[A-Za-z0-9]/.test(shown.replace(/^[a-z][a-z0-9+.-]*:\/*/i, ""))) { return null; }
  m.url = m.url.slice(0, m.url.length - m.raw.length) + shown;
  m.raw = shown; m.text = shown; m.lastIndex = m.index + end;
  return m;
}
const linkifyMatch = md.linkify.match.bind(md.linkify);
const linkifyMatchAtStart = md.linkify.matchAtStart.bind(md.linkify);
md.linkify.match = function (text) {
  const out = [];
  let from = 0;
  while (from < text.length) {
    const found = linkifyMatch(text.slice(from));
    if (!found) { break; }
    let next = text.length;
    for (const m of found) {
      const cut = m.raw.length;
      m.index += from; m.lastIndex += from;
      const kept = cutMatch(m);
      if (kept) { out.push(kept); }
      // Cut short (or dropped): what followed is looked at again.
      if (!kept || kept.raw.length < cut) { next = kept ? kept.lastIndex : m.index + 1; break; }
    }
    from = next;
  }
  return out;
};
md.linkify.matchAtStart = function (text) { return cutMatch(linkifyMatchAtStart(text)); };

// Images: the page never touches the network, so http(s) sources show a quiet
// stub. File-relative sources (the normal markdown case — resolved against the
// FILE's own directory, not any root) become placeholders the native side
// reads through the pane's file source and fills in as data: URIs — this works
// for local AND remote (SSH) files alike.
md.renderer.rules.image = function (tokens, idx) {
  const t = tokens[idx];
  const src = (t.attrGet("src") || "").trim();
  const label = t.content || src || "image";
  if (!src || /^(https?|ftp|data):/i.test(src)) {
    if (/^data:image\//i.test(src)) {
      return '<img class="md-img" src="' + escapeAttr(src) + '" alt="' + escapeAttr(label) + '">';
    }
    return '<span class="img-stub">🖼 ' + escapeHtml(label) + "</span>";
  }
  return '<img class="md-img" data-bento-src="' + escapeAttr(src) +
         '" alt="' + escapeAttr(label) + '">';
};

// Native side: the page asks for the images it needs, the native side answers
// each one — with a data: URI, or with bentoFailImage.
//
// Asking for every image at once does not scale: each fill lands in the DOM as
// a base64 data: URI (~4/3 of the file) and stays resident, so a photo-heavy
// document used to hit the native side's budget and the leftovers were dropped
// in silence — an <img> with no src is just a blank box. We now request what is
// near the viewport and let the rest arrive as the reader scrolls.
let bentoImageSeq = 0;
let bentoImageObserver = null;
let bentoImageRequested = Object.create(null);

function bentoPostImages(srcs) {
  if (!srcs.length) { return; }
  const mh = window.webkit && window.webkit.messageHandlers &&
             window.webkit.messageHandlers.bentoImages;
  if (!mh) { return; }
  mh.postMessage({ seq: bentoImageSeq, srcs: srcs });
}

/// Claim these elements' sources (deduped across the document) for one request.
function bentoClaimImages(els) {
  const out = [];
  els.forEach(function (el) {
    const s = el.getAttribute("data-bento-src");
    if (!s || bentoImageRequested[s]) { return; }
    bentoImageRequested[s] = true;
    out.push(s);
  });
  return out;
}

/// Called by the native side after each render; `seq` tags every request so a
/// re-render's answers can't land in the previous document.
function bentoObserveImages(seq) {
  bentoImageSeq = seq;
  bentoImageRequested = Object.create(null);
  if (bentoImageObserver) { bentoImageObserver.disconnect(); bentoImageObserver = null; }

  const all = [];
  document.querySelectorAll("img[data-bento-src]").forEach(function (el) { all.push(el); });
  if (!all.length) { return; }

  // The first screenful goes out unconditionally: the panel renders into a
  // WebView that may not be laid out yet, and an observer over a zero-size
  // viewport reports nothing at all — which would leave the top of the
  // document blank until the reader scrolls.
  const eager = 8;
  bentoPostImages(bentoClaimImages(all.slice(0, eager)));
  const rest = all.slice(eager);
  if (!rest.length) { return; }
  if (!("IntersectionObserver" in window)) { bentoPostImages(bentoClaimImages(rest)); return; }

  bentoImageObserver = new IntersectionObserver(function (entries) {
    const hit = [];
    entries.forEach(function (e) {
      if (!e.isIntersecting) { return; }
      bentoImageObserver.unobserve(e.target);
      hit.push(e.target);
    });
    bentoPostImages(bentoClaimImages(hit));
  }, { rootMargin: "800px" });
  rest.forEach(function (el) { bentoImageObserver.observe(el); });
}

/// No file source behind this preview, so nothing can ever be filled — show
/// the stubs now rather than leaving blank boxes in the document.
function bentoStubUnfilled() {
  const pending = [];
  document.querySelectorAll("img[data-bento-src]").forEach(function (el) {
    if (!el.getAttribute("src")) { pending.push(el.getAttribute("data-bento-src")); }
  });
  pending.forEach(bentoFailImage);
}

function bentoSetImage(src, dataURI) {
  document.querySelectorAll("img[data-bento-src]").forEach(function (el) {
    if (el.getAttribute("data-bento-src") === src) { el.src = dataURI; }
  });
}

function bentoFailImage(src) {
  document.querySelectorAll("img[data-bento-src]").forEach(function (el) {
    if (el.getAttribute("data-bento-src") !== src) { return; }
    const span = document.createElement("span");
    span.className = "img-stub";
    span.textContent = "🖼 " + (el.getAttribute("alt") || src);
    el.replaceWith(span);
  });
}

// Markdown may embed raw HTML (badges, <details>, <kbd>, <sub>, tables, …).
// markdown-it passes it through verbatim (html:true), so DOMPurify is what
// keeps it safe: it strips <script>, inline event handlers (onerror/onload…),
// javascript: URLs, and framing/embedding tags. The hook additionally severs
// EVERY remote resource load (src/srcset/poster/background/href-loaded), so the
// preview keeps its "never touches the network" guarantee — a hostile file
// can't phone home or exfiltrate its own contents. data: URIs stay.
if (window.DOMPurify) {
  DOMPurify.addHook("afterSanitizeAttributes", function (node) {
    if (!node.getAttribute) { return; }
    for (const attr of ["src", "srcset", "poster", "background"]) {
      const v = node.getAttribute(attr);
      if (!v || /^data:/i.test(v.trim())) { continue; }
      node.removeAttribute(attr);
      // Embedded-HTML <img> with a file-relative source joins the same
      // native fill pipeline as markdown images (remote stays severed).
      if (attr === "src" && node.tagName === "IMG"
          && !/^(https?|ftp):/i.test(v.trim())) {
        node.setAttribute("data-bento-src", v.trim());
        node.classList.add("md-img");
      }
    }
  });
}

function bentoSanitize(html) {
  // In the WebView DOMPurify is present; in the bare-JSContext asset test there
  // is no DOM (and no DOMPurify) — the render pipeline is exercised there, the
  // sanitizer only runs against a real DOM.
  if (!window.DOMPurify) { return html; }
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ["style", "iframe", "frame", "object", "embed", "link",
                  "base", "meta", "form", "input", "button", "textarea",
                  "select", "video", "audio", "source", "track", "svg", "math"],
    FORBID_ATTR: ["ping", "target"],
  });
}

function renderMarkdown(root, payload) {
  root.innerHTML = '<div class="markdown">' + bentoSanitize(md.render(payload.text)) + "</div>";
  renderMath(root);
}

// A Markdown file's source: highlighted as Markdown, lines wrapped to the
// width (prose has long lines; a phone can't scroll each one sideways).
function renderSource(root, payload) {
  root.innerHTML = '<pre class="code source"><code class="hljs">' +
    highlightedCode(payload.name, payload.text) + "</code></pre>";
}

function bentoRender(payload) {
  bentoSetTheme(payload.dark);
  const root = document.getElementById("root");
  // A reload of the SAME file (a pinned preview watching an agent edit) keeps
  // the scroll position and skips the :line jump; a new file starts at the top.
  // Switching between rendered and source is a new view of it: top as well.
  const viewKey = payload.name + (payload.raw ? "#raw" : "");
  const sameFile = window.__bentoLastName === viewKey;
  const savedScroll = sameFile ? window.scrollY : 0;
  if (!sameFile) { window.scrollTo(0, 0); }
  try {
    if (payload.raw) {
      renderSource(root, payload);
    } else if (MARKDOWN_EXTS.has(extOf(payload.name))) {
      renderMarkdown(root, payload);
    } else {
      renderCode(root, payload, !sameFile);
    }
  } catch (e) {
    // Never a blank panel: worst case is plain escaped text.
    root.innerHTML = '<pre class="code">' + escapeHtml(payload.text) + "</pre>";
  }
  window.__bentoLastName = viewKey;
  if (sameFile) { window.scrollTo(0, savedScroll); }
}
