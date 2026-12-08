import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError, applyStateOps, isUuid, newApiKey } from "./lib/domain.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "public");
const SESSION_COOKIE = "nebula_session";
const MAX_BODY_BYTES = 1_000_000;
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const PORT = Number(process.env.PORT || 8081);
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function json(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

function text(response, status, body, contentType = "text/plain; charset=utf-8") {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const index = part.indexOf("=");
    if (index < 0) return ["", ""];
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }));
}

function readSession(request) {
  try {
    const raw = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (!raw) return null;
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return value.access_token || value.demo_token ? value : null;
  } catch {
    return null;
  }
}

function setSessionCookie(response, session, request) {
  const value = Buffer.from(JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    token_type: session.token_type || "bearer",
    expires_at: session.expires_at,
    demo_token: session.demo_token,
    demo_expires_at: session.demo_expires_at,
  })).toString("base64url");
  const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`);
}

function clearSessionCookie(response) {
  response.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "请求体过大");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "请求体不是有效 JSON");
  }
}

function requireString(value, label, max = 200) {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `${label}不能为空`);
  if (value.length > max) throw new HttpError(400, `${label}过长`);
  return value.trim();
}

function optionalObject(value, label) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, `${label}必须是 JSON 对象`);
  return value;
}

function requireUuid(value, label) {
  if (!isUuid(value)) throw new HttpError(400, `${label}无效`);
  return value;
}

function publicOrigin(request) {
  return `${request.headers["x-forwarded-proto"] || "http"}://${request.headers["x-forwarded-host"] || request.headers.host || "localhost"}`;
}

function checkOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;
  let originHost;
  try { originHost = new URL(origin).host; } catch { throw new HttpError(403, "Origin 无效"); }
  const requestHost = request.headers["x-forwarded-host"] || request.headers.host;
  if (originHost !== requestHost) throw new HttpError(403, "跨站请求被拒绝");
}

function mapSupabaseError(error) {
  const message = error?.message || "服务暂时不可用";
  if (error?.code === "23505") return new HttpError(409, "记录已存在，请检查外部 ID 或名称");
  if (error?.code === "23503") return new HttpError(409, "关联记录不存在或已被引用");
  if (error?.code === "42501" || /permission|forbidden|权限|scope/i.test(message)) return new HttpError(403, message);
  if (error?.code === "P0002") return new HttpError(404, message);
  if (error?.code === "22023" || error?.code === "22P02") return new HttpError(400, message);
  return new HttpError(502, message, error);
}

async function supabase(path, { method = "GET", body, token, apiKey, demoToken, headers = {} } = {}) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new HttpError(503, "数据库运行时尚未配置");
  const requestHeaders = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
    ...headers,
  };
  if (apiKey) requestHeaders["x-api-key"] = apiKey;
  if (demoToken) requestHeaders["x-nebula-demo-token"] = demoToken;
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  const response = await fetch(`${SUPABASE_URL}/${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let data = null;
  if (raw) {
    try { data = JSON.parse(raw); } catch { data = { message: raw }; }
  }
  if (!response.ok) throw mapSupabaseError(data);
  return data;
}

function rpc(name, body = {}, auth = {}) {
  return supabase(`rest/v1/rpc/${name}`, { method: "POST", body, ...auth });
}

function tablePath(table) {
  return `rest/v1/${table}`;
}

async function authRequest(path, body, method = "POST") {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new HttpError(503, "认证服务尚未配置");
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.msg || data.message || data.error_description || "认证失败";
    throw new HttpError(response.status === 422 || response.status === 400 ? 400 : 401, message);
  }
  return data;
}

function sessionAuth(session) {
  return session?.demo_token ? { demoToken: session.demo_token } : { token: session?.access_token };
}

async function sessionPayload(request, response, session) {
  setSessionCookie(response, session, request);
  const auth = sessionAuth(session);
  if (!session.demo_token) {
    const user = session.user || {};
    await rpc("nebula_ensure_profile", {
      p_display_name: user.user_metadata?.display_name || String(user.email || "演示用户").split("@")[0],
      p_email: user.email || null,
    }, auth);
  }
  const context = await rpc("nebula_auth_context", {}, auth);
  if (!context.user_id) {
    clearSessionCookie(response);
    return { profile: null, workspaces: [] };
  }
  const workspaces = await rpc("nebula_workspace_list", {}, auth);
  return {
    profile: context.profile || null,
    workspaces: Array.isArray(workspaces) ? workspaces : [],
  };
}

async function authorize(request, workspaceId, { scope, admin = false, allowApi = false } = {}) {
  const apiKey = request.headers["x-api-key"];
  const session = readSession(request);
  if (apiKey && !allowApi) throw new HttpError(401, "该接口仅支持浏览器会话，请使用 API 接入路径");
  if (!apiKey && !session) throw new HttpError(401, "请先登录");
  const auth = apiKey ? { apiKey } : sessionAuth(session);
  let context;
  try {
    context = await rpc("nebula_auth_context", {}, auth);
  } catch (error) {
    if (apiKey) throw new HttpError(401, "API Key 无效或已撤销");
    throw error;
  }
  if (apiKey) {
    if (!context.workspace_id) throw new HttpError(401, "API Key 无效或已撤销");
    if (context.workspace_id !== workspaceId) throw new HttpError(403, "API Key 不属于该 Workspace");
    if (scope && !(context.scopes || []).includes(scope)) throw new HttpError(403, `API Key 缺少权限：${scope}`);
    return { ...auth, context, role: "api" };
  }
  if (!context.user_id) throw new HttpError(401, "会话已失效，请重新登录");
  const role = await rpc("nebula_workspace_role", { p_workspace: workspaceId }, auth);
  if (!role) throw new HttpError(403, "你不是该 Workspace 的成员");
  if (admin && !["owner", "admin"].includes(role)) throw new HttpError(403, "需要 owner 或 admin 权限");
  return { ...auth, context, role };
}

async function list(request, response, workspaceId, table, query, options = {}, wrapper = null) {
  await authorize(request, workspaceId, options);
  const session = readSession(request);
  const auth = request.headers["x-api-key"] ? { apiKey: request.headers["x-api-key"] } : sessionAuth(session);
  const data = await supabase(`${tablePath(table)}?workspace_id=eq.${encodeURIComponent(workspaceId)}&${query}`, auth);
  json(response, 200, wrapper ? { [wrapper]: Array.isArray(data) ? data : [] } : (Array.isArray(data) ? data : []));
}

async function handleApi(request, response, url) {
  const path = url.pathname;
  const method = request.method;
  const isApiPath = path.startsWith("/api/v1/") || path === "/api/mcp";

  if (path === "/api/health" && method === "GET") {
    return json(response, 200, { status: "ok", service: "fabula-commercial-v1", database: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) });
  }

  if (path === "/api/auth/anonymous" && method === "POST") {
    const body = await readBody(request);
    const displayName = requireString(body.display_name, "显示名", 40);
    const demoToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(demoToken).digest("hex");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await rpc("nebula_demo_login", {
      p_display_name: displayName,
      p_token_hash: tokenHash,
      p_expires_at: expiresAt,
    });
    const session = { demo_token: demoToken, demo_expires_at: expiresAt };
    await rpc("nebula_log_login", {}, sessionAuth(session)).catch(() => null);
    return json(response, 200, await sessionPayload(request, response, session));
  }

  if (path === "/api/auth/signup" && method === "POST") {
    const body = await readBody(request);
    const email = requireString(body.email, "邮箱", 200).toLowerCase();
    const password = requireString(body.password, "密码", 200);
    const displayName = requireString(body.display_name, "显示名", 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "邮箱格式不正确");
    if (password.length < 8) throw new HttpError(400, "密码至少 8 位");
    const session = await authRequest("signup", { email, password, data: { display_name: displayName } });
    if (!session.access_token) throw new HttpError(400, "请查收验证邮件后登录");
    await rpc("nebula_log_login", {}, { token: session.access_token }).catch(() => null);
    return json(response, 200, await sessionPayload(request, response, session));
  }

  if (path === "/api/auth/login" && method === "POST") {
    const body = await readBody(request);
    const email = requireString(body.email, "邮箱", 200).toLowerCase();
    const password = requireString(body.password, "密码", 200);
    const session = await authRequest("token?grant_type=password", { email, password });
    await rpc("nebula_log_login", {}, { token: session.access_token }).catch(() => null);
    return json(response, 200, await sessionPayload(request, response, session));
  }

  if (path === "/api/auth/logout" && method === "POST") {
    const session = readSession(request);
    if (session?.demo_token) {
      await rpc("nebula_demo_logout", {}, sessionAuth(session)).catch(() => null);
    } else if (session?.access_token) {
      await supabase("auth/v1/logout", { method: "POST", token: session.access_token, headers: { apikey: SUPABASE_ANON_KEY } }).catch(() => null);
    }
    clearSessionCookie(response);
    return json(response, 200, { ok: true });
  }

  if (path === "/api/session" && method === "GET") {
    const session = readSession(request);
    if (!session) return json(response, 200, { profile: null, workspaces: [] });
    try {
      return json(response, 200, await sessionPayload(request, response, session));
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        clearSessionCookie(response);
        return json(response, 200, { profile: null, workspaces: [] });
      }
      throw error;
    }
  }

  if (path === "/api/workspaces" && method === "POST") {
    const body = await readBody(request);
    const session = readSession(request);
    if (!session) throw new HttpError(401, "请先登录");
    const name = requireString(body.name, "Workspace 名称", 80);
    const workspace = await rpc("nebula_create_workspace", { p_name: name }, sessionAuth(session));
    return json(response, 201, { workspace });
  }

  if (path === "/api/mcp" && method === "POST") {
    return handleMcp(request, response, await readBody(request));
  }

  const route = path.replace(/^\/api\/v1/, "").replace(/^\/api/, "");
  const parts = route.split("/").filter(Boolean);
  if (parts[0] !== "workspaces" || !isUuid(parts[1])) throw new HttpError(404, "接口不存在");
  const workspaceId = parts[1];
  const section = parts[2] || "";
  const id = parts[3];
  const sub = parts[4];
  const allowApi = isApiPath;

  if (!section && method === "GET") {
    const auth = await authorize(request, workspaceId, { allowApi, scope: "context:read" });
    const data = await supabase(`${tablePath("workspaces")}?id=eq.${workspaceId}&select=*`, auth);
    if (!Array.isArray(data) || !data[0]) throw new HttpError(404, "Workspace 不存在");
    return json(response, 200, data[0]);
  }

  if (section === "overview" && method === "GET") {
    const auth = await authorize(request, workspaceId, { allowApi, scope: "context:read" });
    const data = await rpc("nebula_overview", { p_workspace: workspaceId }, auth);
    return json(response, 200, data);
  }

  if (section === "members") {
    if (method === "GET") {
      const auth = await authorize(request, workspaceId, { admin: true });
      const data = await rpc("nebula_list_members", { p_workspace: workspaceId }, auth);
      return json(response, 200, { members: data });
    }
    if (!id && method === "POST") {
      const body = await readBody(request);
      const email = requireString(body.email, "成员邮箱", 200).toLowerCase();
      const role = body.role || "member";
      if (!["owner", "admin", "member"].includes(role)) throw new HttpError(400, "角色无效");
      const auth = await authorize(request, workspaceId, { admin: true });
      const data = await rpc("nebula_add_member", { p_workspace: workspaceId, p_email: email, p_role: role }, auth);
      return json(response, 201, data);
    }
    if (id && method === "PATCH") {
      const body = await readBody(request);
      if (!["owner", "admin", "member"].includes(body.role)) throw new HttpError(400, "角色无效");
      const auth = await authorize(request, workspaceId, { admin: true });
      const data = await rpc("nebula_update_member", { p_workspace: workspaceId, p_member: requireUuid(id, "成员"), p_role: body.role }, auth);
      return json(response, 200, data);
    }
    if (id && method === "DELETE") {
      const auth = await authorize(request, workspaceId, { admin: true });
      const data = await rpc("nebula_remove_member", { p_workspace: workspaceId, p_member: requireUuid(id, "成员") }, auth);
      return json(response, 200, data);
    }
  }

  if (section === "agents") {
    if (method === "GET") return list(request, response, workspaceId, "agents", "select=*&order=created_at.desc", { allowApi, scope: "context:read" }, "agents");
    if (method === "POST") {
      const body = await readBody(request);
      const name = requireString(body.name, "Agent 名称", 80);
      const platform = requireString(body.platform, "来源平台", 80);
      const permission = body.permission || "read_write";
      const status = body.status || "active";
      if (!["read", "read_write"].includes(permission)) throw new HttpError(400, "读写权限无效");
      if (!["active", "paused"].includes(status)) throw new HttpError(400, "Agent 状态无效");
      const auth = await authorize(request, workspaceId, { admin: true });
      const created = await rpc("nebula_upsert_agent", {
        p_workspace: workspaceId,
        p_agent: null,
        p_name: name,
        p_platform: platform,
        p_permission: permission,
        p_status: status,
      }, auth);
      return json(response, 201, created);
    }
    if (id && method === "PATCH") {
      const body = await readBody(request);
      const patch = {};
      if (body.name !== undefined) patch.name = requireString(body.name, "Agent 名称", 80);
      if (body.platform !== undefined) patch.platform = requireString(body.platform, "来源平台", 80);
      if (body.permission !== undefined) {
        if (!["read", "read_write"].includes(body.permission)) throw new HttpError(400, "读写权限无效");
        patch.permission = body.permission;
      }
      if (body.status !== undefined) {
        if (!["active", "paused"].includes(body.status)) throw new HttpError(400, "Agent 状态无效");
        patch.status = body.status;
      }
      const auth = await authorize(request, workspaceId, { admin: true });
      const updated = await rpc("nebula_upsert_agent", {
        p_workspace: workspaceId,
        p_agent: requireUuid(id, "Agent"),
        p_name: patch.name ?? null,
        p_platform: patch.platform ?? null,
        p_permission: patch.permission ?? null,
        p_status: patch.status ?? null,
      }, auth);
      return json(response, 200, updated);
    }
  }

  if (section === "keys") {
    if (method === "GET") return list(request, response, workspaceId, "api_keys", "select=id,name,key_prefix,scopes,last_used_at,revoked_at,created_at&order=created_at.desc", { admin: true }, "keys");
    if (method === "POST" && !id) {
      const body = await readBody(request);
      const name = requireString(body.name, "Key 名称", 80);
      const allowedScopes = ["events:write", "context:read", "memories:write"];
      const scopes = Array.isArray(body.scopes) ? [...new Set(body.scopes)] : [];
      if (!scopes.length || scopes.some((scope) => !allowedScopes.includes(scope))) throw new HttpError(400, "请选择有效的权限范围");
      const plaintext = newApiKey();
      const keyHash = createHash("sha256").update(plaintext).digest("hex");
      const auth = await authorize(request, workspaceId, { admin: true });
      const created = await rpc("nebula_create_api_key", {
        p_workspace: workspaceId,
        p_name: name,
        p_key_prefix: plaintext.slice(0, 12),
        p_key_hash: keyHash,
        p_scopes: scopes,
      }, auth);
      return json(response, 201, { api_key: created, plaintext_key: plaintext });
    }
    if (id && sub === "revoke" && method === "POST") {
      const auth = await authorize(request, workspaceId, { admin: true });
      const updated = await rpc("nebula_revoke_api_key", { p_workspace: workspaceId, p_key: requireUuid(id, "API Key") }, auth);
      return json(response, 200, updated);
    }
  }

  if (section === "workflows") {
    if (method === "GET" && !id) return list(request, response, workspaceId, "workflows", "select=*&order=updated_at.desc", { allowApi, scope: "context:read" });
    if (method === "POST" && !id) {
      const body = await readBody(request);
      const externalId = requireString(body.external_workflow_id, "外部工作流 ID", 120);
      const title = requireString(body.title, "工作流标题", 120);
      const workflowType = requireString(body.workflow_type || "project_handoff", "工作流类型", 80);
      const subjectKey = requireString(body.subject_key, "主题键", 120);
      const initialState = optionalObject(body.initial_state, "initial_state");
      const auth = await authorize(request, workspaceId, { allowApi, scope: "events:write" });
      const workflow = await rpc("nebula_create_workflow", {
        p_workspace: workspaceId,
        p_external_id: externalId,
        p_title: title,
        p_workflow_type: workflowType,
        p_subject_key: subjectKey,
        p_initial_state: initialState,
      }, auth);
      return json(response, 201, { workflow });
    }
    if (!id) throw new HttpError(404, "接口不存在");
    const workflowId = requireUuid(id, "工作流");

    if (!sub && method === "GET") {
      const auth = await authorize(request, workspaceId, { allowApi, scope: "context:read" });
      const workflowRows = await supabase(`${tablePath("workflows")}?id=eq.${workflowId}&workspace_id=eq.${workspaceId}&select=*`, auth);
      const workflow = Array.isArray(workflowRows) ? workflowRows[0] : null;
      if (!workflow) throw new HttpError(404, "工作流不存在");
      const [events, memories] = await Promise.all([
        supabase(`${tablePath("events")}?workflow_id=eq.${workflowId}&workspace_id=eq.${workspaceId}&select=*&order=occurred_at.asc,created_at.asc`, auth),
        supabase(`${tablePath("memories")}?workflow_id=eq.${workflowId}&workspace_id=eq.${workspaceId}&select=*,evidence:memory_evidence(*)&order=created_at.desc`, auth),
      ]);
      return json(response, 200, { workflow, events: events || [], memories: memories || [] });
    }

    if (sub === "events" && method === "POST") {
      const body = await readBody(request);
      const eventType = requireString(body.event_type, "事件类型", 80);
      const actorName = requireString(body.actor_name, "Agent 名称", 80);
      const platform = requireString(body.platform, "来源平台", 80);
      const summary = requireString(body.summary, "事件摘要", 4000);
      const stateOps = body.state_ops === undefined ? [] : body.state_ops;
      const auth = await authorize(request, workspaceId, { allowApi, scope: "events:write" });
      applyStateOps({}, stateOps);
      let memory = null;
      if (body.memory !== undefined && body.memory !== null) {
        memory = {
          attribute_key: requireString(body.memory.attribute_key, "Memory 属性键", 120),
          value_text: requireString(body.memory.value_text, "Memory 内容", 2000),
          evidence_excerpt: requireString(body.memory.evidence_excerpt, "证据摘录", 4000),
        };
        if (!summary.includes(memory.evidence_excerpt)) throw new HttpError(400, "证据摘录必须出现在事件摘要中");
      }
      if (memory && !(auth.context.scopes || []).includes("memories:write") && auth.role === "api") throw new HttpError(403, "API Key 缺少权限：memories:write");
      const data = await rpc("nebula_append_event", {
        p_workspace: workspaceId,
        p_workflow: workflowId,
        p_event_type: eventType,
        p_actor_name: actorName,
        p_platform: platform,
        p_summary: summary,
        p_state_ops: stateOps,
        p_memory: memory,
      }, auth);
      return json(response, 201, data);
    }

    if (sub === "search" && method === "POST") {
      const body = await readBody(request);
      const query = requireString(body.query, "检索问题", 1000);
      const auth = await authorize(request, workspaceId, { allowApi, scope: "context:read" });
      const data = await rpc("nebula_search_context", { p_workspace: workspaceId, p_workflow: workflowId, p_query: query }, auth);
      return json(response, 200, data);
    }

    if (sub === "memories" && method === "GET") {
      const auth = await authorize(request, workspaceId, { allowApi, scope: "context:read" });
      const data = await supabase(`${tablePath("memories")}?workflow_id=eq.${workflowId}&workspace_id=eq.${workspaceId}&select=*,evidence:memory_evidence(*)&order=created_at.desc`, auth);
      return json(response, 200, { memories: data || [] });
    }
  }

  if (section === "audit" && method === "GET") {
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);
    const auth = await authorize(request, workspaceId, {});
    const data = await supabase(`${tablePath("audit_logs")}?workspace_id=eq.${workspaceId}&select=*&order=created_at.desc&limit=${limit}`, auth);
    return json(response, 200, { logs: data || [] });
  }

  if (section === "usage" && method === "GET") {
    const auth = await authorize(request, workspaceId, {});
    const data = await rpc("nebula_usage_summary", { p_workspace: workspaceId }, auth);
    return json(response, 200, data);
  }

  throw new HttpError(404, "接口不存在");
}

async function handleMcp(request, response, body) {
  const apiKey = request.headers["x-api-key"];
  if (!apiKey) throw new HttpError(401, "MCP 需要 X-API-Key");
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") throw new HttpError(400, "无效的 JSON-RPC 请求");
  if (body.method === "initialize") {
    return json(response, 200, { jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fabula-commercial-v1", version: "1.0.0" } } });
  }
  if (body.method === "notifications/initialized") return json(response, 200, { jsonrpc: "2.0", id: body.id ?? null, result: {} });
  if (body.method === "tools/list") {
    return json(response, 200, {
      jsonrpc: "2.0",
      id: body.id,
      result: {
        tools: [
          { name: "nebula_append_event", description: "向共享工作流追加事件；State 仅通过显式 state_ops 更新，并可写入带 Evidence 的 Memory", inputSchema: { type: "object", properties: { workspace_id: { type: "string" }, workflow_id: { type: "string" }, event_type: { type: "string" }, actor_name: { type: "string" }, platform: { type: "string" }, summary: { type: "string" }, state_ops: { type: "array", items: { type: "object" } }, memory: { type: "object", properties: { attribute_key: { type: "string" }, value_text: { type: "string" }, evidence_excerpt: { type: "string" } } } }, required: ["workspace_id", "workflow_id", "event_type", "actor_name", "platform", "summary"] } },
          { name: "nebula_search_context", description: "检索 State、Memory、Events，并返回 query_log_id", inputSchema: { type: "object", properties: { workspace_id: { type: "string" }, workflow_id: { type: "string" }, query: { type: "string" } }, required: ["workspace_id", "workflow_id", "query"] } },
          { name: "nebula_get_state", description: "读取工作流当前 State 与版本", inputSchema: { type: "object", properties: { workspace_id: { type: "string" }, workflow_id: { type: "string" } }, required: ["workspace_id", "workflow_id"] } },
        ],
      },
    });
  }
  if (body.method !== "tools/call") throw new HttpError(404, "MCP 方法不存在");
  const name = body.params?.name;
  const args = body.params?.arguments || {};
  const workspaceId = requireUuid(args.workspace_id, "workspace_id");
  const workflowId = requireUuid(args.workflow_id, "workflow_id");
  let result;
  if (name === "nebula_append_event") {
    const auth = await authorize(request, workspaceId, { scope: "events:write", allowApi: true });
    const summary = requireString(args.summary, "summary", 4000);
    const memory = args.memory ? {
      attribute_key: requireString(args.memory.attribute_key, "memory.attribute_key", 120),
      value_text: requireString(args.memory.value_text, "memory.value_text", 2000),
      evidence_excerpt: requireString(args.memory.evidence_excerpt, "memory.evidence_excerpt", 4000),
    } : null;
    if (memory && !summary.includes(memory.evidence_excerpt)) throw new HttpError(400, "证据摘录必须出现在事件摘要中");
    result = await rpc("nebula_append_event", {
      p_workspace: workspaceId,
      p_workflow: workflowId,
      p_event_type: requireString(args.event_type, "event_type", 80),
      p_actor_name: requireString(args.actor_name, "actor_name", 80),
      p_platform: requireString(args.platform, "platform", 80),
      p_summary: summary,
      p_state_ops: args.state_ops || [],
      p_memory: memory,
    }, auth);
  } else if (name === "nebula_search_context") {
    const auth = await authorize(request, workspaceId, { scope: "context:read", allowApi: true });
    result = await rpc("nebula_search_context", { p_workspace: workspaceId, p_workflow: workflowId, p_query: requireString(args.query, "query", 1000) }, auth);
  } else if (name === "nebula_get_state") {
    const auth = await authorize(request, workspaceId, { scope: "context:read", allowApi: true });
    const rows = await supabase(`${tablePath("workflows")}?id=eq.${workflowId}&workspace_id=eq.${workspaceId}&select=id,current_state,state_version,updated_at`, auth);
    if (!Array.isArray(rows) || !rows[0]) throw new HttpError(404, "工作流不存在");
    result = rows[0];
  } else {
    throw new HttpError(404, "MCP 工具不存在");
  }
  return json(response, 200, { jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result } });
}

async function serveStatic(request, response, pathname) {
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = normalize(join(PUBLIC_DIR, relative));
  if (!filePath.startsWith(`${PUBLIC_DIR}/`) && filePath !== PUBLIC_DIR) throw new HttpError(403, "禁止访问");
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new HttpError(404, "页面不存在");
    const data = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": MIME[extname(filePath)] || "application/octet-stream",
      "Cache-Control": extname(filePath) === ".html" ? "no-cache" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    response.end(data);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(404, "页面不存在");
  }
}

export function createApp({ supabaseFetch = fetch } = {}) {
  globalThis.fetch = supabaseFetch;
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, publicOrigin(request));
      if (!["GET", "POST", "PATCH", "DELETE", "OPTIONS"].includes(request.method)) return json(response, 405, { error: "方法不允许" });
      if (request.method === "OPTIONS") {
        response.writeHead(204, { Allow: "GET, POST, PATCH, DELETE, OPTIONS" });
        return response.end();
      }
      if (["POST", "PATCH", "DELETE"].includes(request.method)) checkOrigin(request);
      if (url.pathname.startsWith("/api/")) await handleApi(request, response, url);
      else await serveStatic(request, response, url.pathname);
    } catch (error) {
      if (error instanceof HttpError) return json(response, error.status, { error: error.message, ...(error.details ? { details: error.details } : {}) });
      console.error("Unhandled request error", error);
      return json(response, 500, { error: "服务器内部错误" });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createApp().listen(PORT, HOST, () => {
    console.log(`Fabulabot Commercial V1 listening on ${HOST}:${PORT}`);
  });
}
