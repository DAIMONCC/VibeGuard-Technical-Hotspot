# YD Hot Monitor 技术设计文档

## 1. 文档目的

本文档用于沉淀 YD Hot Monitor 的技术方案，明确系统架构、模块职责、数据模型、关键流程、运行模式、接口设计和已知技术限制，为后续维护和迭代提供统一依据。

## 2. 设计目标

- 提供本地可运行的热点监控系统，完成“抓取 - 判定 - 入库 - 展示 - 通知”的闭环。
- 保证第三方来源、AI 服务或通知能力异常时，系统可局部降级。
- 以最小复杂度实现个人单机版可用性，同时为后续扩展保留空间。

## 3. 总体架构

系统采用前后端分离的本地应用结构：

- 前端：React + Vite + TypeScript，负责监控台 UI、表单交互、状态轮询和信息展示。
- 后端：Node.js + Express + TypeScript，负责 API、调度、抓取、AI 判定、通知和数据持久化。
- 存储：SQLite + better-sqlite3，负责监控目标、热点记录和运行历史的本地落库。
- AI：OpenRouter 提供结构化判定能力，本地启发式规则提供兜底。

## 4. 目录与模块划分

### 4.1 根目录

- package.json：定义 workspace 和根脚本。
- .env / .env.example：环境变量配置。
- README.md：项目入口说明。
- docs/：需求文档和技术设计文档。
- data/：SQLite 数据目录。

### 4.2 后端模块

- server/src/index.ts：Express 服务入口、路由注册和调度启动。
- server/src/config.ts：环境变量读取、数据库路径解析、服务运行状态输出。
- server/src/db.ts：SQLite 建表、映射函数和 repository 封装。
- server/src/types.ts：系统核心类型定义。
- server/src/services/sources.ts：多来源抓取聚合层。
- server/src/services/openrouter.ts：AI 判定层与降级逻辑。
- server/src/services/monitor.ts：扫描主流程和运行汇总。
- server/src/services/notifier.ts：邮件通知发送。
- server/src/services/ai-runtime-status.ts：AI 运行态状态机。

### 4.3 前端模块

- web/src/App.tsx：监控台主界面，处理数据轮询、表单提交和结果渲染。
- web/src/api.ts：前端 API 客户端和类型对接。
- web/src/App.css / index.css：页面样式。

## 5. 运行时架构

### 5.1 服务启动

根脚本提供以下入口：

- npm run dev：并行启动 server 和 web。
- npm run build：构建 server 和 web。
- npm run check：执行 server TypeScript 检查。
- npm run lint：执行 web ESLint 检查。

### 5.2 环境变量装载

config.ts 在服务初始化时完成以下工作：

- 从工作区根目录读取 .env。
- 计算 workspaceRoot 和数据库路径。
- 初始化 OpenRouter 运行态。
- 统一输出当前配置状态，供 health 和 dashboard 返回。

关键配置包括：

- PORT
- DATABASE_PATH
- OPENROUTER_API_KEY
- OPENROUTER_MODEL
- SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM
- ALERT_EMAIL_TO
- TWITTER_BEARER_TOKEN

## 6. 数据模型设计

SQLite 当前包含 4 张核心表。

### 6.1 watch_keywords

用途：保存精确关键词监控目标。

关键字段：

- id
- keyword
- interval_minutes
- email_to
- enabled
- last_checked_at
- created_at

### 6.2 discovery_scopes

用途：保存范围发现目标。

关键字段：

- id
- name
- query
- interval_minutes
- email_to
- enabled
- last_checked_at
- created_at

### 6.3 hot_items

用途：保存经过 AI 筛选后可展示和通知的热点结果。

关键字段：

- query_kind
- query_label
- source
- external_id
- title
- snippet
- url
- author
- published_at
- relevance_score
- authenticity_score
- urgency
- confidence
- summary
- reason
- tags
- email_sent_at
- site_read
- raw_payload
- created_at

唯一约束：

- UNIQUE(query_kind, query_label, source, external_id)

### 6.4 monitor_runs

用途：保存每次任务执行记录。

关键字段：

- target_kind
- target_label
- status
- result_count
- inserted_count
- notified_count
- started_at
- completed_at
- error

## 7. 核心类型设计

types.ts 中的核心类型包括：

- CandidateItem：抓取阶段的候选项。
- AnalysisResult：AI 判定输出结构。
- MonitorTarget：统一表示关键词和范围两类扫描目标。
- HotItemRecord：热点入库后的展示结构。
- DashboardData：前端监控台一次轮询所需的完整数据模型。
- MonitorRunSummary：一次扫描任务的汇总输出。

这种类型设计使抓取、判定、入库、前端展示之间的数据边界比较清晰。

## 8. API 设计

后端当前提供以下本地 API。

### 8.1 GET /api/health

用途：检查服务是否存活，并返回数据库路径和配置状态。

### 8.2 GET /api/dashboard

用途：返回前端监控台所需的全部数据，包括：

- configStatus
- watchKeywords
- discoveryScopes
- recentItems
- recentRuns
- unreadSiteNotifications

### 8.3 POST /api/watch-keywords

用途：新增关键词监控。

输入：

- keyword
- intervalMinutes
- emailTo

### 8.4 DELETE /api/watch-keywords/:id

用途：删除关键词监控。

### 8.5 POST /api/discovery-scopes

用途：新增热点范围。

输入：

- name
- query
- intervalMinutes
- emailTo

### 8.6 DELETE /api/discovery-scopes/:id

用途：删除热点范围。

### 8.7 POST /api/jobs/run-now

用途：手动触发扫描。

输入：

- kind: watch | scope | all
- id: 可选

输出：

- scannedTargets
- results
- inserted
- notified
- errors

### 8.8 POST /api/notifications/read-all

用途：将站内提醒全部标记为已读。

## 9. 抓取层设计

抓取层集中在 sources.ts，目标是为同一个查询返回统一格式的 CandidateItem 列表。

### 9.1 当前实现策略

- DuckDuckGo：HTML 搜索解析。
- Google News：RSS 聚合，中文查询优先中文 locale。
- Bing News：RSS 聚合，中文查询优先 cn 域名。
- Hacker News：Algolia 搜索 API。
- Twitter：twitter-api-v2，依赖 Bearer Token。
- Google Web：HTML 搜索解析，作为补充来源。
- 搜狗：HTML 搜索解析，用于中文内容发现。
- B 站 / 微博：当前通过搜狗搜索结果间接覆盖，而不是直接 API 接入。

### 9.2 抓取层关键设计点

- sanitizeText：统一清洗 HTML 文本。
- containsCjk：判断中文查询，决定 locale 和来源策略。
- parseFeedWithFallback：RSS 在 Windows 下提供 PowerShell fallback，提高可达性。
- normalizeLink / resolveUrl：处理搜索引擎跳转链接还原。
- fetchHtmlSearch：抽象 HTML 搜索结果解析的通用流程。

### 9.3 设计取舍

- 中文来源优先“稳定拿到结果”，而不是强行追求官方接口直连。
- 在高风控来源上，搜索引擎发现策略优于脆弱匿名接口。
- 候选抓取阶段尽量不做过重业务判断，只负责拿到结构化候选结果。

## 10. AI 判定设计

AI 判定位于 openrouter.ts。

### 10.1 输入

- MonitorTarget：用户正在监控的目标。
- CandidateItem：来源抓取回来的候选项。

### 10.2 输出

- isRelevant
- isAuthentic
- shouldNotify
- urgency
- confidence
- relevanceScore
- authenticityScore
- summary
- reason
- tags

### 10.3 OpenRouter 调用策略

- 使用 chat completions 接口。
- 要求模型以 JSON 格式返回。
- system prompt 明确要求排除假冒消息、旧闻翻炒、营销内容和弱相关内容。
- 模型参数偏保守，temperature 为 0.1。

### 10.4 降级策略

以下情况自动回退到本地启发式规则：

- 未配置 OPENROUTER_API_KEY
- OpenRouter 返回非 200
- OpenRouter 返回空内容
- OpenRouter 调用异常或 JSON 提取失败

回退后仍会给出可解释的 reason，并更新 AI 运行态为 degraded。

## 11. 监控执行流程设计

监控主流程位于 monitor.ts。

### 11.1 执行步骤

1. 选择待执行目标。
2. 为该目标创建 monitor_runs 记录。
3. 按查询从多来源抓取候选结果。
4. 过滤过旧候选。
5. 对候选进行简单打分并排序。
6. 取前若干条候选进入 AI 判定。
7. 对通过判定的结果执行 upsertHotItem。
8. 对需要通知且尚未发送邮件的结果发送邮件。
9. 更新目标 lastCheckedAt。
10. 写回本次运行结果。

### 11.2 调度策略

- node-cron 每 5 分钟触发一次全量轮询。
- 实际是否执行由各 target 的 intervalMinutes 和 lastCheckedAt 决定。
- 用户也可以通过 /api/jobs/run-now 强制立即执行。

## 12. 通知设计

通知层位于 notifier.ts。

### 12.1 当前能力

- 站内提醒：通过 hot_items.site_read 字段管理未读状态。
- 邮件提醒：通过 nodemailer 和 SMTP 配置发送。

### 12.2 发送条件

- AI 判定 shouldNotify 为 true。
- 当前结果未发送过邮件。
- SMTP 已完成配置，且存在有效接收邮箱。

### 12.3 当前限制

- 暂无短信、Webhook、IM 机器人等通知通道。
- 站内通知与热点记录当前共用同一份结果存储。

## 13. 前端监控台设计

前端主逻辑位于 App.tsx。

### 13.1 页面职责

- 展示系统概览指标。
- 展示 AI、邮件、Twitter 等运行状态。
- 提供关键词和范围的增删操作。
- 触发手动扫描。
- 展示热点信息流和运行轨迹。
- 提供对 recentItems 的文本过滤。

### 13.2 数据刷新策略

- 页面首次加载时主动请求 dashboard。
- 页面每 20 秒轮询一次 dashboard。
- 表单提交和手动扫描后立即刷新 dashboard。

### 13.3 交互特征

- 使用单页监控台承载所有核心操作。
- 响应式布局兼容桌面和移动端。
- 明确展示 AI 降级、Twitter 未接通、SMTP 未配置等状态。

## 14. 错误处理与降级设计

### 14.1 后端错误处理

- API 通过统一 sendError 返回结构化错误。
- 单个 target 扫描失败不会中断整个 runMonitor 汇总。
- monitor_runs 会记录失败状态和错误信息。

### 14.2 外部依赖降级

- OpenRouter 异常：回退本地启发式规则。
- Twitter 未配置：直接跳过，不影响其他来源。
- SMTP 未配置：仅跳过邮件发送，不影响入库和站内通知。
- RSS 在 Windows 下不稳定：通过 PowerShell fallback 补偿。

## 15. 当前已知技术限制

- 中文搜索来源容易受到风控、挑战页和中转链接影响。
- 搜索引擎解析方案对页面结构变化较敏感。
- 当前无单元测试和端到端自动化测试体系，主要依赖构建、类型检查和手动联调。
- 当前数据库设计面向单用户本地场景，不适合作为多用户在线服务直接扩展。

## 16. 安全与配置边界

- API Key、SMTP 凭证和 Twitter Token 统一通过 .env 管理。
- 项目默认本地运行，当前未引入登录、鉴权和权限控制。
- 对外部内容只做候选抓取和链接展示，不做全文镜像存储。

## 17. 演进建议

### 17.1 近一步优化

- 将来源抓取抽象成更清晰的 provider 接口。
- 将来源启用状态、优先级和限流策略配置化。
- 为高风险来源增加更稳的解析回退路径。

### 17.2 中期演进

- 引入测试用例覆盖抓取、判定和 API 层。
- 将 dashboard 查询和历史归档策略做分层优化。
- 增加 Webhook、企业微信、飞书等通知通道。

### 17.3 长期演进

- 支持用户系统和多租户。
- 支持云端部署和分布式调度。
- 将 Agent Skill 从说明文档升级为更自动化的操作封装。

## 18. 文档对应关系

本文档定义“怎么做”；功能目标、用户价值和验收口径以需求文档为准。两份文档需要保持同步更新。