"use strict";
const trends = (() => {
  const ns = "http://www.w3.org/2000/svg",
    svg = $("lines"),
    plot = $("plot");
  const ui = { mode: "delta", filter: "", sort: "end", order: -1 };
  const fmt = (n) => num.format(n),
    signed = (n) => (n > 0 ? "+" : "") + fmt(n);
  const names = {
    sh: "Shell",
    h: "C / C++ 头文件",
    m: "Objective-C",
    scala: "Scala",
    gradle: "Gradle",
    lua: "Lua",
    dockerfile: "Dockerfile",
    toml: "TOML",
    txt: "纯文本",
    groovy: "Groovy",
    pl: "Perl",
    r: "R",
    proto: "Protobuf",
    svg: "SVG",
    ini: "INI",
    conf: "配置文件",
    less: "Less",
  };
  const nameOf = (e) => (Object.hasOwn(names, e) ? names[e] : kind(e)[0]);
  const shades = ["#73a2fc", "#ef9863", "#3cc3a3", "#ae8cf3", "#e1ba48", "#df789d", "#62bddc", "#91ae7b"];
  const traceNote = "按本地提交日 · 第一父链 · 文本物理行（含注释和空行），不含未提交修改";
  let token = 0,
    result = null,
    inFlight = false,
    scan = null,
    days = [],
    entries = [],
    active = [],
    combo = [],
    points = [],
    pinned = false,
    focusDay = -1;
  let selectedPeriod = "0",
    custom = null;
  const todayKey = () => toDate(Date.now() / 1000);
  // Parse date inputs in the same local time zone as the commit buckets.
  const midnight = (day) => Math.floor(new Date(day + "T00:00:00").getTime() / 1000);
  function selectionStart() {
    if (selectedPeriod === "custom") return midnight(custom.from);
    return selectedPeriod === "0" ? null : boundaries(+selectedPeriod)[0];
  }
  function boundaries(n) {
    const t = new Date();
    return Array.from({ length: n + 1 }, (_, i) =>
      Math.floor(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1 - n + i).getTime() / 1000),
    );
  }
  function toDate(sec) {
    const t = new Date(sec * 1000),
      two = (n) => String(n).padStart(2, "0");
    return [t.getFullYear(), two(t.getMonth() + 1), two(t.getDate())].join("-");
  }
  function invalidate(reset) {
    token++;
    scan = null;
    inFlight = false;
    result = null;
    entries = [];
    points = [];
    focusDay = -1;
    pinned = false;
    if (reset) ui.filter = "";
  }
  function state(title, msg, canRetry = false, needsGrant = false) {
    $("trendProgress").hidden = $("cancelTrend").hidden = !inFlight;
    $("trendState").hidden = false;
    $("trendReport").hidden = true;
    $("trendTitle").textContent = title;
    $("trendReason").textContent = msg;
    $("grant").hidden = !needsGrant;
    $("retry").hidden = !canRetry;
    $("language").disabled = true;
    $("csv").disabled = true;
    $("status").textContent = title;
    $("status").className = canRetry ? "warn" : "";
    $("typeCount").textContent = "";
    $("extensions").replaceChildren();
    note("仅查询本地 Git 历史");
  }

  function progress() {
    if (view !== "trend" || loading) return;
    const { done, total } = scan;
    const track = $("trendTrack");
    const pct = total ? Math.floor((100 * done) / total) : null;
    if (pct === null) track.removeAttribute("aria-valuenow");
    else track.setAttribute("aria-valuenow", pct);
    track.firstElementChild.style.width = pct === null ? "" : pct + "%";
    $("trendPercent").textContent = pct === null ? "" : pct + "%";
    $("trendReason").textContent = total
      ? "已处理 " + fmt(done) + " / " + fmt(total) + " 次提交"
      : "正在定位当前提交，统计文本行数…";
    $("status").textContent = total ? "正在读取代码趋势 · " + pct + "%" : "正在读取代码趋势";
  }
  function load() {
    if (view !== "trend" || loading) return;
    invalidate(false);
    inFlight = true;
    const since = selectionStart();
    scan = {
      since,
      today: toDate(Date.now() / 1000),
      languages: new Map(),
      done: 0,
      total: null,
      first: Infinity,
    };
    state("正在读取代码趋势", "");
    progress();
    $("refresh").disabled = true;
    send("trend", { token, since, scope: info.scope });
  }
  function finish(response) {
    inFlight = false;
    result = response;
    scan = null;
    if (view === "trend" && !loading) present();
  }
  function accept(m) {
    if (m.token !== token || !inFlight) return;
    if (m.error) return finish(m);
    const page = m.page;
    if (
      !page ||
      page.done > page.total ||
      (scan.total !== null && (scan.total !== page.total || page.done <= scan.done))
    )
      return finish({ error: "提交批次不完整，请重试。" });
    if (page.counts) {
      scan.head = page.head;
      for (const [lang, end] of Object.entries(page.counts))
        scan.languages.set(lang, { end, changes: new Map() });
    }
    scan.done = page.done;
    scan.total = page.total;
    if (page.first != null) scan.first = Math.min(scan.first, page.first);
    for (const [stamp, changes] of Object.entries(page.changes || {})) {
      if (scan.since !== null && +stamp < scan.since) continue;
      const day = toDate(+stamp);
      if (day > scan.today || !Number.isFinite(new Date(+stamp * 1000).getTime()))
        return finish({ error: "存在异常提交日期，请检查系统时间。" });
      for (const [key, [a, d]] of Object.entries(changes)) {
        if (!scan.languages.has(key)) scan.languages.set(key, { end: 0, changes: new Map() });
        const map = scan.languages.get(key).changes;
        const [add, del] = map.get(day) || [0, 0];
        map.set(day, [add + a, del + d]);
      }
    }
    if (page.done === page.total) {
      if (scan.since === null && !Number.isFinite(scan.first))
        return finish({ error: "未发现可用的提交历史。" });
      return finish({ series: scan });
    }
    progress();
    // Yield to the webview after each batch. No timer limits the whole scan.
    const id = token;
    setTimeout(() => {
      if (inFlight && token === id) send("trendNext", { token: id, done: page.done });
    }, 0);
  }
  $("cancelTrend").onclick = () => {
    invalidate(false);
    finish({ cancelled: true, error: "已停止请求后续批次，当前批次结束后会丢弃结果。" });
  };
  function show(on) {
    const was = !$("trend").hidden;
    $("trend").hidden = !on;
    $("trendTools").hidden = !on;
    document.body.classList.toggle("trending", on);
    $("legendTitle").textContent = on ? "按语言查看" : "文件类型";
    $("refresh").title = on ? "重新读取本地 Git 历史" : "刷新统计";
    $("csv").title = on ? "导出各语言每日行数和增删量" : "导出当前结果为 CSV，包含全部列和所有页";
    if (!on) {
      if (was) {
        $("compare").querySelector("tbody").replaceChildren();
        navigation();
        updateNav();
        $("refresh").disabled = loading;
      }
      return false;
    }
    $("table").hidden = true;
    $("empty").hidden = true;
    $("pager").hidden = true;
    $("grid").scrollTo(0, 0);
    if ((!result || (result.series && result.series.today !== toDate(Date.now() / 1000))) && !inFlight)
      load();
    else if (inFlight) {
      state("正在读取代码趋势", "");
      progress();
      $("refresh").disabled = true;
    } else present();
    return true;
  }
  function present() {
    $("refresh").disabled = false;
    $("period").disabled = false;
    if (result.error) {
      state(
        result.cancelled ? "已取消统计" : result.permission ? "需要本地 Git 权限" : "暂时无法读取趋势",
        result.error,
        true,
        result.permission,
      );
      return;
    }

    const series = result.series;
    entries = [];
    points = [];
    active = [];
    const lastDay = selectedPeriod === "custom" ? custom.to : series.today;
    const first = new Date((selectionStart() ?? series.first) * 1000);
    first.setHours(0, 0, 0, 0);
    days = [];
    while (toDate(first.getTime() / 1000) <= lastDay) {
      days.push(toDate(first.getTime() / 1000));
      first.setDate(first.getDate() + 1);
    }
    if (!days.length) {
      state("提交日期异常", "请检查系统时间。", true);
      return;
    }
    const index = new Map(days.map((d, i) => [d, i]));
    for (const [key, r] of series.languages) {
      let add = 0,
        del = 0;
      const changes = new Map();
      // The pinned snapshot is HEAD, not necessarily the requested end date.
      // Undo later days without counting them as activity in the selected interval.
      let end = r.end;
      for (const [day, [a, d]] of r.changes) {
        if (day > lastDay) {
          end += d - a;
          continue;
        }
        if (!index.has(day)) continue;
        add += a;
        del += d;
        changes.set(index.get(day), { add: a, del: d });
      }
      if (!add && !del && !end) continue;
      if (end < 0) {
        state("无法完整回推行数", nameOf(key) + " 的期末行数异常，请检查提交历史。", true);
        return;
      }
      let balance = end;
      for (const i of [...changes.keys()].sort((a, b) => b - a)) {
        const c = changes.get(i);
        balance += c.del - c.add;
        if (balance < 0) {
          state(
            "无法完整回推行数",
            nameOf(key) + " 的提交时间或二进制文件变更造成行数异常，请检查历史。",
            true,
          );
          return;
        }
      }
      entries.push({
        key,
        name: nameOf(key),
        changes,
        start: balance,
        end,
        add,
        del,
        delta: add - del,
      });
    }
    entries.sort((a, b) => b.end - a.end || b.add + b.del - a.add - a.del);
    const used = new Set();
    const distinctive = new Map([
      ["java", "#e99156"],
      ["ts", "#558cf0"],
      ["vue", "#35b38d"],
      ["py", "#b587ed"],
      ["sql", "#dc758e"],
      ["js", "#d9ad32"],
      ["go", "#47b9ce"],
      ["md", "#92a1b3"],
    ]);
    for (const [i, e] of entries.entries()) {
      let c = distinctive.get(e.key) || (lang.has(e.key) ? kind(e.key)[1] : null);
      if (!c || used.has(c)) c = shades.find((h) => !used.has(h)) || shades[i % shades.length];
      used.add(c);
      e.color = c;
    }
    if (!entries.length) {
      state(
        "这个范围内没有历史数据",
        days[0] + " 至 " + lastDay + " 没有已提交的文本文件，请调整日期或统计范围。",
        true,
      );
      return;
    }
    if (!entries.some((x) => x.key === ui.filter)) ui.filter = "";
    $("trendState").hidden = true;
    $("trendReport").hidden = false;
    $("language").disabled = false;
    $("language").replaceChildren(
      new Option("全部语言", ""),
      ...entries.map((e) => new Option(e.name, e.key)),
    );
    $("typeCount").textContent = entries.length;
    $("extensions").replaceChildren();
    for (const e of entries) {
      const b = make("button");
      b.dataset.lang = e.key;
      b.title = e.name + " · " + fmt(e.end) + " 行 · 净变化 " + signed(e.delta);
      b.append(dot(e.color), makeLabel("navname", e.name), make("small", signed(e.delta)));
      b.onclick = () => filter(ui.filter === e.key ? "" : e.key);
      $("extensions").append(b);
    }
    refresh();
  }
  function filter(key) {
    ui.filter = key;
    drawer = false;
    setSidebar();
    refresh();
  }
  function refresh() {
    if (view !== "trend" || !entries.length || !result?.series) return;
    active = ui.filter ? entries.filter((e) => e.key === ui.filter) : entries;
    $("language").value = ui.filter;
    $("extensions")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("on", b.dataset.lang === ui.filter));
    $("mode")
      .querySelectorAll("button")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === ui.mode)));
    $("csv").disabled = false;
    const total = (k) => active.reduce((n, x) => n + x[k], 0);
    const metrics = [
      ["期末总行数", fmt(total("end")), ""],
      ["新增行数", "+" + fmt(total("add")), "plus"],
      ["删除行数", "−" + fmt(total("del")), "minus"],
      ["净变化", signed(total("delta")), total("delta") < 0 ? "minus" : "plus"],
    ];
    $("numbers").replaceChildren(
      ...metrics.map(([k, v, cls]) => {
        const el = make("div");
        el.append(make("span", k), makeLabel(cls, v));
        return el;
      }),
    );
    $("numbers").title = "期初 " + fmt(total("start")) + " 行 · " + traceNote;
    $("status").className = "ok";
    $("status").textContent = days[0] + " 至 " + days.at(-1) + "  ·  " + result.series.head;
    $("status").title = traceNote;
    note("已提交文本行，含注释与空行 · 不含本地修改");
    const list = ui.mode === "list",
      bars = ui.mode === "churn";
    $("compare").hidden = !list;
    $("chartKey").hidden = list;
    plot.hidden = list;
    $("tip").hidden = true;
    focusDay = -1;
    pinned = false;
    for (const e of entries) delete e.values;
    if (list) {
      table();
      return;
    }
    combo = days.map((day, i) =>
      active.reduce(
        (s, e) => {
          const v = e.changes.get(i);
          if (!v) return s;
          s.add += v.add;
          s.del += v.del;
          return s;
        },
        { add: 0, del: 0 },
      ),
    );
    $("chartKey").replaceChildren();
    if (bars) {
      for (const [name, c] of [
        ["新增", "var(--up)"],
        ["删除", "var(--down)"],
      ]) {
        const n = make("span");
        n.append(dot(c), name);
        $("chartKey").append(n);
      }
      $("chartKey").append(make("small", ui.filter ? active[0].name : "全部语言合计"));
      points = [];
    } else {
      const delta = ui.mode === "delta";
      points = [...active]
        .sort((a, b) => (delta ? b.add + b.del - a.add - a.del : b.end - a.end))
        .slice(0, 5);
      for (const e of points) {
        let end = e.start;
        e.values = days.map((_, i) => {
          const { add, del } = e.changes.get(i) || { add: 0, del: 0 };
          end += add - del;
          return { end, add, del, delta: end - e.start };
        });
        const b = make("button");
        b.append(dot(e.color), e.name);
        b.onclick = () => filter(ui.filter ? "" : e.key);
        b.title = ui.filter ? "显示全部语言" : "只看 " + e.name;
        $("chartKey").append(b);
      }
      let text = delta ? "相对期初累计" : "每日结束时";
      if (active.length > points.length) text += delta ? " · 变动量前 5" : " · 期末前 5";
      $("chartKey").append(make("small", text));
    }
    if (ui.filter) {
      const b = make("button", "全部语言");
      b.className = "allLang";
      b.onclick = () => filter("");
      $("chartKey").append(b);
    }
    draw();
  }
  function table() {
    const names = [
      ["name", "语言 / 类型"],
      ["start", "期初行数"],
      ["end", "期末行数"],
      ["add", "新增"],
      ["del", "删除"],
      ["delta", "净变化"],
    ];
    const tr = make("tr");
    for (const [k, label] of names) {
      const th = make("th", label + (ui.sort === k ? (ui.order > 0 ? " ↑" : " ↓") : ""));
      th.onclick = () => {
        ui.order = ui.sort === k ? -ui.order : k === "name" ? 1 : -1;
        ui.sort = k;
        table();
      };
      tr.append(th);
    }
    $("compare").querySelector("thead").replaceChildren(tr);
    const data = [...active].sort(
      (a, b) => ui.order * (ui.sort === "name" ? byName.compare(a.name, b.name) : a[ui.sort] - b[ui.sort]),
    );
    $("compare")
      .querySelector("tbody")
      .replaceChildren(
        ...data.map((e) => {
          const row = make("tr");
          const name = make("td");
          name.append(dot(e.color), e.name);
          row.append(
            name,
            make("td", fmt(e.start)),
            make("td", fmt(e.end)),
            make("td", "+" + fmt(e.add)),
            make("td", "−" + fmt(e.del)),
            make("td", signed(e.delta)),
          );
          row.cells[3].className = "plus";
          row.cells[4].className = "minus";
          row.onclick = () => {
            ui.mode = "delta";
            filter(e.key);
          };
          return row;
        }),
      );
  }
  function elem(tag, attrs, text) {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text != null) n.textContent = text;
    svg.append(n);
    return n;
  }
  let geo;
  function draw() {
    if (view !== "trend" || $("trendReport").hidden || plot.hidden || !result?.series || !days.length) return;
    const w = plot.clientWidth,
      h = plot.clientHeight;
    if (!w || !h) return;
    const bars = ui.mode === "churn",
      n = days.length;
    const raw = bars
      ? combo.flatMap((v) => [v.add, -v.del])
      : points.flatMap((e) => e.values.map((v) => v[ui.mode]));
    let lo = Infinity,
      hi = -Infinity;
    for (const v of raw) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (ui.mode !== "end" || points.length > 1) lo = Math.min(0, lo);
    if (ui.mode === "delta") hi = Math.max(0, hi);
    if (hi === lo) {
      lo = Math.max(0, lo - 1);
      hi += 1;
    }
    const steps = h > 190 ? 4 : 3,
      unit = (hi - lo) / steps,
      base = 10 ** Math.floor(Math.log10(unit));
    const step = Math.max(1, ([1, 2, 2.5, 5, 10].find((x) => x * base >= unit) || 10) * base);
    const min = Math.floor(lo / step) * step,
      max = Math.ceil(hi / step) * step;
    const left = 12 + Math.max(fmt(max).length, fmt(min).length) * 7.2,
      top = 13,
      right = w - (days[0].slice(0, 4) !== days.at(-1).slice(0, 4) ? 34 : 24),
      bottom = h - 25;
    const dx = (right - left) / (bars || n === 1 ? n : n - 1),
      X = (i) => left + (i + (bars || n === 1 ? 0.5 : 0)) * dx,
      Y = (v) => top + ((max - v) / (max - min)) * (bottom - top);
    geo = { X, Y, left, right, top, bottom, dx, bars, w, h };
    svg.replaceChildren();
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    for (let v = min; v <= max + step / 10; v += step) {
      const y = Y(v);
      elem("path", {
        d: "M" + left + " " + y + "H" + right,
        stroke: v === 0 ? "var(--border)" : "var(--line)",
        "stroke-dasharray": v === 0 ? "none" : "3 3",
      });
      elem("text", { x: left - 10, y: y + 4, "text-anchor": "end" }, fmt(v));
    }
    const every = Math.min(n - 1, Math.max(1, Math.floor((right - left) / 83)));
    for (let i = 0; i <= every; i++) {
      const j = every ? Math.round((i * (n - 1)) / every) : 0;
      elem(
        "text",
        { x: X(j), y: h - 6, "text-anchor": "middle" },
        days[0].slice(0, 4) === days.at(-1).slice(0, 4)
          ? days[j].slice(5).replace("-", "/")
          : n >= 365
            ? days[j].slice(0, 7).replace("-", "/")
            : days[j].slice(2).replaceAll("-", "/"),
      );
    }
    if (bars) {
      const width = Math.max(1, Math.min(32, dx * 0.68));
      combo.forEach((v, i) => {
        for (const [value, color] of [
          [v.add, "var(--up)"],
          [-v.del, "var(--down)"],
        ]) {
          if (value)
            elem("rect", {
              x: X(i) - width / 2,
              y: Math.min(Y(value), Y(0)),
              width,
              height: Math.max(1, Math.abs(Y(value) - Y(0))),
              fill: color,
              rx: Math.min(2, width / 4),
            });
        }
      });
    } else {
      for (const e of points.slice().reverse()) {
        const d = e.values.map((v, i) => (i ? "L" : "M") + X(i) + " " + Y(v[ui.mode])).join(" ");
        elem("path", {
          d,
          stroke: e.color,
          "stroke-width": 2.1,
          "stroke-linejoin": "round",
          fill: "none",
        });
        elem("circle", {
          cx: X(n - 1),
          cy: Y(e.values[n - 1][ui.mode]),
          r: 3.3,
          fill: e.color,
          stroke: "var(--bg)",
          "stroke-width": 1.2,
        });
      }
    }
    if (focusDay >= 0) inspect(focusDay);
  }
  function dismiss() {
    $("tip").hidden = true;
    focusDay = -1;
    svg.querySelectorAll(".guide").forEach((n) => n.remove());
  }
  function inspect(i) {
    dismiss();
    focusDay = Math.max(0, Math.min(days.length - 1, i));
    const j = focusDay,
      { X, Y, top, bottom, bars, w } = geo,
      x = X(j),
      tip = $("tip");
    elem("line", {
      class: "guide",
      x1: x,
      x2: x,
      y1: top,
      y2: bottom,
      stroke: "var(--muted)",
      "stroke-dasharray": "3 3",
    });
    tip.replaceChildren(
      make(
        "strong",
        days[j] +
          (bars ? " · 当日增删" : ui.mode === "delta" ? " · 总行数 / 累计净变化" : " · 总行数 / 当日净变化"),
      ),
    );
    const rows = bars
      ? [...active]
          .filter((e) => e.changes.has(j))
          .sort(
            (a, b) =>
              b.changes.get(j).add + b.changes.get(j).del - a.changes.get(j).add - a.changes.get(j).del,
          )
          .slice(0, 5)
      : points;
    for (const e of rows) {
      const v = bars ? e.changes.get(j) : e.values[j],
        row = make("div");
      if (!bars)
        elem("circle", {
          class: "guide",
          cx: x,
          cy: Y(v[ui.mode]),
          r: 3.6,
          fill: e.color,
          stroke: "var(--bg)",
          "stroke-width": 1.5,
        });
      row.append(
        dot(e.color),
        make("span", e.name),
        make("b", bars ? "+" + fmt(v.add) + " / −" + fmt(v.del) : fmt(v.end) + " 行"),
      );
      if (!bars) {
        const delta = ui.mode === "delta" ? v.delta : v.add - v.del;
        row.append(makeLabel(delta >= 0 ? "plus" : "minus", signed(delta)));
      }
      tip.append(row);
    }
    const v = combo[j];
    tip.append(make("small", "当日新增 " + fmt(v.add) + " · 删除 " + fmt(v.del)));
    tip.hidden = false;
    tip.style.left = Math.max(0, x + tip.offsetWidth + 14 > w ? x - tip.offsetWidth - 12 : x + 12) + "px";
  }
  const index = (e) => Math.round((e.clientX - plot.getBoundingClientRect().left - geo.X(0)) / geo.dx);
  plot.onpointermove = (e) => {
    if (!pinned && geo) inspect(index(e));
  };
  plot.onpointerleave = () => {
    if (!pinned) dismiss();
  };
  plot.onclick = (e) => {
    if (!geo) return;
    const j = index(e);
    pinned = !(pinned && focusDay === j);
    if (pinned) inspect(j);
    else dismiss();
  };
  plot.onkeydown = (e) => {
    if (e.key === "Escape" && pinned) {
      e.stopPropagation();
      pinned = false;
      dismiss();
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      pinned = true;
      inspect(focusDay < 0 ? days.length - 1 : focusDay + (e.key === "ArrowRight" ? 1 : -1));
    }
  };
  new ResizeObserver(draw).observe(plot);
  $("language").onchange = () => filter($("language").value);
  $("mode").onclick = (e) => {
    if (e.target.dataset.mode) {
      ui.mode = e.target.dataset.mode;
      refresh();
    }
  };

  function changePeriod(value) {
    selectedPeriod = value;
    $("period").value = value;
    const isCustom = value === "custom";
    $("editRange").classList.toggle("active", isCustom);
    $("period").title = isCustom ? custom.from + " 至 " + custom.to : "趋势时间范围";
    $("editRange").title = isCustom ? "修改日期范围 · " + $("period").title : "自定义日期范围";
    const from = selectionStart(),
      cached = result?.series;
    if (
      cached &&
      cached.today === todayKey() &&
      (cached.since === null || (from !== null && cached.since <= from))
    )
      present();
    else load();
  }
  const rangeDialog = $("dateRange"),
    fromField = $("fromDate"),
    toField = $("toDate");
  function quickRange(span) {
    const now = new Date(),
      y = now.getFullYear(),
      month = now.getMonth();
    const from = new Date(y, span === "year" ? 0 : span === "last" ? month - 1 : month, 1);
    const to = span === "last" ? new Date(y, month, 0) : now;
    return { from: toDate(from.getTime() / 1000), to: toDate(to.getTime() / 1000) };
  }
  function checkDates() {
    const from = fromField.value,
      to = toField.value;
    let error = "";
    if (!from || !to) error = "请填写起止日期";
    else if (from > to) error = "开始日期不能晚于结束日期";
    else if (to > todayKey()) error = "不能选择未来日期";
    else if (!fromField.validity.valid || !toField.validity.valid) error = "请选择有效日期";
    $("dateHint").classList.toggle("error", !!error);
    // Date input values are UTC calendar ordinals, not local instants. This
    // counts the two endpoints even across days of 23 or 25 hours.
    const count = 1 + (toField.valueAsNumber - fromField.valueAsNumber) / 86400000;
    $("dateHint").textContent = error || "共 " + fmt(count) + " 天 · 含首尾两天";
    $("applyDates").disabled = !!error;
    for (const b of $("quickDates").children) {
      const span = quickRange(b.dataset.span);
      b.setAttribute("aria-pressed", String(from === span.from && to === span.to));
    }
    return !error;
  }
  function fillDates(range) {
    fromField.value = range.from;
    toField.value = range.to;
    checkDates();
  }
  function openDates() {
    hideMenus();
    fromField.max = toField.max = todayKey();
    fillDates(
      selectedPeriod === "custom"
        ? custom
        : {
            from: toDate(selectionStart() ?? boundaries(30)[0]),
            to: todayKey(),
          },
    );
    rangeDialog.showModal();
  }
  $("period").onchange = () => {
    const next = $("period").value;
    if (next === "custom") {
      // Do not switch the applied range while the dialog is still a draft.
      $("period").value = selectedPeriod;
      openDates();
    } else changePeriod(next);
  };
  $("editRange").onclick = openDates;
  $("closeDates").onclick = $("cancelDates").onclick = () => rangeDialog.close();
  $("quickDates").onclick = (e) => {
    if (e.target.dataset.span) fillDates(quickRange(e.target.dataset.span));
  };
  $("dateForm").oninput = $("dateForm").onchange = checkDates;
  $("dateForm").onsubmit = (e) => {
    e.preventDefault();
    if (!checkDates()) return;
    custom = { from: fromField.value, to: toField.value };
    rangeDialog.close();
    changePeriod("custom");
  };
  $("retry").onclick = load;
  $("grant").onclick = () => send("permissions");
  async function exportCsv() {
    const lines = ["日期,语言,前一日行数,新增,删除,当日净变化,当日行数,累计净变化"];
    const totals = new Map(active.map((e) => [e, e.start]));
    for (let i = 0; i < days.length; i++)
      for (const e of active) {
        const { add, del } = e.changes.get(i) || { add: 0, del: 0 };
        const end = totals.get(e) + add - del;
        totals.set(e, end);
        const v = { add, del, end, delta: end - e.start };
        lines.push(
          [days[i], csvCell(e.name), v.end - v.add + v.del, v.add, v.del, v.add - v.del, v.end, v.delta].join(
            ",",
          ),
        );
      }
    try {
      const dest = await bridge.saveFile({
        name: "Statistic-Trend-" + days[0] + "_" + days.at(-1) + ".csv",
        data: "\uFEFF" + lines.join("\r\n") + "\r\n",
      });
      if (dest) note("已导出 " + fmt(lines.length - 1) + " 条记录");
    } catch (e) {
      note("导出失败：" + e, true);
    }
  }
  return { show, load, invalidate, accept, exportCsv };
})();
setSidebar();
if (bridge) {
  bridge.onMessage(receive);
  request("ready");
} else fail("请在 OpenIDEA 中打开 Statistic Classic。");
