import { randomUUID } from "node:crypto";

const base = process.argv[2] || "http://127.0.0.1:8081";
const useTempEmail = process.argv.includes("--temp-email");

async function call(path, { method = "GET", body, cookie, apiKey } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;
  if (apiKey) headers["X-API-Key"] = apiKey;
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw }; }
  return { status: response.status, data, cookie: response.headers.get("set-cookie")?.split(/,\s*/).find((part) => part.startsWith("nebula_session="))?.split(";")[0] };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function tempMailRequest(path, options = {}) {
  const response = await fetch(`https://api.duckmail.sbs${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`临时邮箱失败：${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function createVerifiedUser(displayName) {
  const domains = await tempMailRequest("/domains");
  const domain = domains["hydra:member"]?.[0]?.domain;
  assert(domain, "临时邮箱无可用域名");
  const address = `nebula-${randomUUID()}@${domain}`;
  const password = `Duck${randomUUID()}!`;
  await tempMailRequest("/accounts", { method: "POST", body: JSON.stringify({ address, password }) });
  const tokenResult = await tempMailRequest("/token", { method: "POST", body: JSON.stringify({ address, password }) });
  const token = tokenResult.token;
  assert(token, "临时邮箱登录失败");
  const signup = await call("/api/auth/signup", { method: "POST", body: { email: address, password, display_name: displayName } });
  assert(signup.status === 200 || signup.status === 400, `邮箱注册失败：${signup.status} ${JSON.stringify(signup.data)}`);

  let verificationUrl = null;
  for (let attempt = 0; attempt < 15 && !verificationUrl; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const inboxPage = await tempMailRequest("/messages", { headers: { Authorization: `Bearer ${token}` } });
    for (const message of inboxPage["hydra:member"] || []) {
      const detail = message.id ? await tempMailRequest(`/messages/${message.id}`, { headers: { Authorization: `Bearer ${token}` } }) : message;
      const source = JSON.stringify(detail).replaceAll("&amp;", "&").replaceAll("\\u0026", "&");
      verificationUrl = source.match(/https:\/\/[^"'<>\\\s]+\/auth\/v1\/verify\?[^"'<>\\\s]+/)?.[0] || null;
      if (verificationUrl) break;
    }
  }
  assert(verificationUrl, "未收到邮箱确认邮件");
  const verified = await fetch(verificationUrl, { redirect: "follow" });
  assert(verified.ok, `邮箱确认失败：${verified.status}`);
  const login = await call("/api/auth/login", { method: "POST", body: { email: address, password } });
  assert(login.status === 200, `邮箱登录失败：${login.status} ${JSON.stringify(login.data)}`);
  return login;
}

const loginA = useTempEmail
  ? await createVerifiedUser("在线验收机器人 A")
  : await call("/api/auth/anonymous", { method: "POST", body: { display_name: "在线验收机器人 A" } });
assert(loginA.status === 200, `匿名登录失败：${loginA.status} ${JSON.stringify(loginA.data)}`);
const cookieA = loginA.cookie;
assert(loginA.data.profile?.display_name === "在线验收机器人 A", "Profile 未创建");

const workspaceA = await call("/api/workspaces", { method: "POST", cookie: cookieA, body: { name: "在线验收 Workspace A" } });
const workspaceB = await call("/api/workspaces", { method: "POST", cookie: cookieA, body: { name: "在线验收 Workspace B" } });
assert(workspaceA.status === 201 && workspaceB.status === 201, "Workspace 创建失败");
const idA = workspaceA.data.workspace.id;
const idB = workspaceB.data.workspace.id;

const overviewA = await call(`/api/workspaces/${idA}/overview`, { cookie: cookieA });
assert(overviewA.status === 200, "概览读取失败");
assert(overviewA.data.counts.events === 2 && overviewA.data.counts.memories === 2, "示例事件或 Memory 数量不正确");
assert(overviewA.data.counts.active_agents === 2, "示例 Agent 数量不正确");

const workflowsA = await call(`/api/workspaces/${idA}/workflows`, { cookie: cookieA });
assert(workflowsA.status === 200 && workflowsA.data.length === 1, "示例工作流未展示");
const sampleWorkflowId = workflowsA.data[0].id;
assert(workflowsA.data[0].external_workflow_id === "project-nebula-lite", "示例工作流 ID 不正确");
assert(workflowsA.data[0].state_version === 2, "示例 State 版本不正确");

const agent = await call(`/api/workspaces/${idA}/agents`, { method: "POST", cookie: cookieA, body: { name: "验收 Agent", platform: "QwenWork", permission: "read_write", status: "active" } });
assert(agent.status === 201, `Agent 创建失败：${JSON.stringify(agent.data)}`);

const key = await call(`/api/workspaces/${idA}/keys`, { method: "POST", cookie: cookieA, body: { name: "在线验收 Key", scopes: ["events:write", "context:read", "memories:write"] } });
assert(key.status === 201 && /^nl_[a-f0-9]{64}$/.test(key.data.plaintext_key || ""), "API Key 创建失败");
const plaintext = key.data.plaintext_key;
const keyList = await call(`/api/workspaces/${idA}/keys`, { cookie: cookieA });
assert(keyList.status === 200 && keyList.data.keys.length === 1, "API Key 列表读取失败");
assert(!JSON.stringify(keyList.data).includes(plaintext), "API Key 列表泄露明文");
assert(!JSON.stringify(keyList.data).includes("key_hash"), "API Key 列表泄露哈希");

const workflow = await call(`/api/workspaces/${idA}/workflows`, { method: "POST", cookie: cookieA, body: { external_workflow_id: "live-acceptance-1", title: "在线验收工作流", workflow_type: "project_handoff", subject_key: "live-acceptance-1", initial_state: { status: "new", owner: "QwenWork" } } });
assert(workflow.status === 201, `Workflow 创建失败：${JSON.stringify(workflow.data)}`);
const workflowId = workflow.data.workflow.id;

const event = await call(`/api/workspaces/${idA}/workflows/${workflowId}/events`, { method: "POST", cookie: cookieA, body: { event_type: "handoff.checked", actor_name: "验收 Agent", platform: "QwenWork", summary: "在线验收通过，Evidence 与 State 均已更新。", state_ops: [{ op: "set", path: ["status"], value: "done" }], memory: { attribute_key: "acceptance", value_text: "在线验收通过", evidence_excerpt: "Evidence 与 State 均已更新" } } });
assert(event.status === 201, `Event 写入失败：${JSON.stringify(event.data)}`);
assert(event.data.state.status === "done" && event.data.state_version === 1, "State 未按 state_ops 更新");
assert(event.data.memory?.value_text === "在线验收通过", "Memory 未写入");

const search = await call(`/api/v1/workspaces/${idA}/workflows/${workflowId}/search`, { method: "POST", apiKey: plaintext, body: { query: "验收" } });
assert(search.status === 200 && search.data.query_log_id, `上下文检索失败：${search.status} ${JSON.stringify(search.data)}`);
assert(search.data.memories.length >= 1 && search.data.events.length >= 1, "检索结果缺少 Memory 或 Event");

const denied = await call(`/api/v1/workspaces/${idB}/workflows/${sampleWorkflowId}/search`, { method: "POST", apiKey: plaintext, body: { query: "Fabula" } });
assert(denied.status === 403, `跨 Workspace Key 隔离失败：${denied.status}`);

const loginB = useTempEmail
  ? await createVerifiedUser("在线验收机器人 B")
  : await call("/api/auth/anonymous", { method: "POST", body: { display_name: "在线验收机器人 B" } });
assert(loginB.status === 200, "第二个匿名用户登录失败");
const userDenied = await call(`/api/workspaces/${idA}/overview`, { cookie: loginB.cookie });
assert(userDenied.status === 403, `跨用户 Workspace 隔离失败：${userDenied.status}`);

const audit = await call(`/api/workspaces/${idA}/audit?limit=100`, { cookie: cookieA });
assert(audit.status === 200, "审计日志读取失败");
const actions = new Set(audit.data.logs.map((item) => item.action));
for (const action of ["workspace.created", "agent.created", "api_key.created", "workflow.created", "workflow.event_appended", "context.searched"]) {
  assert(actions.has(action), `审计缺少 ${action}`);
}

const usage = await call(`/api/workspaces/${idA}/usage`, { cookie: cookieA });
assert(usage.status === 200, "用量读取失败");
assert(usage.data.usage.event_writes >= 3 && usage.data.usage.context_queries >= 1, "用量未自动产生");
assert(usage.data.active_agents >= 3 && usage.data.stored_memories >= 3, "活跃 Agent 或 Memory 统计不正确");

const mcp = await call("/api/mcp", { method: "POST", apiKey: plaintext, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
assert(mcp.status === 200 && mcp.data.result.tools.length === 3, "MCP 工具发现失败");

const revoke = await call(`/api/workspaces/${idA}/keys/${key.data.api_key.id}/revoke`, { method: "POST", cookie: cookieA });
assert(revoke.status === 200 && revoke.data.revoked_at, "API Key 撤销失败");
const revoked = await call(`/api/v1/workspaces/${idA}/workflows/${workflowId}/search`, { method: "POST", apiKey: plaintext, body: { query: "验收" } });
assert(revoked.status === 401, `撤销后的 Key 仍可用：${revoked.status}`);

console.log(JSON.stringify({
  ok: true,
  url: base,
  checks: ["anonymous_login", "profile", "workspace_create", "sample_seed", "agent_create", "key_create_once", "workflow_create", "event_state_memory", "context_search", "workspace_isolation", "user_isolation", "audit", "usage", "mcp", "key_revoke"],
  workspace_a: idA,
  workspace_b: idB,
  sample_workflow: sampleWorkflowId,
  state_version: event.data.state_version,
  query_log_id: search.data.query_log_id,
  audit_actions: [...actions],
  usage: usage.data.usage,
}, null, 2));
