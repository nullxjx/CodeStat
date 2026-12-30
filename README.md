# <img src="./codestat.svg" alt="" width="36" height="36"> CodeStat

OpenIDEA 代码统计插件。按语言、目录或文件查看代码量，按日期追踪各语言的增删趋势。

**[下载 CodeStat 1.5.0](https://github.com/nullxjx/CodeStat/releases/download/v1.5.0/CodeStat-1.5.0.oiplugin)** · [版本说明](https://github.com/nullxjx/CodeStat/releases/tag/v1.5.0) · [使用指南](docs/guide.md)

## 安装和使用

1. 下载上方的 `.oiplugin` 安装包，无需解压。
2. 在 OpenIDEA 中打开 **设置 → 插件 → 齿轮 → 从插件包文件安装…**，选择安装包。
3. 打开项目，点击底部的 **CodeStat**。

安装包未签名。仅「代码趋势」需要运行本地 Git 的高权限（`process:git`），请只在信任插件和项目时授权。

## 界面预览

**代码趋势** · 按语言对比已提交的代码变化，可查看全部历史或自定义日期范围。

![示例项目近 90 天各语言的累计行数变化](docs/images/trend.png)

**类型总览** · 按文件类型查看行数占比，点击任一行查看文件明细。

![示例项目的文件数、行数占比及代码构成](docs/images/overview.png)

<details>
<summary>更多截图：每日增删、日期选择、文件明细</summary>

![每日新增与删除行数](docs/images/changes.png)

![自定义起止日期](docs/images/dates.png)

![Java 文件明细和行数构成](docs/images/files.png)

</details>
