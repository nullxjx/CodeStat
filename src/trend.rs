// Pin HEAD once. Each view request reads at most one page, so the panel
// can display real progress, stop, or begin another scan between batches.
use super::{Config, excluded, ext, patterns, within};
use openidea_plugin::{Error, ProgramState, Project, host};

use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub(super) struct History {
    token: u64,
    cursor: String,
    done: usize,
    total: usize,
    batch: usize,
    paths: Vec<String>,
    dirs: Vec<String>,
    types: Vec<String>,
}

struct Selection<'a> {
    dirs: Vec<String>,
    types: Vec<String>,
    scope: BTreeSet<&'a str>,
}
impl Selection<'_> {
    fn language(&self, path: &str) -> Option<String> {
        if !within(path, &self.scope) {
            return None;
        }
        let e = ext(path);
        if excluded(path, &e, &self.dirs, &self.types) {
            return None;
        }
        Some(match e.as_str() {
            "tsx" | "mts" | "cts" => "ts".into(),
            "jsx" | "cjs" | "mjs" => "js".into(),
            "pyi" | "pyw" => "py".into(),
            "kts" => "kt".into(),
            "yml" => "yaml".into(),
            "htm" => "html".into(),
            "cc" | "cxx" | "hpp" | "hh" | "hxx" => "cpp".into(),
            _ => e,
        })
    }
}
fn invalid() -> Error {
    Error::Invalid("Git 统计输出格式不符，未生成趋势。".into())
}
fn number(s: &str) -> Result<i64, Error> {
    s.parse::<u32>().map(i64::from).map_err(|_| invalid())
}

fn oid(s: &str) -> Result<&str, Error> {
    if !matches!(s.len(), 40 | 64) || !s.bytes().all(|x| x.is_ascii_hexdigit()) {
        return Err(invalid());
    }
    Ok(s)
}
fn baseline(mut text: &str, rev: &str, sel: &Selection) -> Result<BTreeMap<String, i64>, Error> {
    let mut counts = BTreeMap::new();
    while !text.is_empty() {
        let (path, tail) = text.split_once('\0').ok_or_else(invalid)?;
        let (n, rest) = tail.split_once('\n').ok_or_else(invalid)?;
        text = rest;
        let path = path
            .strip_prefix(rev)
            .and_then(|s| s.strip_prefix(':'))
            .ok_or_else(invalid)?;
        if let Some(lang) = sel.language(path) {
            *counts.entry(lang).or_default() += number(n.trim())?
        }
    }

    Ok(counts)
}

// A page has one timestamp per commit. Group only identical timestamps;
// the panel uses local calendar days (including daylight saving changes).
#[derive(Default)]
struct Page {
    next: String,
    count: usize,
    first: Option<i64>,
    changes: BTreeMap<i64, BTreeMap<String, [i64; 2]>>,
}
fn parse(text: &str, sel: &Selection) -> Result<Page, Error> {
    if !text.ends_with('\0') {
        return Err(invalid());
    }
    let mut page = Page::default();
    let mut stamp = None;
    let mut records = text.split('\0');
    // grep counts only regular blobs. Skip the corresponding side of symlink
    // and submodule diffs, which numstat otherwise treats as one-line files.
    let mut special = BTreeMap::new();
    while let Some(record) = records.next() {
        let row = record.trim_start_matches(['\n', '\r']);
        if row.is_empty() {
            continue;
        }
        if let Some(header) = row.strip_prefix('@') {
            special.clear();
            let (ts, parents) = header.split_once(':').ok_or_else(invalid)?;
            let t = ts.parse::<i64>().map_err(|_| invalid())?;
            page.first = Some(page.first.map_or(t, |x| x.min(t)));
            stamp = Some(t);
            page.count += 1;
            page.next = match parents.split_whitespace().next() {
                Some(hash) => oid(hash)?.to_owned(),
                None => String::new(),
            };
            continue;
        }
        let t = stamp.ok_or_else(invalid)?;
        if let Some(raw) = row.strip_prefix(':') {
            let mut parts = raw.split_whitespace();
            let old = parts.next().ok_or_else(invalid)?;
            let new = parts.next().ok_or_else(invalid)?;
            let path = records
                .next()
                .filter(|x| !x.is_empty())
                .ok_or_else(invalid)?;
            let skip = |mode: &str| matches!(mode, "120000" | "160000");
            if skip(old) || skip(new) {
                special.insert(path, (skip(old), skip(new)));
            }
            continue;
        }
        let mut parts = row.splitn(3, '\t');
        let (Some(a), Some(d), Some(path)) = (parts.next(), parts.next(), parts.next()) else {
            return Err(invalid());
        };
        if a == "-" && d == "-" {
            continue;
        }
        let Some(lang) = sel.language(path) else {
            continue;
        };

        let (skip_old, skip_new) = special.get(path).copied().unwrap_or_default();
        if (skip_old || d == "0") && (skip_new || a == "0") {
            continue;
        }
        let v = page.changes.entry(t).or_default().entry(lang).or_default();
        if !skip_new {
            v[0] += number(a)?;
        }
        if !skip_old {
            v[1] += number(d)?;
        }
    }
    Ok(page)
}
const GLOBAL: &[&str] = &[
    "--no-pager",
    "--no-optional-locks",
    "--no-lazy-fetch",
    "-c",
    "log.showSignature=false",
    "-c",
    "grep.lineNumber=false",
    "-c",
    "grep.fullName=false",
    "-c",
    "core.fsmonitor=false",
];
fn run(p: &Project, args: &[&str]) -> Result<String, Error> {
    let cmd = host::Command::new("git").args(GLOBAL).args(args);
    let out = host::run_captured(
        &cmd,
        Some(p),
        None,
        Some(host::ProcessOptions {
            max_output_bytes: Some(24 << 20),
            buffer_bytes: None,
        }),
    )?;
    if out.status == Some(0)
        || (args[0] == "grep"
            && out.status == Some(1)
            && out.stderr.is_empty()
            && out.stdout.is_empty())
    {
        return Ok(out.stdout);
    }
    let reason = if out.stderr.contains("unknown option") || out.stderr.contains("unknown switch") {
        "当前 Git 版本不支持所需参数，请使用较新的 Git。"
    } else if args[0] == "rev-parse" {
        "没有找到可读取的本地 Git 提交，请确认已打开可信的 Git 项目。"
    } else {
        "读取 Git 历史失败，请检查本地提交是否齐全。"
    };
    Err(Error::Invalid(reason.into()))
}

pub(super) fn read(
    p: &Project,
    cfg: &Config,
    m: &Value,
    slot: &mut Option<History>,
) -> Result<Value, Error> {
    let token = m["token"].as_u64().ok_or_else(invalid)?;
    if m["op"] == "trendNext" {
        let hist = slot
            .as_mut()
            .filter(|h| h.token == token && m["done"].as_u64() == Some(h.done as u64))
            .ok_or_else(|| Error::Invalid("本次统计已失效，请重新加载。".into()))?;
        let page = hist.advance(p)?;
        if hist.done == hist.total {
            *slot = None;
        }
        return Ok(page);
    }
    *slot = None;
    if host::program_state("git", Some(p))? != ProgramState::Ready {
        return Err(Error::Denied("process:git".into()));
    }
    let result = run(
        p,
        &["rev-parse", "--is-shallow-repository", "--verify", "HEAD"],
    )?;
    let (shallow, rev) = result.trim().split_once('\n').ok_or_else(invalid)?;
    if shallow.trim() == "true" {
        return Err(Error::Invalid(
            "当前为浅克隆，历史不完整，无法可靠回推代码量。".into(),
        ));
    }
    let rev = oid(rev)?;
    let mut args = vec!["rev-list", "--first-parent", "--count"];
    let since;
    if !m["since"].is_null() {
        since = format!("--since=@{}", m["since"].as_u64().ok_or_else(invalid)?);
        args.push(&since);
    }
    args.extend([rev, "--"]);
    let total = run(p, &args)?
        .trim()
        .parse::<usize>()
        .map_err(|_| invalid())?;
    let hist = History {
        token,
        cursor: rev.into(),
        done: 0,
        total,
        batch: 96,
        paths: serde_json::from_value(m["scope"].clone()).map_err(|_| invalid())?,
        dirs: patterns(&cfg.dirs),
        types: patterns(&cfg.types),
    };
    let raw = run(
        p,
        &[
            "grep",
            "--no-color",
            "-I",
            "--no-textconv",
            "-c",
            "-z",
            "-e",
            "^",
            rev,
            "--",
            ".",
        ],
    )?;
    let counts = baseline(&raw, rev, &hist.selection())?;
    if total > 0 {
        *slot = Some(hist);
    }
    Ok(json!({"done":0,"total":total,"head":&rev[..10],"counts":counts}))
}
impl History {
    fn selection(&self) -> Selection<'_> {
        Selection {
            dirs: self.dirs.clone(),
            types: self.types.clone(),
            scope: self.paths.iter().map(String::as_str).collect(),
        }
    }
    fn advance(&mut self, p: &Project) -> Result<Value, Error> {
        // No pathspec here: count and page traversal must include empty commits
        // and merges alike. --relative restricts the emitted file rows.
        let remaining = self.total - self.done;
        let mut size = self.batch.min(remaining);
        let page = loop {
            let result = run(
                p,
                &[
                    "log",
                    "--no-color",
                    "--first-parent",
                    "--diff-merges=first-parent",
                    "--root",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--relative",
                    "--no-renames",
                    "--raw",
                    "--abbrev=12",
                    "--numstat",
                    "-z",
                    "--format=@%ct:%P",
                    &format!("--max-count={size}"),
                    &self.cursor,
                    "--",
                ],
            );
            match result {
                Ok(raw) => {
                    let page = parse(&raw, &self.selection())?;
                    if page.count != size || (size < remaining && page.next.is_empty()) {
                        return Err(invalid());
                    }
                    break page;
                }
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                Err(e @ Error::Denied(_)) => return Err(e),
                Err(_) if size > 1 => {
                    size /= 2;
                    self.batch = size;
                }
                Err(e) => return Err(e),
            }
        };
        self.cursor = page.next;
        self.done += size;
        Ok(json!({"done":self.done,"total":self.total,"first":page.first,"changes":page.changes}))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn selection() -> Selection<'static> {
        Selection {
            dirs: vec!["build".into()],
            types: vec!["png".into()],
            scope: BTreeSet::new(),
        }
    }
    #[test]
    fn grouping_and_first_parent() {
        let a = "a".repeat(40);
        let b = "b".repeat(40);
        let s =
            format!("@24:{a}\0\n2\t0\tsrc/a.ts\0-\t-\tlogo.raw\0@24:{b} {a}\0\n3\t1\tsrc/b.tsx\0");
        let page = parse(&s, &selection()).unwrap();
        assert_eq!(page.next, b);
        assert_eq!(page.count, 2);
        assert_eq!(page.changes[&24]["ts"], [5, 1]);
        let page = parse("@13:\0\n0\t3\tsrc/c.py\0", &selection()).unwrap();
        assert!(page.next.is_empty());
        assert_eq!(page.changes[&13]["py"], [0, 3]);
    }
    #[test]
    fn scope_and_unusual_names() {
        let mut sel = selection();
        sel.scope.insert("src");
        let end = baseline(
            "abc:src/a\n:b.py\x005\nabc:src2/file.go\x004\n",
            "abc",
            &sel,
        )
        .unwrap();
        assert_eq!(end["py"], 5);
        assert_eq!(end.len(), 1);
        let p = parse("@12:\0\n2\t1\tsrc/a\n:b.py\0\n1\t0\tsrc/build/a.go\0", &sel).unwrap();
        assert_eq!(p.changes[&12].len(), 1);
    }
    #[test]
    fn skip_links_and_gitlinks_but_keep_regular_side() {
        let p=parse("@12:\0\n:000000 120000 00 ff A\0@skills\0:160000 160000 00 ff M\0sub\0:120000 100644 00 ff T\0file.py\01\t0\t@skills\01\t1\tsub\04\t1\tfile.py\0",&selection()).unwrap();
        assert_eq!(p.changes[&12].len(), 1);
        assert_eq!(p.changes[&12]["py"], [4, 0]);
    }
    #[test]
    fn refuses_bad_data() {
        for s in [
            "@2:--bad\0",
            "@12:\0\nmalformed\0",
            "@1:\0\n1\t0\ttruncated",
            "no-header\0",
        ] {
            assert!(parse(s, &selection()).is_err());
        }
    }
    #[test]
    fn includes_empty_commits_and_old_history() {
        let p = parse(
            &format!("@1700000000:{}\0@100000000:\0", "a".repeat(40)),
            &selection(),
        )
        .unwrap();
        assert_eq!(p.count, 2);
        assert_eq!(p.first, Some(100000000));
        assert!(p.changes.is_empty());
    }
}
