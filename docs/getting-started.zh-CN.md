# Fabulabot 快速开始

## 1. 环境要求

- Node.js 22 或更高版本
- 一个 Supabase 项目
- 可访问 Supabase HTTPS 接口的网络

Fabulabot 运行时不依赖第三方 npm 包。

## 2. 本地运行测试

```bash
npm install
npm run check
npm test
```

测试使用模拟的 Supabase 响应，不需要云密钥，也不会写入真实数据库。

## 3. 初始化数据库

在 Supabase SQL Editor 中按文件名顺序执行 `migrations/` 下的全部 SQL 文件，从 `001_init.sql` 到 `010_query_audit.sql`。

不要只执行第一个文件。后续迁移会收紧权限、修复角色判断和检索逻辑，并增加审计功能。

## 4. 配置并启动

```bash
cp .env.example .env.local
set -a
. ./.env.local
set +a
npm run dev
```

打开 <http://127.0.0.1:8081>。

`.env.local` 已被 `.gitignore` 排除，不要提交。不要在环境变量中填写 Supabase service-role key。

## 5. 第一次使用

1. 输入显示名，点击“匿名进入”。
2. 创建 Workspace。
3. 系统会自动生成一个示例工作流，包括两条事件和两条 Memory。
4. 打开“共享工作流”，查看 State、事件时间线、Memory 和 Evidence。
5. 在检索框输入问题，查看 State、Memory、Events 和 `query_log_id`。
6. 在“API Key”中创建 Key，并立即保存只显示一次的完整密钥。

## 6. 写入一条事件

最小请求：

```bash
curl -X POST "$FABULA_URL/api/workspaces/$WORKSPACE_ID/workflows/$WORKFLOW_ID/events" \
  -H "Cookie: $FABULA_COOKIE" \
  -H 'Content-Type: application/json' \
  -d '{
    "event_type": "handoff.updated",
    "actor_name": "项目助手",
    "platform": "QwenWork",
    "summary": "阶段已更新：进入评审。",
    "state_ops": [{"op":"set","path":["phase"],"value":"review"}]
  }'
```

Memory 示例：

```json
{
  "memory": {
    "attribute_key": "decision",
    "value_text": "采用方案 B",
    "evidence_excerpt": "评审确认采用方案 B"
  }
}
```

此时事件摘要必须包含“评审确认采用方案 B”，否则请求会被拒绝。

## 7. 接入 Agent

推荐先阅读 [MCP 接入说明](../integrations/mcp-stdio/README.md)，再使用 API Key 调用：

- `nebula_get_state`
- `nebula_search_context`
- `nebula_append_event`

API Key 必须具有对应 scope，并且只能访问它所属的 Workspace。

## 常见问题

### 页面提示认证或数据库未配置

检查 `.env.local` 是否已加载，以及 `SUPABASE_URL`、`SUPABASE_ANON_KEY` 是否正确。

### 迁移执行失败

确认当前账号可以创建表、函数、策略和触发器，并且已按顺序执行全部迁移。建议使用 Supabase SQL Editor。

### 写入 Memory 被拒绝

确认 Evidence 摘录原文出现在事件摘要中，并确认 API Key 具有 `memories:write`。

### Key 创建后看不到完整密钥

这是预期行为。完整 Key 只返回一次，请立即保存；遗失后应撤销旧 Key 并创建新 Key。
