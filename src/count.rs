use serde::Serialize;

#[derive(Debug, Default, Serialize, PartialEq)]
pub struct Counts {
    pub code: u32,
    pub comments: u32,
    pub blank: u32,
}

#[derive(Clone, Copy)]
enum Syntax {
    C,
    Hash,
    Sql,
    Xml,
    Css,
    Mixed,
    Lua,
    Ini,
    Dash,
    Percent,
    Plain,
}

fn syntax(ext: &str) -> Syntax {
    use Syntax::*;
    match ext {
        "py" | "pyi" | "rb" | "pl" | "r" | "sh" | "zsh" | "fish" | "bash" | "ps1" | "yaml"
        | "yml" | "toml" | "dockerfile" | "makefile" | "cmake" | "env" | "conf" | "gitignore"
        | "graphql" | "gql" | "tf" | "jl" | "tcl" | "gemfile" | "rakefile" => Hash,
        "xml" | "html" | "htm" | "svg" | "xhtml" | "md" | "mdx" | "plist" | "xsd" | "pom"
        | "xsl" | "wsdl" => Xml,
        "svelte" | "vue" | "jsp" | "astro" => Mixed,
        "sql" | "ddl" | "hql" | "dml" => Sql,
        "hs" | "adb" | "ads" => Dash,
        "ini" | "properties" | "cfg" => Ini,
        "tex" | "erl" | "hrl" => Percent,
        "lua" => Lua,
        "css" => Css,
        "java" | "js" | "jsx" | "cjs" | "mjs" | "ts" | "tsx" | "mts" | "cts" | "jsonc" | "go"
        | "rs" | "kt" | "kts" | "groovy" | "gradle" | "scala" | "jenkinsfile" | "swift" | "php"
        | "c" | "cc" | "cpp" | "cxx" | "h" | "hpp" | "hh" | "cs" | "m" | "mm" | "dart"
        | "proto" | "thrift" | "scss" | "less" | "zig" | "sol" | "sass" | "d" | "fs" | "pas" => C,
        _ => Plain,
    }
}

// One physical line belongs to one bucket. A line containing code and a comment is code.
pub fn count(text: &str, ext: &str) -> Counts {
    use Syntax::*;
    let lang = syntax(ext);
    let mut out = Counts::default();
    let mut end: &[u8] = b"";
    let mut multi: &[u8] = b"";
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let normalized;
    let text = if text.contains('\r') && !text.contains('\n') {
        normalized = text.replace('\r', "\n");
        &normalized
    } else {
        text
    };
    for line in text.lines() {
        let mut bytes = line.trim().as_bytes();
        if bytes.is_empty() {
            out.blank += 1;
            continue;
        }
        if matches!(lang, Plain) {
            out.code += 1;
            continue;
        }
        let mut code = false;
        while !bytes.is_empty() {
            if !end.is_empty() {
                if bytes.starts_with(end) {
                    bytes = &bytes[end.len()..];
                    end = b""
                } else {
                    bytes = &bytes[1..]
                }
                continue;
            }
            if !multi.is_empty() {
                code = true;
                if bytes.starts_with(multi) {
                    bytes = &bytes[multi.len()..];
                    multi = b""
                } else if bytes[0] == 92 && bytes.len() > 1 {
                    bytes = &bytes[2..]
                } else {
                    bytes = &bytes[1..]
                }
                continue;
            }
            let c = bytes[0];
            if c.is_ascii_whitespace() {
                bytes = &bytes[1..];
                continue;
            }
            if matches!(lang, Xml | Mixed) && bytes.starts_with(b"<!--") {
                end = b"-->";
                bytes = &bytes[4..];
                continue;
            }
            if matches!(lang, C | Sql | Mixed | Css) && bytes.starts_with(b"/*") {
                end = b"*/";
                bytes = &bytes[2..];
                continue;
            }
            if matches!(lang, Lua) && bytes.starts_with(b"--[[") {
                end = b"]]";
                bytes = &bytes[4..];
                continue;
            }
            if (matches!(lang, C | Mixed) && bytes.starts_with(b"//"))
                || (matches!(lang, Sql | Dash | Lua) && bytes.starts_with(b"--"))
                || ((matches!(lang, Hash | Ini) || ext == "php") && c == b'#')
                || (matches!(lang, Ini) && (c == b';' || (ext == "properties" && c == b'!')))
                || (matches!(lang, Percent) && c == b'%')
            {
                break;
            }
            code = true;
            if matches!(
                ext,
                "py" | "pyi" | "java" | "kt" | "kts" | "scala" | "groovy"
            ) && (bytes.starts_with(&[34; 3]) || bytes.starts_with(&[39; 3]))
            {
                multi = if c == 34 { &[34; 3] } else { &[39; 3] };
                bytes = &bytes[3..];
                continue;
            }
            if c == 96
                && matches!(
                    ext,
                    "js" | "jsx" | "ts" | "tsx" | "go" | "mjs" | "vue" | "svelte"
                )
            {
                multi = &[96];
                bytes = &bytes[1..];
                continue;
            }
            bytes = &bytes[1..];
            if matches!(c, 34 | 39 | 96) {
                while let Some(&a) = bytes.first() {
                    bytes = &bytes[1..];
                    if a == c {
                        break;
                    }
                    if a == 92 && !bytes.is_empty() {
                        bytes = &bytes[1..]
                    }
                }
            }
        }
        if code {
            out.code += 1
        } else {
            out.comments += 1
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn check(s: &str, e: &str, c: u32, m: u32, b: u32) {
        assert_eq!(
            count(s, e),
            Counts {
                code: c,
                comments: m,
                blank: b
            }
        );
    }
    #[test]
    fn mixed() {
        check(
            "  // comment\r\nclass A { /* x\n * y\n */ int a;\n\n}\n",
            "java",
            3,
            2,
            1,
        );
    }
    #[test]
    fn literals() {
        check(
            "String url=\"https://a/*b\"; // OK\n// test\n/* aa */ /* b */\n/**/x",
            "java",
            2,
            2,
            0,
        );
    }
    #[test]
    fn xml_sql() {
        check("<!-- a\nb -->\n<x/> <!-- ok -->\n", "xml", 1, 2, 0);
        check("--hello\nselect '--';\n/*hi*/", "sql", 1, 2, 0);
    }
    #[test]
    fn hash() {
        check(
            "# header\nmsg = '#hi'\n\n'''\n# docstring\n'''",
            "py",
            4,
            1,
            1,
        );
    }
    #[test]
    fn physical() {
        check("", "go", 0, 0, 0);
        check("\n\n", "txt", 0, 0, 2);
        check("a\rb\r", "txt", 2, 0, 0);
        check("\u{feff}// 注释\n一", "js", 1, 1, 0);
    }
}
