# 为 TraceLoom 贡献代码

[English](CONTRIBUTING.md) · [安装说明](README.zh-CN.md) · [版本记录](CHANGELOG.md)

第一次参与可以从修正中文文案、补一个解析用例或改善键盘操作开始。基本检查无需安装模型、配置 GitHub 登录或运行 Docker。

## 先复现，再修改

1. 在自己的分支中使用 Node.js 24 和 npm。进入项目根目录，依次运行以下命令。

```sh
npm ci --ignore-scripts
npm run check
npm start
```

2. 打开[工作台](http://localhost:3721)，进入「项目审查 → 体验示例 → 开始审查 → 依赖图」。选择 `view.tsx` 后点击行号，核对原文。
3. 打开「知识库 → 跨资料示例」，确认两条引用分别跳到正确资料。切换语言并查看窄屏效果。结束时按 Ctrl+C。
4. 已安装本机模型时，可以在启动前将环境变量 `LOCAL_AI` 设为 `off`，检查纯规则模式。

`npm run check` 依次运行 Node 测试、虚拟凭据授权检查和启动测试。授权检查使用 3782 端口，启动测试使用系统分配的本机端口及临时数据目录。测试覆盖版本及依赖锁、页面资源、视频分段读取和重复启动。GitHub Actions 配置了 Windows 和 Ubuntu 两个平台。

## 代码入口

| 需要修改的内容 | 主要文件 | 相关测试 |
| --- | --- | --- |
| 项目结构与依赖图 | `public/project.js`、`public/project-worker.js`、`public/map.js` | `project.test.js`、`semantic.test.js` |
| 知识库与引用 | `public/library.js`、`public/retrieval.js`、`public/semantic.js`、`public/workflow.js` | `retrieval.test.js`、`semantic.test.js` |
| 历史与导出 | `history.mjs`、`public/archive.js`、`public/delivery.js` | `history.test.js`、`quality.test.js` |
| 安装与启动 | `Start-TraceLoom.cmd`、`scripts/launch.mjs`、`server.mjs` | `npm run smoke` |

## 提交前检查

- 一次处理一个问题，用虚构资料说明复现步骤、预期和实际结果。修复缺陷时，补上修复前会失败的测试。
- 界面变化同步中英文，检查亮色、暗色和窄屏布局，附上脱敏截图。
- 保持项目文件在浏览器内解析。用虚构文字检查临时资料、已保存资料、默认导出和历史保存的范围。不要附带真实源码、用户问题、凭据、数据库、模型或运行程序。
- 依赖变化需同时更新 `package-lock.json`。再次运行 `npm run check`，说明已验证及尚未验证的内容。
- 使用 `.github/` 内的反馈与合并请求模板。若内容涉及敏感信息，请先阅读[安全反馈说明](SECURITY.md)。

贡献采用项目的 [ISC 许可证](LICENSE)。

