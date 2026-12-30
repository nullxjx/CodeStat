"use strict";
const $ = (id) => document.getElementById(id);
const make = (tag, text) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  return n;
};
const bridge = window.openidea;
const send = (op, data = {}) => bridge.postMessage(JSON.stringify({ op, ...data }));
const num = new Intl.NumberFormat("zh-CN"),
  byName = new Intl.Collator("zh-CN", { numeric: true });
function enrich(x) {
  x.n = 1;
  x.total = x.code + x.comments + x.blank;
  x.cp = x.total ? (x.code * 100) / x.total : 0;
  x.mp = x.total ? (x.comments * 100) / x.total : 0;
  x.bp = x.total ? (x.blank * 100) / x.total : 0;
  return x;
}
function aggregate(files, label) {
  const s = enrich({ ext: label, path: label, size: 0, code: 0, comments: 0, blank: 0 });
  s.min = Infinity;
  s.max = 0;
  s.minSize = Infinity;
  s.maxSize = 0;
  for (const f of files) {
    for (const k of ["code", "comments", "blank", "size"]) s[k] += f[k];
    s.min = Math.min(s.min, f.total);
    s.max = Math.max(s.max, f.total);
    s.minSize = Math.min(s.minSize, f.size);
    s.maxSize = Math.max(s.maxSize, f.size);
  }
  enrich(s);
  s.n = files.length;
  s.avg = s.n ? s.total / s.n : 0;
  s.meanSize = s.n ? s.size / s.n : 0;
  if (!s.n) s.min = s.minSize = 0;
  return s;
}
function display(k, v) {
  if (typeof v === "string") return v;
  if (k === "size" || k.endsWith("Size")) {
    const i = v >= 1048576 ? 2 : v >= 1024 ? 1 : 0;
    return (v / 1024 ** i).toFixed(i ? 1 : 0) + [" B", " KiB", " MiB"][i];
  }
  if (["cp", "mp", "bp"].includes(k)) return v.toFixed(1) + "%";
  return k === "avg" ? v.toFixed(1) : num.format(v);
}
function csvCell(v) {
  if (typeof v === "number") return String(v);
  let s = String(v);
  if (/^[\s]*[=+@-]/.test(s) || /^[\r\n\t]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
// Icons reference only local, fixed paths. Project content is always inserted as text.
const paths = {
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1",
  trend: "M3 3v17h18M6 14l5-5 4 3 6-8M16 4h5v5",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16",
  folder: "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h20",
  file: "M5 4q0-2 2-2h7l5 5v13q0 2-2 2H7q-2 0-2-2ZM13 2v6h6M9 12h6M9 16h4",
  files: "M9 2h8l4 4v11H9ZM16 2v5h5M5 6H3v15h12v-1",
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  asc: "M12 20V4m-7 7 7-7 7 7",
  desc: "M12 4v16m-7-7 7 7 7-7",
  open: "M7 17 18 6M7 6h11v11",
  close: "M6 6l12 12M6 18 18 6",
  search: "M17 10.5a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0ZM15.5 15.5 21 21",
  refresh: "M20.5 4v6H15M3.5 20v-6H9M20 10A8.2 8.2 0 0 0 5 7.5M4 14a8.2 8.2 0 0 0 15 2.5",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4",
  columns: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16M15 4v16",
  gear: "m9.5 4 .6-2h3.8l.6 2L17 5.5l2-.5 2 3.5-1.5 1.7v3.6l1.5 1.7-2 3.5-2-.5-2.5 1.5-.6 2h-3.8l-.6-2L7 18.5l-2 .5-2-3.5 1.5-1.7v-3.6L3 8.5 5 5l2 .5ZM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0",
  java: "M4 11h13v3a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 12h2a2.5 2.5 0 0 1 0 5h-2.5M8 8C5 5 11 5 9 2M13 8c-2-2 2-3 1-5",
  db: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0ZM4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  xml: "m7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16",
  json: "M9 3H7Q5 3 5 6v3q0 3-3 3 3 0 3 3v3q0 3 2 3h2M15 3h2q2 0 2 3v3q0 3 3 3-3 0-3 3v3q0 3-2 3h-2",
  sliders:
    "M3 7h5m5 0h8M3 17h9m5 0h4M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
};
function icon(key) {
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg"),
    p = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  p.setAttribute("d", paths[key] || paths.file);
  svg.append(p);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach((n) => n.prepend(icon(n.dataset.icon)));
const lang = new Map(
  Object.entries({
    java: ["Java", "#ef9564", "java"],
    ts: ["TypeScript", "#548fe7", "TS"],
    tsx: ["TSX", "#629cf6", "TX"],
    jsx: ["JSX", "#53b7dc", "JX"],
    js: ["JavaScript", "#e6bd49", "JS"],
    go: ["Go", "#3bb7cc", "Go"],
    kt: ["Kotlin", "#ae85ef", "K"],
    py: ["Python", "#5b9cd5", "Py"],
    rs: ["Rust", "#cd8561", "R"],
    swift: ["Swift", "#ee845a", "S"],
    xml: ["XML", "#a88af0", "xml"],
    html: ["HTML", "#ed8b64", "xml"],
    json: ["JSON", "#e2b153", "json"],
    jsonc: ["JSONC", "#dcaa64", "json"],
    css: ["CSS", "#7a8df1", "C"],
    vue: ["Vue", "#48ba92", "V"],
    scss: ["SCSS", "#d679a9", "S"],
    sql: ["SQL", "#38b99f", "db"],
    md: ["Markdown", "#8a9db8", "M"],
    properties: ["Properties", "#91a4c2", "sliders"],
    yaml: ["YAML", "#e58297", "sliders"],
    yml: ["YAML", "#e58297", "sliders"],
    sh: ["Shell", "#71ba89", "$"],
    c: ["C", "#719ad4", "C"],
    cpp: ["C++", "#7896d5", "C+"],
    cs: ["C#", "#a283e2", "C#"],
    dart: ["Dart", "#668ede", "D"],
    rb: ["Ruby", "#ec7982", "R"],
    php: ["PHP", "#9297e5", "P"],
  }),
);
function kind(e) {
  return lang.get(e) || [e, "#8a9bb3", "file"];
}
function fileIcon(ext) {
  const [, tone, k] = kind(ext);
  let n;
  if (Object.hasOwn(paths, k)) n = icon(k);
  else {
    n = make("i", k);
    n.className = "filemark" + (k === "JS" ? " js" : "");
  }
  n.style.setProperty("--tone", tone);
  return n;
}
function dot(tone) {
  const n = make("i");
  n.className = "dot";
  n.style.setProperty("--tone", tone);
  return n;
}

const parts = { code: "#648ff2", comments: "#45b99e", blank: "#8c96ac" };
const labels = {
  ext: "文件类型",
  entry: "目录 / 文件",
  path: "文件名",
  n: "文件数",
  total: "总行数",
  share: "行数占比",
  mix: "行数构成",
  code: "代码",
  comments: "注释",
  blank: "空行",
  avg: "平均行数",
  min: "最少行数",
  max: "最多行数",
  size: "大小",
  meanSize: "平均大小",
  minSize: "最小大小",
  maxSize: "最大大小",
  skip: "跳过原因",
  cp: "代码 %",
  mp: "注释 %",
  bp: "空行 %",
};
const percent = { code: "cp", comments: "mp", blank: "bp" };
const groupKeys = [
  "n",
  "total",
  "share",
  "code",
  "comments",
  "blank",
  "size",
  "avg",
  "min",
  "max",
  "meanSize",
  "minSize",
  "maxSize",
];
const fileKeys = ["total", "mix", "code", "comments", "blank", "size"];
const basePrefs = () => ({
  compact: false,
  relative: false,
  folded: false,
  hidden: ["avg", "min", "max", "meanSize", "minSize", "maxSize"],
});
const narrow = matchMedia("(max-width:820px)");
let prefs = basePrefs(),
  drawer = false,
  info,
  pending,
  batch = [],
  all = [],
  skips = [],
  groups = [],
  loading = false,
  timeout,
  noticeTime;
let view = "overview",
  folder = "",
  sort = "total",
  dir = -1,
  page = 0,
  selection = null,
  historyStack = [];
let gridData = [],
  columns = [],
  summary;
const pageSize = 200,
  currentQuery = () => $("search").value.trim().toLowerCase();
const isExt = () => view.startsWith("ext:"),
  byDir = () => view === "dir",
  isGroup = () => view === "overview" || byDir();
const sideOpen = () => (narrow.matches ? drawer : !prefs.folded);
function setSidebar() {
  document.body.classList.toggle("folded", !sideOpen());
  document.body.classList.toggle("compact", prefs.compact);
  $("toggle").setAttribute("aria-pressed", String(sideOpen()));
}
function persist() {
  if (bridge && info) send("appearance", { value: prefs });
}
function addNav(parent, key, name, decor, n) {
  const b = make("button"),
    txt = make("span", name);
  txt.className = "navname";
  b.append(decor, txt);
  if (n != null) b.append(make("small", num.format(n)));
  b.dataset.key = key;
  b.title = name;
  b.onclick = () => jump(key);
  parent.append(b);
}
function navigation() {
  const map = new Map();
  for (const f of all) map.set(f.ext, (map.get(f.ext) || 0) + 1);
  groups = [...map].sort((a, b) => b[1] - a[1] || byName.compare(a[0], b[0]));
  $("typeCount").textContent = num.format(groups.length);
  const top = $("primary"),
    list = $("extensions");
  top.replaceChildren();
  list.replaceChildren();
  addNav(top, "overview", "类型总览", icon("overview"));
  addNav(top, "trend", "代码趋势", icon("trend"));
  addNav(top, "dir", "按目录", icon("folder"));
  addNav(top, "all", "全部文件", icon("files"), all.length);
  for (const [e, n] of groups) addNav(list, "ext:" + e, e, dot(kind(e)[1]), n);
  const selected = info.scope.length && info.scope[0];
  $("projectName").textContent = selected
    ? info.scope.length > 1
      ? "已选 " + info.scope.length + " 项"
      : selected.split("/").pop()
    : info.name || "整个项目";
  $("scope").title = (selected ? info.scope.join("、") : info.name + " · 整个项目") + " ｜ 切换统计范围";
  $("exclude").textContent = "已排除 " + num.format(info.excluded);
  $("skip").hidden = !skips.length;
  $("skip").textContent = "已跳过 " + num.format(skips.length);
}
function initial() {
  view = "overview";
  folder = "";
  sort = "total";
  dir = -1;
  page = 0;
  selection = null;
  historyStack = [];
  $("search").value = "";
}
function jump(key, path = "", drill = false) {
  drawer = false;
  setSidebar();
  if (drill)
    historyStack.push({
      view,
      folder,
      sort,
      dir,
      page,
      selection,
      q: $("search").value,
      y: $("grid").scrollTop,
      x: $("grid").scrollLeft,
    });
  else {
    historyStack = [];
    $("search").value = "";
  }
  view = key;
  folder = path;
  sort = view === "skip" ? "path" : "total";
  dir = view === "skip" ? 1 : -1;
  page = 0;
  selection = null;
  $("grid").scrollLeft = 0;
  render();
  $("side").querySelector(".on")?.scrollIntoView({ block: "nearest" });
}
function back() {
  const old = historyStack.pop();
  if (!old) {
    jump("overview");
    return;
  }
  ({ view, folder, sort, dir, page, selection } = old);
  $("search").value = old.q;
  render();
  $("grid").scrollTo(old.x, old.y);
  $("table").querySelector(".selected")?.focus({ preventScroll: true });
}
function updateNav() {
  const active =
    view === "overview"
      ? "类型总览"
      : byDir()
        ? "按目录"
        : view === "all"
          ? "全部文件"
          : view === "skip"
            ? "已跳过"
            : kind(view.slice(4))[0] + " 文件";
  $("crumb").textContent =
    view === "trend" ? "代码趋势" : folder ? "目录 / " + folder.slice(0, -1) : active;
  $("crumb").title = $("crumb").textContent;
  $("back").hidden = view === "overview";
  $("clear").hidden = !$("search").value;
  for (const b of $("side").querySelectorAll("button")) {
    const on = b.dataset.key === view;
    b.classList.toggle("on", on);
    b.setAttribute("aria-current", on ? "page" : "false");
  }
}
function prepare() {
  const q = currentQuery();
  const files = (view === "skip" ? skips : all).filter(
    (f) =>
      (!isExt() || f.ext === view.slice(4)) &&
      (!folder || f.path.startsWith(folder)) &&
      (!q || f.path.toLowerCase().includes(q) || kind(f.ext)[0].toLowerCase().includes(q)),
  );
  summary = aggregate(files, "合计");
  if (isGroup()) {
    const map = new Map();
    for (const f of files) {
      let k = f.ext;
      if (byDir()) {
        let i = f.path.indexOf("/", folder.length);
        k = i < 0 ? f.path : f.path.slice(0, i + 1);
      }
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(f);
    }
    gridData = [...map].map(([k, fs]) => {
      let label = k;
      if (byDir() && k.endsWith("/")) {
        // Merge single-child folders without losing their project-relative path.
        const first = fs[0].path;
        let j = first.indexOf("/", label.length);
        while (j >= 0 && fs.every((f) => f.path.startsWith(first.slice(0, j + 1)))) {
          label = first.slice(0, j + 1);
          j = first.indexOf("/", label.length);
        }
      }
      const row = aggregate(fs, label);
      if (byDir()) {
        row.entry = label;
        row.folder = k.endsWith("/");
        row.ext = fs[0].ext;
      }
      row.tone = byDir() ? "#668ff1" : kind(k)[1];
      return row;
    });
    summary.share = summary.total ? 100 : 0;
    for (const r of gridData) r.share = summary.total ? (100 * r.total) / summary.total : 0;
  } else gridData = files;
}
function shown(k) {
  return prefs.relative && Object.hasOwn(percent, k) ? percent[k] : k;
}
function cmp(a, b) {
  const k = sort === "mix" ? "cp" : shown(sort);
  return (
    dir * (typeof a[k] === "string" ? byName.compare(a[k], b[k]) : a[k] - b[k]) ||
    byName.compare(a.path, b.path)
  );
}
function sortBy(k) {
  if (sort === k) dir *= -1;
  else {
    sort = k;
    dir = ["path", "ext", "entry", "skip"].includes(k) ? 1 : -1;
  }
  page = 0;
  gridData.sort(cmp);
  paint();
}
function getColumns() {
  if (view === "skip") return ["path", "skip", "size"];
  const keys = isGroup() ? groupKeys : fileKeys;
  return [
    byDir() ? "entry" : isGroup() ? "ext" : "path",
    ...keys.filter((k) => !prefs.hidden.includes(k)),
  ];
}
function layout() {
  const w = $("grid").clientWidth;
  const widths = {
    ext: 154,
    entry: 180,
    path: 242,
    n: 76,
    total: 90,
    share: 162,
    mix: 126,
    code: 80,
    comments: 75,
    blank: 73,
    avg: 90,
    min: 90,
    max: 90,
    size: 98,
    meanSize: 100,
    minSize: 100,
    maxSize: 100,
    skip: 208,
  };
  if (w < 880)
    Object.assign(widths, {
      ext: 133,
      entry: 150,
      path: 196,
      n: 65,
      total: 78,
      share: 130,
      mix: 94,
      code: 69,
      comments: 68,
      blank: 65,
      size: 86,
    });
  if (w < 760)
    Object.assign(widths, {
      ext: 125,
      path: 186,
      share: 93,
      mix: 75,
      n: 61,
      comments: 70,
      blank: 68,
      code: 75,
      total: 85,
      size: 86,
    });
  if (w < 690) Object.assign(widths, { share: 75, ext: 122, path: 172 });
  const grid = $("grid");
  grid.classList.toggle("small", w < 880);
  grid.classList.toggle("tiny", w < 760);
  grid.classList.toggle("mini", w < 690);
  const min = columns.reduce((n, k) => n + widths[k], 0),
    extra = Math.max(0, w - min);
  const factor = (k) =>
    k === "path" || k === "entry" ? 5 : k === "share" || k === "mix" ? 2.2 : k === "ext" ? 1.5 : 1;
  const weight = columns.reduce((n, k) => n + factor(k), 0);
  grid.classList.toggle("shortName", widths.ext + (extra * factor("ext")) / weight < 177);
  const table = $("table");
  table.style.width = Math.max(min, w) + "px";
  table.querySelector("colgroup").replaceChildren(
    ...columns.map((k) => {
      const c = make("col");
      c.style.width = widths[k] + (extra * factor(k)) / weight + "px";
      return c;
    }),
  );
}
const observer = new ResizeObserver(() => {
  if (info && columns.length) layout();
});
observer.observe($("grid"));
function headerRow() {
  const tr = make("tr");
  for (const k of columns) {
    const th = make("th");
    th.dataset.k = k;
    th.tabIndex = 0;
    th.scope = "col";
    if (Object.hasOwn(parts, k) && columns.includes("mix")) th.append(dot(parts[k]));
    th.append(document.createTextNode(labels[k] + (shown(k) !== k ? " %" : "")));
    if (sort === k) {
      th.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
      th.append(icon(dir === 1 ? "asc" : "desc"));
    }
    th.title =
      k === "mix"
        ? "按代码占比排序"
        : k === "share"
          ? "占当前筛选范围总行数的比例"
          : "按" + labels[k] + "排序";
    th.onclick = () => sortBy(k);
    th.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        sortBy(k);
        $("table").querySelector("th[aria-sort]")?.focus();
      }
    };
    tr.append(th);
  }
  return tr;
}
function segment(value, tone) {
  const n = make("i");
  n.style.width = value + "%";
  n.style.setProperty("--tone", tone);
  if (value > 0) n.style.minWidth = "2px";
  return n;
}
function graph(f, sum, mix) {
  const box = make("div");
  box.className = "share";
  const rail = make("div");
  rail.className = "rail";
  box.append(rail);
  if (mix) {
    rail.classList.add("multi");
    const hints = [];
    for (const [key, tone] of Object.entries(parts)) {
      const v = f[percent[key]];
      if (v) rail.append(segment(v, tone));
      hints.push(labels[key] + " " + num.format(f[key]) + " 行 (" + v.toFixed(1) + "%)");
    }
    box.title = hints.join(" · ");
    box.setAttribute("aria-label", box.title);
  } else {
    if (sum && f.total && view === "overview") {
      rail.classList.add("multi");
      for (const row of gridData
        .filter((r) => r.share >= 3)
        .sort((a, b) => b.share - a.share)
        .slice(0, 8))
        rail.append(segment(row.share, row.tone));
      const rest = Math.max(
        0,
        100 - [...rail.children].reduce((n, c) => n + parseFloat(c.style.width), 0),
      );
      if (rest > 0.01) rail.append(segment(rest, "#8792a9"));
    } else rail.append(segment(f.share, f.tone || "#668ff1"));
    box.append(make("span", f.share > 0 && f.share < 0.1 ? "<0.1%" : f.share.toFixed(1) + "%"));
  }
  return box;
}
function marked(cls, text) {
  const span = make("span");
  span.className = cls;
  const q = currentQuery(),
    i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) span.textContent = text;
  else span.append(text.slice(0, i), make("mark", text.slice(i, i + q.length)), text.slice(i + q.length));
  return span;
}
function qInPath(path, last) {
  const q = currentQuery();
  return q && path.toLowerCase().includes(q) && !last.toLowerCase().includes(q);
}
function rowName(f, k) {
  const div = make("div");
  div.className = "file";
  const isFolder = k === "entry" && f.folder;
  div.append(isFolder ? icon("folder") : fileIcon(f.ext));
  if (isFolder) div.style.setProperty("--tone", "var(--link)");
  if (k === "ext") {
    const name = kind(f.ext)[0];
    div.append(marked("filename", name));
    if (lang.has(f.ext)) div.append(makeLabel("ext", "." + f.ext));
    div.title = f.ext + " · 查看 " + num.format(f.n) + " 个文件";
  } else {
    const i = f.path.lastIndexOf("/");
    div.append(
      marked(
        "filename",
        k === "entry" ? f.path.slice(folder.length, isFolder ? -1 : undefined) : f.path.slice(i + 1),
      ),
    );
    if (k === "path" && i > 0) {
      const path = f.path.slice(0, i);
      const last = path.split("/").pop();
      const dir = marked("dirname", qInPath(path, last) ? path : last);
      div.append(dir);
    }
    div.title = f.path;
  }
  if (view !== "skip") {
    const a = icon(isFolder || k === "ext" ? "right" : "open");
    a.classList.add("afford");
    div.append(a);
  }
  return div;
}
function makeLabel(cls, text) {
  const n = make("span", text);
  n.className = cls;
  return n;
}
function rowFor(f, sum = false) {
  const tr = make("tr");
  for (const k of columns) {
    const td = make("td");
    td.dataset.k = k;
    if (["path", "entry", "ext"].includes(k)) {
      if (!sum) td.append(rowName(f, k));
      else td.textContent = columns.includes("n") ? "合计" : "合计 · " + num.format(f.n) + " 个文件";
    } else if (k === "share" || k === "mix") td.append(graph(f, sum, k === "mix"));
    else {
      const key = shown(k);
      td.textContent = display(key, f[key]);
      td.title = Object.hasOwn(percent, k)
        ? num.format(f[k]) + " 行 · " + display(percent[k], f[percent[k]])
        : k === "size" || k.endsWith("Size")
          ? num.format(Math.round(f[k])) + " 字节"
          : td.textContent;
    }
    tr.append(td);
  }
  if (sum) return tr;
  if (view === "skip") {
    tr.className = "skip";
    return tr;
  }
  const drill = view === "overview" || f.folder;
  tr.tabIndex = -1;
  if (selection === f.path) tr.classList.add("selected");
  const choose = () => {
    selection = f.path;
    $("table").querySelector(".selected")?.classList.remove("selected");
    tr.classList.add("selected");
  };
  const activate = () => {
    choose();
    if (view === "overview") jump("ext:" + f.ext, "", true);
    else if (f.folder) jump("dir", f.entry, true);
    else send("open", { path: f.path });
  };
  tr.onclick = (e) => {
    if (drill || e.target.closest(".afford")) activate();
    else choose();
  };
  tr.ondblclick = () => {
    if (!drill) activate();
  };
  tr.onfocus = choose;
  tr.onkeydown = (e) => {
    if (e.key === "Enter" || (e.key === "ArrowRight" && drill)) {
      e.preventDefault();
      activate();
      if (drill) $("table").querySelector("tbody tr")?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      (e.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling)?.focus();
    }
  };
  return tr;
}
function hint() {
  const s =
    view === "skip"
      ? "跳过项不计入合计"
      : byDir()
        ? "单击进入目录 · 双击打开文件"
        : isGroup()
          ? "单击类型查看文件"
          : "双击或按 Enter 打开文件";
  return s + (view === "overview" ? "" : "  ·  Esc 返回");
}
function note(s, warn = false, expire = false) {
  clearTimeout(noticeTime);
  $("note").textContent = s;
  $("note").title = s;
  $("note").classList.toggle("warn", warn);
  if (expire) noticeTime = setTimeout(() => note(hint()), 3600);
}
function empty(message, action, fn) {
  $("empty").hidden = false;
  $("message").textContent = message;
  $("recover").hidden = !action;
  $("recover").textContent = action || "";
  $("recover").onclick = fn || null;
}
function paint(keep = false) {
  if (!info) return;
  const t = $("table"),
    grid = $("grid"),
    y = grid.scrollTop,
    x = grid.scrollLeft;
  const pages = Math.max(1, Math.ceil(gridData.length / pageSize));
  page = Math.max(0, Math.min(page, pages - 1));
  columns = getColumns();
  layout();
  t.tHead.replaceChildren(headerRow());
  const slice = gridData.slice(page * pageSize, (page + 1) * pageSize);
  t.tBodies[0].replaceChildren(...slice.map((f) => rowFor(f)));
  const first = t.querySelector("tbody .selected") || t.querySelector("tbody tr:not(.skip)");
  if (first) first.tabIndex = 0;
  t.tFoot.replaceChildren(...(view === "skip" ? [] : [rowFor(summary, true)]));
  t.hidden = !gridData.length;
  $("empty").hidden = !t.hidden;
  if (t.hidden) {
    if (currentQuery()) empty("没有匹配的文件", "清空搜索", clearSearch);
    else if (folder || isExt()) empty("当前范围没有匹配的文件", "返回总览", () => jump("overview"));
    else if (skips.length) empty("没有可计入的文件", "查看跳过的文件", () => jump("skip", "", true));
    else empty("没有可统计的文件", "检查排除规则", settings);
  }
  $("pager").hidden = pages === 1;
  $("page").textContent = page + 1 + " / " + pages;
  $("prev").disabled = page === 0;
  $("next").disabled = page === pages - 1;
  $("csv").disabled = !gridData.length || loading;
  grid.scrollTo(keep ? x : 0, keep ? y : 0);
  const status = $("status");
  status.className = info.partial ? "warn" : "ok";
  const stats =
    num.format(summary.n) +
    " 个文件" +
    (view === "skip" ? "" : "  ·  " + num.format(summary.total) + " 行");
  status.textContent = (info.partial ? "统计不完整  ·  " : currentQuery() ? "匹配 " : "") + stats;
  status.title = info.partial ? "达到检索上限或存在范围外文件，请缩小统计范围" : stats;
  if (!loading) note(hint());
}
function render(keep = false) {
  if (!info) return;
  updateNav();
  if (trends.show(view === "trend")) return;
  prepare();
  gridData.sort(cmp);
  paint(keep);
}
function busy(on) {
  loading = on;
  document.body.classList.toggle("loading", on);
  for (const id of ["scope", "refresh", "project", "current", "settings", "exclude"]) $(id).disabled = on;
  for (const id of ["display", "settings", "exclude"]) $(id).disabled = on || !info;
  $("csv").disabled = on || !gridData.length;
  $("progress").hidden = !on;
  clearTimeout(timeout);
  if (on) {
    $("progress").style.width = "4%";
    note("正在统计…");
    if (!info) empty("正在统计项目文件…");
    timeout = setTimeout(() => fail("未收到响应，请确认项目已打开且已授权。"), 90000);
  }
}
function request(op, extra) {
  hideMenus();
  busy(true);
  send(op, extra);
}
function fail(s) {
  pending = null;
  busy(false);
  if (!info) empty(s, "重试", () => request("ready"));
  note(s, true);
}
function receive(text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  switch (m.op) {
    case "trend":
      trends.accept(m);
      break;
    case "reload":
      initial();
      request("ready");
      break;
    case "busy":
      busy(true);
      break;
    case "progress": {
      const msg = "已扫描 " + num.format(m.done) + " / " + num.format(m.total);
      busy(true);
      $("progress").style.width = Math.max(4, (m.done * 100) / m.total) + "%";
      note(msg);
      if (!info) empty(msg);
      break;
    }
    case "start":
      pending = m;
      batch = [];
      break;
    case "rows":
      if (pending) batch.push(...m.rows);
      break;
    case "done": {
      if (!pending || batch.length !== pending.count) {
        fail("结果接收不完整，请重新刷新。");
        return;
      }
      const changed =
        info?.name !== pending.name || JSON.stringify(info?.scope) !== JSON.stringify(pending.scope);
      const remainTrend = view === "trend";
      if (changed) initial();
      trends.invalidate(changed);
      if (!info && pending.appearance) {
        const a = pending.appearance;
        prefs = {
          compact: a.compact === true,
          relative: a.relative === true,
          folded: a.folded === true,
          hidden: Array.isArray(a.hidden)
            ? a.hidden.filter((k) => k !== "total" && Object.hasOwn(labels, k))
            : basePrefs().hidden,
        };
      }
      info = pending;
      pending = null;
      all = batch.filter((f) => !f.skip).map(enrich);
      skips = batch.filter((f) => f.skip).map(enrich);
      batch = [];
      if (changed && info.scope.length && all.length === 1) view = "all";
      if (remainTrend) view = "trend";
      if ((view === "skip" && !skips.length) || (isExt() && !all.some((f) => f.ext === view.slice(4))))
        initial();
      busy(false);
      setSidebar();
      navigation();
      render(!changed);
      break;
    }
    case "error":
      fail(m.error);
      break;
  }
}
const menus = [
  ["scope", "scopes"],
  ["display", "options"],
];
function hideMenus() {
  for (const [id, name] of menus) {
    $(name).hidden = true;
    $(id).setAttribute("aria-expanded", "false");
  }
}
function toggleMenu(id, name) {
  const show = $(name).hidden;
  hideMenus();
  if (!show) return;
  if (id === "display") fields();
  const b = $(id).getBoundingClientRect(),
    pane = $(name);
  pane.hidden = false;
  pane.style.left =
    Math.max(
      4,
      Math.min(innerWidth - pane.offsetWidth - 4, id === "scope" ? b.left : b.right - pane.offsetWidth),
    ) + "px";
  $(id).setAttribute("aria-expanded", "true");
}
for (const [id, name] of menus) $(id).onclick = () => toggleMenu(id, name);
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".menu,#scope,#display")) hideMenus();
  if (drawer && !e.target.closest("#side,#toggle")) {
    drawer = false;
    setSidebar();
  }
});
window.addEventListener("resize", hideMenus);
narrow.addEventListener("change", () => {
  drawer = false;
  setSidebar();
});
$("toggle").onclick = () => {
  if (narrow.matches) drawer = !drawer;
  else {
    prefs.folded = !prefs.folded;
    persist();
  }
  setSidebar();
};
function fields() {
  $("compact").checked = prefs.compact;
  $("relative").checked = prefs.relative;
  $("fields").replaceChildren();
  for (const k of [...groupKeys, "mix"]) {
    if (k === "total") continue;
    const l = make("label"),
      c = make("input");
    c.type = "checkbox";
    c.checked = !prefs.hidden.includes(k);
    c.dataset.col = k;
    l.append(c, labels[k]);
    $("fields").append(l);
    c.onchange = () => {
      prefs.hidden = prefs.hidden.filter((key) => key !== k);
      if (!c.checked) prefs.hidden.push(k);
      if (sort === k && !c.checked) {
        sort = "total";
        dir = -1;
      }
      persist();
      render(true);
    };
  }
}
$("compact").onchange = () => {
  prefs.compact = $("compact").checked;
  setSidebar();
  persist();
};
$("relative").onchange = () => {
  prefs.relative = $("relative").checked;
  persist();
  render(true);
};
$("defaults").onclick = () => {
  prefs = basePrefs();
  sort = "total";
  dir = -1;
  setSidebar();
  fields();
  persist();
  render();
};
const fill = (cfg) => {
  for (const id of ["dirs", "types", "max"]) $(id).value = cfg[id];
};
function settings() {
  if (!info || loading) return;
  hideMenus();
  fill(info.config);
  $("prefs").showModal();
}
$("settings").onclick = $("exclude").onclick = settings;
$("close").onclick = $("cancel").onclick = () => $("prefs").close();
$("reset").onclick = () => fill(info.defaults);
$("form").onsubmit = (e) => {
  e.preventDefault();
  $("prefs").close();
  request("save", { config: { dirs: $("dirs").value, types: $("types").value, max: +$("max").value } });
};
$("csv").onclick = async () => {
  if (view === "trend") return trends.exportCsv();
  const keys =
    view === "skip"
      ? ["path", "skip", "size"]
      : isGroup()
        ? [byDir() ? "entry" : "ext", ...groupKeys, "cp", "mp", "bp"]
        : ["path", "total", "code", "cp", "comments", "mp", "blank", "bp", "size"];
  const lines = [
    keys
      .map((k) =>
        csvCell(
          labels[k] + (k === "size" || k.endsWith("Size") ? " (字节)" : k === "share" ? " (%)" : ""),
        ),
      )
      .join(","),
  ];
  for (const f of gridData)
    lines.push(keys.map((k) => csvCell(typeof f[k] === "number" ? +f[k].toFixed(3) : f[k])).join(","));
  try {
    const saved = await bridge.saveFile({
      name:
        "Statistic-" +
        (view === "skip" ? "Skipped" : byDir() ? "Folders" : isGroup() ? "Overview" : "Files") +
        ".csv",
      data: "\uFEFF" + lines.join("\r\n") + "\r\n",
    });
    if (saved) note("已导出 " + num.format(lines.length - 1) + " 条记录", false, true);
  } catch (e) {
    note("导出失败：" + e, true);
  }
};
for (const id of ["refresh", "project", "current"])
  $(id).onclick = () => {
    if (id === "refresh" && view === "trend") trends.load();
    else request(id);
  };
$("prev").onclick = () => {
  page--;
  paint();
};
$("next").onclick = () => {
  page++;
  paint();
};
$("back").onclick = back;
$("skip").onclick = () => (view === "skip" ? back() : jump("skip", "", true));
function clearSearch() {
  $("search").value = "";
  page = 0;
  render();
}
$("search").oninput = () => {
  page = 0;
  selection = null;
  render();
};
document.addEventListener("keydown", (e) => {
  if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || $("prefs").open || $("dateRange").open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (!$("options").hidden || !$("scopes").hidden) hideMenus();
    else if (drawer) {
      drawer = false;
      setSidebar();
    } else if ($("search").value) clearSearch();
    else if (e.target === $("search")) $("search").blur();
    else if (view !== "overview") back();
    return;
  }
  if (view === "trend") return;
  if (e.key === "/" && e.target !== $("search")) {
    e.preventDefault();
    hideMenus();
    $("search").focus();
    $("search").select();
  } else if (e.target === $("search") && ["ArrowDown", "Enter"].includes(e.key)) {
    e.preventDefault();
    $("table").querySelector("tbody tr:not(.skip)")?.focus();
  } else if (e.key === "ArrowLeft" && e.target.closest("tbody") && view !== "overview") {
    e.preventDefault();
    back();
  }
});
