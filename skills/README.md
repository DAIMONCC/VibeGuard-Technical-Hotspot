# Agent Skills

此目录用于存放与热点监控项目配套的独立 Agent Skills 封装。

当前包含：

- `VibeGuard-Technical-Hotspot-monitor/`：面向 Agent 的自包含热点监控 Skill，直接调用外部来源并将状态保存在本地 JSON 文件。

设计约束：

- 不修改前后端运行时代码。
- Skill 资产自包含在 `skills/` 目录下。
- 运行时不依赖本地 server、SQLite 或 OpenRouter。

