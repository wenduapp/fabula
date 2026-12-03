import test from "node:test";
import assert from "node:assert/strict";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const otherWorkspaceId = "22222222-2222-4222-8222-222222222222";
const workflowId = "33333333-3333-4333-8333-333333333333";
const agentId = "44444444-4444-4444-8444-444444444444";
const keyId = "55555555-5555-4555-8555-555555555555";
const queryLogId = "66666666-6666-4666-8666-666666666666";
const accessToken = "test-access-token";

process.env.SUPABASE_URL = "https://mock-supabase.test";
process.env.SUPABASE_ANON_KEY = "public-anon-key";
process.env.PORT = "0";

const { createApp } = await import("../server.js");
const nativeFetch = globalThis.fetch.bind(globalThis);

function mockSupabase() {
  const calls = [];
  const fetchMock = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, headers, body });
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

    if (url.hostname === "mock-supabase.test") {
      if (url.pathname === "/auth/v1/signup") {
        return reply(200, { access_token: accessToken, refresh_token: "refresh", token_type: "bearer", expires_in: 3600, user: { id: "profile-1", email: null, user_metadata: { display_name: body.data.display_name } } });
      }
      if (url.pathname.startsWith("/rest/v1/rpc/nebula_auth_context")) {
        const apiKey = headers.get("x-api-key");
        if (apiKey === "nl_valid") return reply(200, { user_id: null, profile: null, workspace_id: workspaceId, api_key_id: keyId, scopes: ["events:write", "context:read", "memories:write"], role: "api" });
        if (apiKey) return reply(200, { user_id: null, profile: null, workspace_id: null, scopes: [], role: null });
        if (headers.get("x-nebula-demo-token")) return reply(200, { user_id: "profile-1", profile: { id: "profile-1", display_name: "测试用户", email: null, auth_source: "demo" }, workspace_id: null, scopes: [], role: null });
        return reply(200, { user_id: "profile-1", profile: { id: "profile-1", display_name: "测试用户", email: null }, workspace_id: null, scopes: [], role: null });
      }
      if (url.pathname.endsWith("/nebula_demo_login")) return reply(200, "profile-1");
      if (url.pathname.endsWith("/nebula_demo_logout")) return reply(200, null);
      if (url.pathname.endsWith("/nebula_log_login")) return reply(200, null);
      if (url.pathname.endsWith("/nebula_ensure_profile")) return reply(200, null);
      if (url.pathname.endsWith("/nebula_workspace_list")) return reply(200, []);
      if (url.pathname.endsWith("/nebula_workspace_role")) return reply(200, "owner");
      if (url.pathname.endsWith("/nebula_create_workspace")) return reply(200, { id: workspaceId, name: body.p_name, created_by: "profile-1", created_at: new Date().toISOString() });
      if (url.pathname.endsWith("/nebula_overview")) {
        if (body.p_workspace === otherWorkspaceId) return reply(403, { code: "42501", message: "API Key 不属于该 Workspace" });
        return reply(200, { workspace: { id: workspaceId, name: "测试团队" }, role: "api", counts: { agents: 2, active_agents: 2, workflows: 1, events: 2, memories: 2 }, usage: { event_writes: 2, context_queries: 0 }, recent_audit: [] });
      }
      if (url.pathname.endsWith("/nebula_append_event")) return reply(200, { event: { id: "event-1" }, memory: body.p_memory ? { id: "memory-1" } : null, state: { phase: "done" }, state_version: 3 });
      if (url.pathname.endsWith("/nebula_search_context")) return reply(200, { state: { phase: "acceptance" }, state_version: 2, memories: [{ id: "memory-1", evidence: [{ event_id: "event-1", excerpt: "Evidence" }] }], events: [{ id: "event-1" }], query_log_id: queryLogId, latency_ms: 4 });
      if (url.pathname.endsWith("/nebula_upsert_agent")) return reply(200, { id: agentId, name: body.p_name, platform: body.p_platform, permission: body.p_permission, status: body.p_status });
      if (url.pathname.endsWith("/nebula_create_api_key")) {
        assert.equal(body.p_key_hash.length, 64);
        assert.equal(Object.hasOwn(body, "plaintext_key"), false);
        return reply(200, { id: keyId, name: body.p_name, key_prefix: body.p_key_prefix, scopes: body.p_scopes, revoked_at: null, created_at: new Date().toISOString() });
      }
      if (url.pathname.endsWith("/nebula_revoke_api_key")) return reply(200, { id: keyId, name: "Agent Key", key_prefix: "nl_12345678", scopes: ["context:read"], revoked_at: new Date().toISOString() });
      if (url.pathname === "/rest/v1/api_keys" && method === "GET") return reply(200, [{ id: keyId, name: "Agent Key", key_prefix: "nl_12345678", scopes: ["context:read"], revoked_at: null }]);
      throw new Error(`Unhandled Supabase mock: ${method} ${url.pathname}`);
    }
    throw new Error(`Unhandled fetch: ${url.href}`);
  };
  return { fetchMock, calls };
}

async function withServer(run) {
  const { fetchMock, calls } = mockSupabase();
  const server = createApp({ supabaseFetch: fetchMock });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await run(base, calls); } finally { await new Promise((resolve) => server.close(resolve)); }
}

async function request(base, path, options = {}) {
  return nativeFetch(`${base}${path}`, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
}

test("匿名登录、创建 Workspace、Agent 与仅显示一次的 Key", async () => {
  await withServer(async (base, calls) => {
    const login = await request(base, "/api/auth/anonymous", { method: "POST", body: JSON.stringify({ display_name: "测试用户" }) });
    assert.equal(login.status, 200);
    const loginBody = await login.json();
    assert.equal(loginBody.profile.display_name, "测试用户");
    const cookie = login.headers.get("set-cookie").split(";")[0];

    const workspace = await request(base, "/api/workspaces", { method: "POST", headers: { cookie }, body: JSON.stringify({ name: "测试团队" }) });
    assert.equal(workspace.status, 201);

    const agent = await request(base, `/api/workspaces/${workspaceId}/agents`, { method: "POST", headers: { cookie }, body: JSON.stringify({ name: "验收 Agent", platform: "QwenWork", permission: "read_write", status: "active" }) });
    assert.equal(agent.status, 201);
    assert.equal((await agent.json()).id, agentId);

    const key = await request(base, `/api/workspaces/${workspaceId}/keys`, { method: "POST", headers: { cookie }, body: JSON.stringify({ name: "Agent Key", scopes: ["context:read"] }) });
    assert.equal(key.status, 201);
    const keyBody = await key.json();
    assert.match(keyBody.plaintext_key, /^nl_[a-f0-9]{64}$/);
    assert.equal(Object.hasOwn(keyBody.api_key, "key_hash"), false);

    const keys = await request(base, `/api/workspaces/${workspaceId}/keys`, { headers: { cookie } });
    const keysBody = await keys.json();
    assert.equal(keysBody.keys.length, 1);
    assert.equal(JSON.stringify(keysBody).includes("key_hash"), false);
    assert.equal(JSON.stringify(keysBody).includes(keyBody.plaintext_key), false);
    assert.ok(calls.some((call) => call.url.pathname === "/rest/v1/api_keys" && call.url.searchParams.get("workspace_id") === `eq.${workspaceId}`));
    assert.ok(calls.some((call) => call.url.pathname.endsWith("/nebula_demo_login")));
    assert.ok(!calls.some((call) => call.url.pathname.endsWith("/nebula_ensure_profile")));

    const revoked = await request(base, `/api/workspaces/${workspaceId}/keys/${keyId}/revoke`, { method: "POST", headers: { cookie } });
    assert.equal(revoked.status, 200);
    assert.ok((await revoked.json()).revoked_at);
  });
});

test("API Key 可写事件和检索上下文，跨 Workspace 被拒绝", async () => {
  await withServer(async (base) => {
    const event = await request(base, `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/events`, {
      method: "POST",
      headers: { "x-api-key": "nl_valid" },
      body: JSON.stringify({ event_type: "handoff.checked", actor_name: "验收 Agent", platform: "QwenWork", summary: "已完成 Evidence 校验", state_ops: [{ op: "set", path: ["phase"], value: "done" }], memory: { attribute_key: "review", value_text: "验收通过", evidence_excerpt: "Evidence 校验" } }),
    });
    assert.equal(event.status, 201);
    assert.equal((await event.json()).state.phase, "done");

    const search = await request(base, `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/search`, { method: "POST", headers: { "x-api-key": "nl_valid" }, body: JSON.stringify({ query: "Evidence" }) });
    assert.equal(search.status, 200);
    const searchBody = await search.json();
    assert.equal(searchBody.query_log_id, queryLogId);
    assert.equal(searchBody.memories[0].evidence[0].excerpt, "Evidence");

    const denied = await request(base, `/api/v1/workspaces/${otherWorkspaceId}/workflows/${workflowId}/search`, { method: "POST", headers: { "x-api-key": "nl_valid" }, body: JSON.stringify({ query: "Evidence" }) });
    assert.equal(denied.status, 403);

    const invalid = await request(base, `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/search`, { method: "POST", headers: { "x-api-key": "nl_invalid" }, body: JSON.stringify({ query: "Evidence" }) });
    assert.equal(invalid.status, 401);
  });
});

test("认证边界、MCP 工具发现与静态页面可用", async () => {
  await withServer(async (base) => {
    const unauthorized = await request(base, `/api/workspaces/${workspaceId}/agents`, { method: "POST", body: JSON.stringify({ name: "x", platform: "QwenWork", permission: "read_write", status: "active" }) });
    assert.equal(unauthorized.status, 401);

    const mcp = await request(base, "/api/mcp", { method: "POST", headers: { "x-api-key": "nl_valid" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert.equal(mcp.status, 200);
    const tools = (await mcp.json()).result.tools.map((tool) => tool.name);
    assert.deepEqual(tools, ["nebula_append_event", "nebula_search_context", "nebula_get_state"]);

    const page = await request(base, "/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Fabula 商业化 V1/);
  });
});
