# YD--VibeGuard 技术热点智溯助手

一个轻量的 AI 热点监控工具，面向需要第一时间发现大模型、AI 编程工具和社区动态的内容创作者。

## 项目文档

- 需求文档：docs/product-requirements.md
- 技术设计：docs/technical-design.md

## 已实现

- 关键词监控：手动添加关键词，系统定时扫描并识别真假与相关性。
- 多源抓取：DuckDuckGo 网页搜索、Google News RSS、Hacker News、Twitter / X（通过 twitterapi.io）。
- AI 判定：通过 OpenRouter 对候选内容做真实性、相关性、通知必要性判断。
- 通知方式：站内通知通过铃铛面板查看，SMTP 邮件在配置后自动发送。
- Agent Skill：提供给其他 AI 代理调用的技能说明文档。

## 技术栈

- 前端：React + Vite + TypeScript
- 后端：Node.js + Express + TypeScript
- 存储：SQLite
- 调度：node-cron
- AI：OpenRouter

## 快速开始

1. 复制 .env.example 为 .env，并填写至少以下配置：

```bash
OPENROUTER_API_KEY=你的 key
OPENROUTER_MODEL=openai/gpt-4.1-mini
ALERT_EMAIL_TO=your@email.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM=...
TWITTERAPI_IO_API_KEY=可选
```

2. 安装依赖：

```bash
npm install
```

3. 启动开发环境：

```bash
npm run dev
```

4. 打开：

```text
http://localhost:5173
```

## 常用命令

```bash
npm run dev
npm run build
npm run check
npm run lint
```

## 目录结构

```text
.
├─ web/                      # React 前端
├─ server/                   # Express 后端
├─ data/                     # SQLite 数据文件目录
├─ .github/skills/           # Agent Skill 定义
└─ tests/scenarios/          # Skill 验收说明
```

## 当前限制

- 未配置 OpenRouter 时会退回本地启发式规则，仅用于兜底，不建议长期使用。
- Twitter / X 依赖 twitterapi.io 的 API key；未配置时系统仍会从其他来源抓取。
- 第一版没有用户系统和权限隔离，定位为个人轻量工具。