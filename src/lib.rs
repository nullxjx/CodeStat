mod count;
mod trend;
use count::{Counts, count};
use openidea_plugin::views::{View, ViewEvent, Viewport, Views};
use openidea_plugin::{Error, Invocation, Plugin, Project, host, register_plugin};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;

const VIEW: &str = "stats";
const LIMIT: u32 = 10_000;
const MAX: usize = 60_000;
#[derive(Deserialize, Serialize, Clone)]
struct Config {
    dirs: String,
    types: String,
    max: u32,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            dirs: ".git;.idea;.openidea;.gradle;.svn;.hg;.next;.nuxt;.cache;node_modules;target;build;dist;out;coverage;__pycache__;.venv;venv".into(),
            types: "class;jar;war;ear;zip;gz;tgz;rar;7z;tar;dmg;exe;dll;so;dylib;bin;wasm;pyc;pyo;o;a;pdf;png;jpg;jpeg;gif;bmp;webp;avif;ico;tif;tiff;psd;mov;mp4;mp3;wav;ttf;woff;woff2;eot;otf;db;sqlite;ds_store;iml;*.min.js;*.min.css;map".into(),
            max: 4,
        }
    }
}
#[derive(Serialize)]
struct Row {
    path: String,
    ext: String,
    size: usize,
    #[serde(flatten)]
    lines: Counts,
    skip: Option<&'static str>,
}
#[derive(Default)]
struct Classic {
    root: String,
    scope: Vec<String>,
    report: Option<Report>,
    history: Option<trend::History>,
}
#[derive(Default)]
struct Report {
    rows: Vec<Row>,
    partial: bool,
    excluded: usize,
}
fn send(v: Value) -> Result<(), Error> {
    host::post_view_message(VIEW, &v.to_string())
}
fn patterns(s: &str) -> Vec<String> {
    s.split([';', ',', '，', '；', '\n'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase)
        .collect()
}
fn matches(s: &str, p: &str) -> bool {
    if !p.contains('*') {
        return s == p;
    }
    let mut parts = p.split('*');
    let Some(mut rest) = s.strip_prefix(parts.next().unwrap()) else {
        return false;
    };
    let tail = parts.next_back().unwrap();
    let Some(r) = rest.strip_suffix(tail) else {
        return false;
    };
    rest = r;
    for part in parts {
        if let Some((_, r)) = rest.split_once(part) {
            rest = r
        } else {
            return false;
        }
    }
    true
}
fn ext(path: &str) -> String {
    let n = path.rsplit('/').next().unwrap_or(path);
    let suffix = n.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    if !suffix.is_empty() {
        return suffix.to_ascii_lowercase();
    }
    let lower = n.to_ascii_lowercase();
    match lower.as_str() {
        "dockerfile" | "makefile" | "jenkinsfile" | "gemfile" | "rakefile" | "license"
        | "readme" => lower,
        _ => "无扩展名".into(),
    }
}
fn excluded(path: &str, e: &str, dirs: &[String], types: &[String]) -> bool {
    let path = path.to_ascii_lowercase();
    let mut parts = path.rsplit('/');
    let name = parts.next().unwrap_or("");
    parts.any(|d| dirs.iter().any(|p| matches(d, p)))
        || types
            .iter()
            .any(|p| matches(e, p.trim_start_matches('.')) || matches(name, p))
}
fn relative<'a>(root: &str, path: &'a str) -> Option<&'a str> {
    if root == path {
        return Some("");
    }
    path.strip_prefix(root.trim_end_matches('/'))?
        .strip_prefix('/')
}

fn within(path: &str, scopes: &BTreeSet<&str>) -> bool {
    if scopes.is_empty() || scopes.contains("") || scopes.contains(path) {
        return true;
    }
    path.match_indices('/')
        .any(|(i, _)| scopes.contains(&path[..i]))
}
fn candidates(
    p: &Project,
    task: &openidea_plugin::Task,
    root: &str,
    scope: &[String],
) -> Result<(Vec<String>, bool), Error> {
    // A single selected directory should not compete with the rest of a large project
    // for the host's per-query cap. Keep special glob characters literal via the
    // general full-project query plus path-component filtering below.
    let mut prefix = String::new();
    if let [path] = scope
        && !path.is_empty()
    {
        if let Ok(st) = p.stat(path)
            && st.kind == openidea_plugin::FileKind::File
        {
            return Ok((
                vec![format!("{}/{}", root.trim_end_matches('/'), path)],
                false,
            ));
        }
        if !path.contains(['[', ']', '*', '?', '{', '}', '\\']) {
            prefix = format!("{path}/");
        }
    }
    let mut files = p.find_files(&format!("{prefix}**/*"), LIMIT)?;
    if files.len() < LIMIT as usize {
        return Ok((files, false));
    }
    // find_files is capped per query. Partition by the first character of the basename.
    let mut partial = false;
    for class in [
        "a-cA-C", "d-fD-F", "g-iG-I", "j-lJ-L", "m-oM-O", "p-rP-R", "s-uS-U", "v-zV-Z", "!a-zA-Z",
    ] {
        task.report(0, None, Some("正在列出项目文件"));
        if task.is_cancelled() {
            return Err(Error::Invalid("已取消统计".into()));
        }
        let more = p.find_files(&format!("{prefix}**/[{class}]*"), LIMIT)?;
        partial |= more.len() >= LIMIT as usize;
        files.extend(more);
        if files.len() > MAX + LIMIT as usize {
            partial = true;
            break;
        }
    }
    files.sort_unstable();
    files.dedup();
    partial |= files.len() > MAX;
    files.truncate(MAX);
    Ok((files, partial))
}
fn scan(p: &Project, root: &str, scope: &[String], cfg: &Config) -> Result<Report, Error> {
    let task = host::begin_task("Statistic Classic · 统计代码", true);
    let dirs = patterns(&cfg.dirs);
    let types = patterns(&cfg.types);
    let scopes = scope.iter().map(String::as_str).collect();
    let (files, partial) = candidates(p, &task, root, scope)?;
    let mut report = Report {
        partial,
        ..Default::default()
    };
    let mut paths = Vec::new();
    for path in &files {
        let Some(rel) = relative(root, path) else {
            report.partial = true;
            continue;
        };
        if !within(rel, &scopes) {
            continue;
        }
        if excluded(rel, &ext(rel), &dirs, &types) {
            report.excluded += 1;
            continue;
        }
        paths.push(rel);
    }
    let total = paths.len();
    for batch in paths.chunks(64) {
        if task.is_cancelled() {
            return Err(Error::Invalid("已取消统计，保留上次结果".into()));
        }
        task.report(report.rows.len() as u32, Some(total as u32), None);
        if total > 1024 && report.rows.len() % 1024 == 0 {
            send(json!({"op":"progress","done":report.rows.len(),"total":total}))?;
        }
        let texts = p.read_files(batch).unwrap_or_else(|_| vec![]);
        for (i, &path) in batch.iter().enumerate() {
            let e = ext(path);
            let fallback;
            let text = if texts.is_empty() {
                fallback = p.read_file(path).ok();
                fallback.as_deref()
            } else {
                texts[i].as_deref()
            };
            let mut row = Row {
                path: path.into(),
                ext: e,
                size: 0,
                lines: Counts::default(),
                skip: None,
            };
            if let Some(text) = text {
                row.size = text.len();
                if row.size > (cfg.max as usize) << 20 {
                    row.skip = Some("超过大小限制")
                } else if text.as_bytes().contains(&0) {
                    row.skip = Some("二进制内容")
                } else {
                    row.lines = count(text, &row.ext)
                }
            } else {
                row.skip = Some("无法读取或超过宿主限制")
            }
            report.rows.push(row);
        }
    }
    task.report(total as u32, Some(total as u32), None);
    Ok(report)
}
impl Classic {
    fn enter(&mut self, ctx: &Invocation) -> Result<Project, Error> {
        let p = ctx.project().ok_or("请先打开一个项目")?;
        let root = p.root()?;
        if self.root != root {
            *self = Self {
                root,
                ..Default::default()
            }
        }
        Ok(p)
    }
    fn scope_for(&self, paths: Vec<String>) -> Result<Vec<String>, Error> {
        if paths.is_empty() {
            return Err(Error::Invalid("请在项目树中右键选择文件或目录".into()));
        }
        paths
            .iter()
            .map(|s| {
                relative(&self.root, s)
                    .map(String::from)
                    .ok_or_else(|| Error::Invalid("选中项不在当前项目内".into()))
            })
            .collect()
    }
    fn handle_message(&mut self, m: Value, ctx: &Invocation) -> Result<(), Error> {
        let p = self.enter(ctx)?;
        let op = m["op"].as_str().unwrap_or("");
        if op == "permissions" {
            return host::open_permissions();
        }
        if op == "appearance" {
            let v = &m["value"];
            if !v.is_object() || v.to_string().len() > 2048 {
                return Err(Error::Invalid("显示设置无效".into()));
            }
            return host::storage::set("display-v1", &v.to_string());
        }
        if op == "open" {
            let path = m["path"].as_str().ok_or("缺少文件路径")?;
            if self
                .report
                .as_ref()
                .is_some_and(|r| r.rows.iter().any(|f| f.path == path))
            {
                return host::open_location(
                    &format!("{}/{}", self.root.trim_end_matches('/'), path),
                    0,
                    0,
                );
            }
            return Err(Error::Invalid("请刷新统计后再试".into()));
        }
        let key = format!(
            "config-{:016x}",
            self.root
                .bytes()
                .fold(17u64, |n, c| n.wrapping_mul(31).wrapping_add(c as u64))
        );
        let mut cfg: Config = host::storage::get(&key)?
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        if matches!(op, "trend" | "trendNext") {
            let token = m["token"].as_u64().unwrap_or_default();
            let result = trend::read(&p, &cfg, &m, &mut self.history);
            return match result {
                Ok(page) => send(json!({"op":"trend","token":token,"page":page})),
                Err(e) => send(
                    json!({"op":"trend","token":token,"permission":matches!(e, Error::Denied(_)),"error":match e {
                        Error::Denied(_)=>"请在插件权限中允许 process:git，确认 Git 程序和项目可信后重试。".into(),
                        Error::Cancelled=>"已取消查询".into(),
                        Error::Invalid(msg)|Error::Failed(msg)=>msg,
                        _=>e.to_string()
                    }}),
                ),
            };
        }
        let mut scope = self.scope.clone();
        match op {
            "ready" | "refresh" => (),
            "project" => scope.clear(),
            "current" => {
                scope = self.scope_for(vec![ctx.editor().ok_or("请先打开一个文件")?.path()])?
            }
            "save" => {
                cfg = serde_json::from_value(m["config"].clone())
                    .map_err(|_| Error::Invalid("配置格式错误".into()))?;
                if !(1..=16).contains(&cfg.max) || cfg.dirs.len() + cfg.types.len() > 8192 {
                    return Err(Error::Invalid(
                        "文件上限需为 1–16 MiB，规则总大小不能超过 8 KiB".into(),
                    ));
                }
                host::storage::set(&key, &serde_json::to_string(&cfg).unwrap())?;
            }
            _ => return Err(Error::Invalid("未知操作".into())),
        }
        if op != "ready" || self.report.is_none() {
            send(json!({"op":"busy"}))?;
            let r = scan(&p, &self.root, &scope, &cfg)?;
            self.scope = scope;
            self.report = Some(r);
        }
        let appearance: Option<Value> = host::storage::get("display-v1")
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str(&s).ok());
        let r = self.report.as_ref().unwrap();
        send(
            json!({"op":"start","appearance":appearance,"config":cfg,"defaults":Config::default(),"scope":self.scope,"name":self.root.rsplit('/').next(),"count":r.rows.len(),"partial":r.partial,"excluded":r.excluded}),
        )?;
        for chunk in r.rows.chunks(500) {
            send(json!({"op":"rows","rows":chunk}))?
        }
        send(json!({"op":"done"}))
    }
}
impl Plugin for Classic {
    fn run_command(
        &mut self,
        id: &str,
        ctx: &Invocation,
        _: Option<&str>,
    ) -> Result<Option<String>, Error> {
        self.enter(ctx)?;
        self.scope = match id {
            "selection" => self.scope_for(ctx.selected_paths())?,
            "project" => vec![],
            _ => return Err(Error::NotFound(id.into())),
        };
        self.report = None;
        host::reveal_view(VIEW)?;
        let _ = send(json!({"op":"reload"}));
        Ok(None)
    }
}
impl Views for Classic {
    fn render(&mut self, _: &str, _: Option<Viewport>, _: &Invocation) -> Result<View, Error> {
        Ok(View::message("Statistic Classic"))
    }
    fn handle(&mut self, _: &str, event: ViewEvent, ctx: &Invocation) -> Result<(), Error> {
        let ViewEvent::Message(s) = event else {
            return Ok(());
        };
        let m = serde_json::from_str(&s).unwrap_or(Value::Null);
        if let Err(e) = self.handle_message(m, ctx) {
            send(json!({"op":"error","error":e.to_string()}))?
        }
        Ok(())
    }
}
register_plugin!(Classic, views);

#[cfg(test)]
mod tests {
    use super::*;
    use openidea_plugin::mock::MockHost;
    #[test]
    fn filters() {
        let d = patterns("build;testenv*;node_modules");
        let t = patterns(".png;*.min.js");
        for f in [
            "a/build/X.java",
            "testEnv04/a",
            "img/A.PNG",
            "web/jquery.min.js",
        ] {
            assert!(excluded(f, &ext(f), &d, &t))
        }
        assert!(!excluded("src/builder/Go.java", "java", &d, &t));
        assert_eq!(ext("x/Dockerfile"), "dockerfile");
        assert!(matches("abbbcd", "a*b*d"));
        assert!(!matches("abc", "ab*bc"));
    }
    #[test]
    fn active_file_and_skips() {
        let mock = MockHost::install().with_capabilities(&["project.read", "storage"]);
        mock.add_file("large.ts", &"m".repeat(1048577));
        mock.add_file("bad.txt", "a\0b");
        mock.add_file("test.go", "old");
        mock.open_editor(
            "/project/test.go",
            "go",
            "// newer text\npackage main\n",
            &[],
        );
        let mut plugin = Classic::default();
        let ctx = mock.invocation();
        plugin
            .handle_message(json!({"op":"current"}), &ctx)
            .unwrap();
        let report = plugin.report.as_ref().unwrap();
        assert_eq!(report.rows.len(), 1);
        assert_eq!(report.rows[0].lines.comments, 1);
        plugin
            .handle_message(
                json!({"op":"save","config":{"types":"","dirs":"","max":1}}),
                &ctx,
            )
            .unwrap();
        plugin
            .handle_message(json!({"op":"project"}), &ctx)
            .unwrap();
        assert_eq!(
            plugin
                .report
                .as_ref()
                .unwrap()
                .rows
                .iter()
                .filter(|r| r.skip.is_some())
                .count(),
            2
        );
    }
    #[test]
    fn appearance_survives_reload_without_rescan() {
        let mock = MockHost::install().with_capabilities(&["project.read", "storage"]);
        let ctx = mock.invocation();
        let mut x = Classic::default();
        x.handle_message(json!({"op":"appearance","value":{"compact":true}}), &ctx)
            .unwrap();
        assert!(x.report.is_none());
        let mut y = Classic::default();
        y.handle_message(json!({"op":"ready"}), &ctx).unwrap();
        let start: Value = mock
            .view_messages()
            .iter()
            .map(|(_, v)| serde_json::from_str::<Value>(v).unwrap())
            .find(|v| v["op"] == "start")
            .unwrap();
        assert_eq!(start["appearance"]["compact"], true);
    }
    #[test]
    fn project_and_selection() {
        let mock = MockHost::install().with_capabilities(&["project.read", "storage"]);
        mock.add_file("src/Test.java", "// Hello\nclass Test {}\n");
        mock.add_file("src2/b.ts", "x");
        mock.add_file("target/Bad.java", "x");
        mock.add_file("Makefile", "all:");
        let ctx = mock.invocation();
        let mut x = Classic::default();
        x.handle_message(json!({"op":"ready"}), &ctx).unwrap();
        assert_eq!(x.report.as_ref().unwrap().rows.len(), 3);
        mock.select_paths(&["/project/src"]);
        x.run_command("selection", &ctx, None).unwrap();
        x.handle_message(json!({"op":"ready"}), &ctx).unwrap();
        let r = x.report.as_ref().unwrap();
        assert_eq!(r.rows.len(), 1);
        assert_eq!(r.rows[0].lines.comments, 1);
        x.handle_message(json!({"op":"open","path":"src/Test.java"}), &ctx)
            .unwrap();
        assert_eq!(mock.opened_locations().len(), 1);
        assert!(
            x.handle_message(json!({"op":"open","path":"../other"}), &ctx)
                .is_err()
        );
        assert!(x.scope_for(vec!["/project2/x".into()]).is_err());
        x.handle_message(
            json!({"op":"save","config":{"types":"java","dirs":"","max":2}}),
            &ctx,
        )
        .unwrap();
        assert!(x.report.as_ref().unwrap().rows.is_empty());
        x.handle_message(json!({"op":"project"}), &ctx).unwrap();
        assert_eq!(x.report.as_ref().unwrap().rows.len(), 2);
    }
}
