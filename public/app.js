(() => {
  "use strict";

  const root = document.getElementById("root");
  const toastRoot = document.getElementById("toast-root");
  const modalRoot = document.getElementById("modal-root");
  const workspaceStorageKey = "nebula.currentWorkspace";

  const routeMeta = {
    overview: {
      title: "概览",
      description: "查看事件写入、上下文查询与工作空间动态",
      icon: "grid",
    },
    workflows: {
      title: "共享工作流",
      description: "跨 Agent 维护项目状态、事件与证据记忆",
      icon: "workflow",
    },
    agents: {
      title: "Agent",
      description: "管理接入平台的 Agent 与读写权限",
      icon: "bot",
    },
    keys: {
      title: "API Key",
      description: "创建和撤销用于 API 与 MCP 的访问密钥",
      icon: "key",
    },
    audit: {
      title: "审计",
      description: "追踪工作空间内的关键操作",
      icon: "audit",
    },
    usage: {
      title: "用量",
      description: "查看事件写入和上下文查询消耗",
      icon: "chart",
    },
    integration: {
      title: "接入指南",
      description: "通过 API 或 MCP 将 Agent 接入 Fabulabot",
      icon: "code",
    },
  };

  const platformOptions = ["QwenWork", "WorkBuddy", "Claude", "Cursor", "自定义"];
  const scopeOptions = [
    { value: "events:write", label: "events:write", description: "向共享工作流追加事件并更新 State" },
    { value: "context:read", label: "context:read", description: "检索工作流的 State、Memory 与事件上下文" },
    { value: "memories:write", label: "memories:write", description: "写入带 Evidence 的结构化记忆" },
  ];

  const state = {
    profile: null,
    workspaces: [],
    workspaceId: localStorage.getItem(workspaceStorageKey) || "",
    route: readRoute(),
    authTab: "signup",
    workflowId: "",
    workflowRequest: 0,
    routeRequest: 0,
    searchResult: null,
    auditLogs: [],
    auditFilter: "",
    agents: [],
  };

  let modalCleanup = null;
  let modalLastFocus = null;

  function readRoute() {
    const route = location.hash.replace(/^#\/?/, "").split("?")[0];
    return routeMeta[route] ? route : "overview";
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
      const entities = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[character];
    });
  }

  function prettyJson(value) {
    if (value === undefined || value === null) return "—";
    try {
      return JSON.stringify(value, null, 2);
    } catch (error) {
      return String(value);
    }
  }

  function formatNumber(value) {
    const number = Number(value || 0);
    return new Intl.NumberFormat("zh-CN").format(Number.isFinite(number) ? number : 0);
  }

  function formatDate(value, withTime = true) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    }).format(date);
  }

  function initials(name) {
    const value = String(name || "F").trim();
    return value ? value.slice(0, 1).toUpperCase() : "F";
  }

  function currentWorkspace() {
    return state.workspaces.find((workspace) => workspace.id === state.workspaceId) || null;
  }

  function workspacePath(suffix = "") {
    return `/api/workspaces/${encodeURIComponent(state.workspaceId)}${suffix}`;
  }

  function icon(name, size = 18) {
    const paths = {
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      workflow: '<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M9 6h5a4 4 0 0 1 4 4v5"/><path d="M15 18H9a4 4 0 0 1-4-4V6"/>',
      bot: '<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4"/><path d="M8 12h.01M16 12h.01"/><path d="M9 16h6"/>',
      key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9"/><path d="m16 7 3 3"/><path d="m18 5 2 2"/>',
      audit: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
      chart: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 15 4-4 3 3 5-6"/>',
      code: '<path d="m8 7-5 5 5 5"/><path d="m16 7 5 5-5 5"/><path d="m14 4-4 16"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
      close: '<path d="m18 6-12 12M6 6l12 12"/>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
      check: '<path d="m20 6-11 11-5-5"/>',
      checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
      menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
      arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z"/><path d="m9 12 2 2 4-4"/>',
      spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/>',
      database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
      activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
      users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      warning: '<path d="M10.3 3.7 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
      trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
      edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
      refresh: '<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 9a7 7 0 0 1 11.5-2.6L20 8"/><path d="M17.9 15a7 7 0 0 1-11.5 2.6L4 16"/>',
      lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
      layers: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
      fileText: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h6"/>',
      bolt: '<path d="m13 2-9 12h8l-1 8 9-12h-8Z"/>',
      xCircle: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
    };
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const config = {
      ...options,
      credentials: "same-origin",
      headers,
    };

    if (config.body && !(config.body instanceof FormData) && typeof config.body === "object") {
      config.body = JSON.stringify(config.body);
      headers.set("Content-Type", "application/json");
    }

    let response;
    try {
      response = await fetch(path, config);
    } catch (error) {
      if (error && error.name === "AbortError") throw error;
      throw new Error("无法连接服务，请检查网络后重试。");
    }

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (error) {
        payload = null;
      }
    }

    if (!response.ok) {
      const message =
        (payload && payload.error && payload.error.message) ||
        (payload && payload.message) ||
        (typeof payload?.error === "string" ? payload.error : "") ||
        `请求失败（${response.status}）`;
      const error = new Error(message);
      error.status = response.status;
      error.payload = payload;
      if (response.status === 401 && state.profile && path !== "/api/session") {
        expireSession();
      }
      throw error;
    }

    return payload;
  }

  function toast(message, type = "info", duration = 3800) {
    const element = document.createElement("div");
    element.className = `toast toast-${type}`;
    element.innerHTML = `${icon(type === "success" ? "checkCircle" : type === "error" ? "xCircle" : "info", 17)}<span></span>`;
    element.querySelector("span").textContent = message;
    toastRoot.appendChild(element);
    window.setTimeout(() => {
      element.style.opacity = "0";
      element.style.transform = "translateY(6px)";
      window.setTimeout(() => element.remove(), 180);
    }, duration);
  }

  function setButtonBusy(button, busy, busyText = "处理中") {
    if (!button) return;
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = busy;
    if (busy) button.textContent = busyText;
    else button.innerHTML = button.dataset.originalHtml;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("复制失败，请手动选择内容复制。");
  }

  function openModal({ title, description = "", body = "", footer = "", wide = false, onMount }) {
    closeModal(false);
    modalLastFocus = document.activeElement;
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop>
        <section class="modal ${wide ? "modal-wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <header class="modal-header">
            <div>
              <h2 id="modal-title">${escapeHtml(title)}</h2>
              ${description ? `<p>${escapeHtml(description)}</p>` : ""}
            </div>
            <button class="icon-button" type="button" data-modal-close aria-label="关闭">${icon("close", 18)}</button>
          </header>
          <div class="modal-body">${body}</div>
          ${footer ? `<footer class="modal-footer">${footer}</footer>` : ""}
        </section>
      </div>
    `;

    const backdrop = modalRoot.querySelector("[data-modal-backdrop]");
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop) closeModal();
    });
    modalRoot.querySelectorAll("[data-modal-close]").forEach((button) => {
      button.addEventListener("click", () => closeModal());
    });

    const handleKeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        modalRoot.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeydown);
    modalCleanup = () => document.removeEventListener("keydown", handleKeydown);
    if (onMount) onMount(modalRoot.querySelector(".modal"));
    window.setTimeout(() => {
      const firstField =
        modalRoot.querySelector("input:not([disabled]), select:not([disabled]), textarea:not([disabled])") ||
        modalRoot.querySelector("button:not([disabled])");
      firstField?.focus();
    }, 30);
  }

  function closeModal(restoreFocus = true) {
    if (modalCleanup) modalCleanup();
    modalCleanup = null;
    modalRoot.innerHTML = "";
    if (restoreFocus && modalLastFocus && document.contains(modalLastFocus)) modalLastFocus.focus();
    modalLastFocus = null;
  }

  function confirmAction({ title, message, confirmText = "确认", danger = false, onConfirm }) {
    openModal({
      title,
      body: `<p class="confirm-copy">${escapeHtml(message)}</p>`,
      footer: `
        <button class="button" type="button" data-confirm-cancel>取消</button>
        <button class="button ${danger ? "button-danger" : "button-primary"}" type="button" data-confirm-submit>${escapeHtml(confirmText)}</button>
      `,
      onMount: (modal) => {
        modal.querySelector("[data-confirm-cancel]").addEventListener("click", () => closeModal());
        modal.querySelector("[data-confirm-submit]").addEventListener("click", async (event) => {
          const button = event.currentTarget;
          setButtonBusy(button, true, "处理中");
          try {
            await onConfirm();
            closeModal();
          } catch (error) {
            toast(error.message || "操作失败，请稍后重试。", "error");
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  function expireSession() {
    state.profile = null;
    state.workspaces = [];
    state.workspaceId = "";
    state.workflowId = "";
    state.searchResult = null;
    localStorage.removeItem(workspaceStorageKey);
    closeModal(false);
    renderAuth();
    toast("登录已失效，请重新登录。", "error");
  }

  async function bootstrapSession(message = "") {
    const session = await api("/api/session");
    state.profile = session.profile || null;
    state.workspaces = Array.isArray(session.workspaces) ? session.workspaces : [];
    if (!state.profile) {
      renderAuth();
      return;
    }
    const storedWorkspace = state.workspaces.find((workspace) => workspace.id === state.workspaceId);
    state.workspaceId = storedWorkspace?.id || state.workspaces[0]?.id || "";
    if (state.workspaceId) localStorage.setItem(workspaceStorageKey, state.workspaceId);
    else localStorage.removeItem(workspaceStorageKey);
    state.route = "overview";
    state.workflowId = "";
    state.searchResult = null;
    if (location.hash !== "#/overview") history.replaceState(null, "", "#/overview");
    renderApp();
    if (message) toast(message, "success");
  }

  function renderAuth() {
    document.title = "Fabulabot 商业化 V1";
    root.innerHTML = `
      <main class="auth-page">
        <section class="auth-story">
          <div class="brand">
            <span class="brand-mark">F</span>
            <span class="brand-copy">
              <span class="brand-name">Fabulabot</span>
              <span class="brand-meta">商业化 V1</span>
            </span>
          </div>
          <div class="auth-story-content">
            <div class="auth-eyebrow">跨 Agent 共享工作记忆与状态平台</div>
            <h1 class="auth-title">跨 Agent 项目交接工作台</h1>
            <p class="auth-subtitle">Fabulabot 将不同 Agent 产生的项目状态、关键事件与证据记忆汇聚到同一工作流，帮助团队在交接时继续推进，而不是重新开始。</p>
            <div class="feature-list">
              <div class="feature-item">
                <span class="feature-icon">${icon("workflow", 16)}</span>
                <div><strong>共享工作流</strong><span>用统一 State 承接跨 Agent 的项目进展。</span></div>
              </div>
              <div class="feature-item">
                <span class="feature-icon">${icon("database", 16)}</span>
                <div><strong>证据记忆</strong><span>保留结构化 Memory 与来源事件，便于核验。</span></div>
              </div>
              <div class="feature-item">
                <span class="feature-icon">${icon("shield", 16)}</span>
                <div><strong>可控接入</strong><span>通过 Agent 权限与 API Key 管理访问边界。</span></div>
              </div>
            </div>
          </div>
          <div class="boundary-card">
            <div class="boundary-card-header">${icon("layers", 16)} 产品边界</div>
            <p>Fabulabot 聚焦跨 Agent 的项目交接、共享状态与工作记忆，不做全量聊天记录同步，也不替代 Agent 本身的会话系统。</p>
          </div>
        </section>
        <section class="auth-panel">
          <div class="auth-card">
            <div class="auth-card-heading">
              <h2>进入 Fabulabot</h2>
              <p>匿名即可体验，也可以使用邮箱保存工作空间。</p>
            </div>
            <div class="auth-tabs" role="tablist" aria-label="登录方式">
              <button class="auth-tab ${state.authTab === "login" ? "active" : ""}" type="button" role="tab" aria-selected="${state.authTab === "login"}" data-auth-tab="login">邮箱登录</button>
              <button class="auth-tab ${state.authTab === "signup" ? "active" : ""}" type="button" role="tab" aria-selected="${state.authTab === "signup"}" data-auth-tab="signup">邮箱注册</button>
            </div>
            ${
              state.authTab === "login"
                ? `
                  <form class="auth-form" id="login-form">
                    <div class="form-group">
                      <label for="login-email">邮箱</label>
                      <input class="input" id="login-email" name="email" type="email" autocomplete="email" placeholder="name@company.com" required />
                    </div>
                    <div class="form-group">
                      <label for="login-password">密码</label>
                      <input class="input" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码" required />
                    </div>
                    <button class="button button-primary button-block" type="submit">登录</button>
                  </form>
                `
                : `
                  <form class="auth-form" id="signup-form">
                    <div class="form-group">
                      <label for="signup-name">显示名</label>
                      <input class="input" id="signup-name" name="display_name" type="text" autocomplete="nickname" placeholder="你的名字或团队名称" required />
                    </div>
                    <div class="form-group">
                      <label for="signup-email">邮箱</label>
                      <input class="input" id="signup-email" name="email" type="email" autocomplete="email" placeholder="name@company.com" required />
                    </div>
                    <div class="form-group">
                      <label for="signup-password">密码</label>
                      <input class="input" id="signup-password" name="password" type="password" autocomplete="new-password" placeholder="至少 8 位字符" minlength="8" required />
                    </div>
                    <button class="button button-primary button-block" type="submit">创建账号</button>
                  </form>
                `
            }
            <div class="auth-divider">或</div>
            <div class="anonymous-box">
              <div class="anonymous-box-head">${icon("spark", 16)} 匿名演示</div>
              <p>无需邮箱与密码，立即创建可体验的匿名会话。</p>
              <form class="auth-form" id="anonymous-form">
                <div class="form-group">
                  <label for="anonymous-name">显示名</label>
                  <input class="input" id="anonymous-name" name="display_name" type="text" autocomplete="nickname" placeholder="例如：产品团队" maxlength="80" required />
                </div>
                <button class="button button-block" type="submit">匿名进入${icon("arrowRight", 15)}</button>
              </form>
            </div>
            <p class="auth-footnote">继续即表示你了解 Fabulabot 仅保存项目交接所需的状态、事件与记忆。</p>
          </div>
        </section>
      </main>
    `;
    bindAuth();
  }

  function bindAuth() {
    root.querySelectorAll("[data-auth-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        state.authTab = button.dataset.authTab;
        renderAuth();
      });
    });

    root.querySelector("#anonymous-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const displayName = form.elements.display_name.value.trim();
      if (!displayName) {
        toast("请输入显示名。", "error");
        return;
      }
      setButtonBusy(button, true, "正在进入");
      try {
        await api("/api/auth/anonymous", { method: "POST", body: { display_name: displayName } });
        await bootstrapSession("匿名会话已创建。");
      } catch (error) {
        toast(error.message || "匿名登录失败，请稍后重试。", "error");
        setButtonBusy(button, false);
      }
    });

    const emailForm = root.querySelector(state.authTab === "login" ? "#login-form" : "#signup-form");
    emailForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const payload = {
        email: form.elements.email.value.trim(),
        password: form.elements.password.value,
      };
      if (state.authTab === "signup") payload.display_name = form.elements.display_name.value.trim();
      setButtonBusy(button, true, state.authTab === "login" ? "正在登录" : "正在创建");
      try {
        const endpoint = state.authTab === "login" ? "/api/auth/login" : "/api/auth/signup";
        await api(endpoint, { method: "POST", body: payload });
        await bootstrapSession(state.authTab === "login" ? "登录成功。" : "账号已创建。");
      } catch (error) {
        toast(error.message || "操作失败，请稍后重试。", "error");
        setButtonBusy(button, false);
      }
    });
  }

  function renderApp() {
    const workspace = currentWorkspace();
    const meta = routeMeta[state.route];
    const navItems = Object.entries(routeMeta)
      .map(
        ([route, item]) => `
          <a class="nav-link ${state.route === route ? "active" : ""}" href="#/${route}" data-nav-route="${route}" ${workspace ? "" : 'aria-disabled="true"'}>
            <span class="nav-icon">${icon(item.icon, 17)}</span>
            <span>${item.title}</span>
          </a>
        `,
      )
      .join("");

    root.innerHTML = `
      <div class="app-shell">
        <div class="mobile-scrim" data-mobile-scrim></div>
        <aside class="sidebar" id="sidebar" aria-label="主导航">
          <div class="sidebar-header">
            <div class="brand">
              <span class="brand-mark">F</span>
              <span class="brand-copy">
                <span class="brand-name">Fabulabot</span>
                <span class="brand-meta">商业化 V1</span>
              </span>
            </div>
            <div class="workspace-switcher">
              <span class="sidebar-section-label">Workspace</span>
              <div class="workspace-select-wrap">
                <span class="workspace-select-icon">${icon("layers", 15)}</span>
                <select class="select" id="workspace-select" aria-label="切换 Workspace">
                  ${
                    state.workspaces.length
                      ? state.workspaces
                          .map(
                            (item) =>
                              `<option value="${escapeHtml(item.id)}" ${item.id === state.workspaceId ? "selected" : ""}>${escapeHtml(item.name)}</option>`,
                          )
                          .join("")
                      : '<option value="">未选择 Workspace</option>'
                  }
                </select>
              </div>
              <button class="button button-ghost workspace-create" type="button" data-create-workspace>${icon("plus", 15)} 创建 Workspace</button>
            </div>
          </div>
          <nav class="sidebar-nav">${navItems}</nav>
          <div class="sidebar-footer">
            <div class="user-card">
              <span class="avatar">${escapeHtml(initials(state.profile?.display_name))}</span>
              <span class="user-meta">
                <strong>${escapeHtml(state.profile?.display_name || "未命名用户")}</strong>
                <span>${escapeHtml(state.profile?.email || "匿名会话")}</span>
              </span>
              <button class="icon-button" type="button" data-logout aria-label="退出登录" title="退出登录">${icon("logout", 16)}</button>
            </div>
          </div>
        </aside>
        <header class="mobile-topbar">
          <div class="brand">
            <span class="brand-mark">F</span>
            <span class="brand-name">Fabulabot</span>
          </div>
          <button class="icon-button" type="button" data-mobile-menu aria-label="打开导航" aria-expanded="false">${icon("menu", 20)}</button>
        </header>
        <main class="main-area">
          <header class="topbar">
            <div class="page-heading">
              <h1>${meta.title}</h1>
              <p>${meta.description}</p>
            </div>
            <div class="topbar-meta">
              ${workspace ? `<span class="badge">${escapeHtml(workspace.name)}</span>` : ""}
              ${workspace?.role ? `<span class="role-badge">${escapeHtml(roleLabel(workspace.role))}</span>` : ""}
            </div>
          </header>
          <div id="view" class="view"></div>
        </main>
      </div>
    `;

    document.title = `${meta.title} · Fabulabot 商业化 V1`;
    bindAppShell();
    renderRoute();
  }

  function bindAppShell() {
    const sidebar = root.querySelector("#sidebar");
    const scrim = root.querySelector("[data-mobile-scrim]");
    const menuButton = root.querySelector("[data-mobile-menu]");
    const setMobileNav = (open) => {
      sidebar.classList.toggle("open", open);
      scrim.classList.toggle("open", open);
      menuButton.setAttribute("aria-expanded", String(open));
      menuButton.setAttribute("aria-label", open ? "关闭导航" : "打开导航");
    };

    menuButton.addEventListener("click", () => setMobileNav(!sidebar.classList.contains("open")));
    scrim.addEventListener("click", () => setMobileNav(false));
    root.querySelectorAll("[data-nav-route]").forEach((link) => {
      link.addEventListener("click", (event) => {
        setMobileNav(false);
        if (!state.workspaceId) {
          event.preventDefault();
          toast("请先创建或选择一个 Workspace。", "info");
        }
      });
    });
    root.querySelector("#workspace-select").addEventListener("change", (event) => {
      switchWorkspace(event.target.value);
    });
    root.querySelector("[data-create-workspace]").addEventListener("click", openWorkspaceModal);
    root.querySelector("[data-logout]").addEventListener("click", async () => {
      const button = root.querySelector("[data-logout]");
      button.disabled = true;
      try {
        await api("/api/auth/logout", { method: "POST" });
        state.profile = null;
        state.workspaces = [];
        state.workspaceId = "";
        state.workflowId = "";
        state.searchResult = null;
        localStorage.removeItem(workspaceStorageKey);
        closeModal(false);
        renderAuth();
        toast("已退出登录。", "success");
      } catch (error) {
        toast(error.message || "退出失败，请稍后重试。", "error");
        button.disabled = false;
      }
    });
  }

  function switchWorkspace(workspaceId) {
    if (!workspaceId || workspaceId === state.workspaceId) return;
    state.workspaceId = workspaceId;
    state.workflowId = "";
    state.searchResult = null;
    state.auditFilter = "";
    localStorage.setItem(workspaceStorageKey, workspaceId);
    state.route = "overview";
    if (location.hash !== "#/overview") history.replaceState(null, "", "#/overview");
    renderApp();
  }

  function openWorkspaceModal() {
    openModal({
      title: "创建 Workspace",
      description: "创建后会自动生成 project-nebula-lite 示例工作流。",
      body: `
        <form class="modal-form" id="workspace-form">
          <div class="form-group">
            <label for="workspace-name">Workspace 名称</label>
            <input class="input" id="workspace-name" name="name" type="text" placeholder="例如：产品交接中心" maxlength="120" required />
          </div>
          <div class="secret-warning">${icon("info", 16)} Workspace 用于隔离项目状态、Agent、API Key 与审计记录。</div>
        </form>
      `,
      footer: `
        <button class="button" type="button" data-modal-close>取消</button>
        <button class="button button-primary" type="submit" form="workspace-form">创建 Workspace</button>
      `,
      onMount: (modal) => {
        const form = modal.querySelector("#workspace-form");
        const button = modal.querySelector('button[type="submit"]');
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const name = form.elements.name.value.trim();
          if (!name) {
            toast("请输入 Workspace 名称。", "error");
            return;
          }
          setButtonBusy(button, true, "正在创建");
          try {
            const result = await api("/api/workspaces", { method: "POST", body: { name } });
            const workspace = result.workspace;
            state.workspaces.push(workspace);
            state.workspaceId = workspace.id;
            state.workflowId = "";
            state.route = "overview";
            localStorage.setItem(workspaceStorageKey, workspace.id);
            if (location.hash !== "#/overview") history.replaceState(null, "", "#/overview");
            closeModal();
            renderApp();
            toast("Workspace 已创建，示例工作流已生成。", "success");
          } catch (error) {
            toast(error.message || "创建失败，请稍后重试。", "error");
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  async function renderRoute() {
    const view = root.querySelector("#view");
    if (!view) return;
    const requestId = ++state.routeRequest;
    state.workflowRequest += 1;

    if (!state.workspaceId) {
      view.innerHTML = `
        <div class="workspace-empty">
          <section class="workspace-empty-card">
            <span class="empty-state-icon">${icon("layers", 25)}</span>
            <h2>创建第一个 Workspace</h2>
            <p>Workspace 用于组织项目工作流、Agent 与访问密钥。创建后会自动生成 project-nebula-lite 示例，方便你快速体验跨 Agent 交接。</p>
            <button class="button button-primary" type="button" data-empty-create-workspace>${icon("plus", 16)} 创建 Workspace</button>
          </section>
        </div>
      `;
      view.querySelector("[data-empty-create-workspace]").addEventListener("click", openWorkspaceModal);
      return;
    }

    view.innerHTML = `
      <div class="view-loading">
        <div class="spinner" aria-label="加载中"></div>
        <span>正在加载${routeMeta[state.route].title}数据</span>
      </div>
    `;

    try {
      if (state.route === "overview") await loadOverview(requestId);
      if (state.route === "workflows") await loadWorkflows(requestId);
      if (state.route === "agents") await loadAgents(requestId);
      if (state.route === "keys") await loadKeys(requestId);
      if (state.route === "audit") await loadAudit(requestId);
      if (state.route === "usage") await loadUsage(requestId);
      if (state.route === "integration") renderIntegration(requestId);
    } catch (error) {
      if (requestId !== state.routeRequest) return;
      view.innerHTML = `
        <section class="panel">
          <div class="empty-state">
            <div>
              <span class="empty-state-icon">${icon("warning", 22)}</span>
              <h3>暂时无法加载此页面</h3>
              <p>${escapeHtml(error.message || "请求失败，请稍后重试。")}</p>
              <button class="button" type="button" data-retry-route>${icon("refresh", 15)} 重试</button>
            </div>
          </div>
        </section>
      `;
      view.querySelector("[data-retry-route]").addEventListener("click", renderRoute);
    }
  }

  function roleLabel(role) {
    const labels = { owner: "所有者", admin: "管理员", member: "成员", viewer: "只读成员" };
    return labels[role] || role || "成员";
  }

  function statusBadge(status) {
    const labels = {
      active: "活跃",
      paused: "已暂停",
      archived: "已归档",
      revoked: "已撤销",
      open: "进行中",
      in_progress: "进行中",
      completed: "已完成",
      done: "已完成",
    };
    if (status === "revoked") return '<span class="badge badge-danger">已撤销</span>';
    if (status === "active") return '<span class="badge badge-success">活跃</span>';
    if (["open", "in_progress"].includes(status)) return '<span class="badge badge-success">进行中</span>';
    if (status === "paused") return '<span class="badge badge-warning">已暂停</span>';
    if (["completed", "done"].includes(status)) return '<span class="badge badge-accent">已完成</span>';
    if (status === "archived") return '<span class="badge">已归档</span>';
    return `<span class="badge">${escapeHtml(labels[status] || status || "未知")}</span>`;
  }

  function metricCard({ label, value, note, iconName }) {
    return `
      <article class="metric-card">
        <div class="metric-top">
          <span class="metric-label">${escapeHtml(label)}</span>
          <span class="metric-icon">${icon(iconName, 16)}</span>
        </div>
        <div>
          <div class="metric-value">${escapeHtml(formatNumber(value))}</div>
          <div class="metric-note">${escapeHtml(note)}</div>
        </div>
      </article>
    `;
  }

  async function loadOverview(requestId) {
    const data = await api(workspacePath("/overview"));
    if (requestId !== state.routeRequest) return;
    const view = root.querySelector("#view");
    const overview = data.overview || data;
    const counts = overview.counts || {};
    const usage = overview.usage || {};
    const audit = Array.isArray(overview.recent_audit) ? overview.recent_audit : [];
    const workspace = overview.workspace || currentWorkspace();

    view.innerHTML = `
      <div class="view-stack">
        <section class="metric-grid" aria-label="工作空间指标">
          ${metricCard({ label: "事件写入", value: usage.event_writes, note: "累计写入的共享事件", iconName: "activity" })}
          ${metricCard({ label: "上下文查询", value: usage.context_queries, note: "Agent 检索上下文的次数", iconName: "search" })}
          ${metricCard({ label: "活跃 Agent", value: counts.active_agents, note: `共 ${formatNumber(counts.agents)} 个已接入 Agent`, iconName: "bot" })}
          ${metricCard({ label: "记忆数量", value: counts.memories, note: "带证据的结构化工作记忆", iconName: "database" })}
        </section>
        <div class="overview-grid">
          <section class="panel">
            <div class="panel-header">
              <div><h2>最近审计</h2><p>工作空间内的最新关键操作</p></div>
              <a class="button button-sm" href="#/audit">查看全部${icon("arrowRight", 14)}</a>
            </div>
            ${
              audit.length
                ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>操作</th><th>资源</th><th>操作者</th><th>时间</th></tr></thead><tbody>${audit
                    .map(
                      (log) => `
                        <tr>
                          <td class="table-primary">${escapeHtml(actionLabel(log.action))}</td>
                          <td>${escapeHtml(resourceLabel(log.resource_type))}<span class="table-secondary mono">${escapeHtml(shortId(log.resource_id))}</span></td>
                          <td>${escapeHtml(log.actor_label || "系统")}</td>
                          <td class="text-muted">${escapeHtml(formatDate(log.created_at))}</td>
                        </tr>
                      `,
                    )
                    .join("")}</tbody></table></div>`
                : emptyState("audit", "暂无审计记录", "工作流、Agent 或密钥发生变化后，记录会显示在这里。")
            }
          </section>
          <div class="view-stack">
            <section class="panel">
              <div class="panel-header"><div><h2>产品边界</h2><p>Fabulabot 专注于项目交接</p></div></div>
              <div class="panel-body">
                <ul class="boundary-list">
                  <li>${icon("checkCircle", 15)} 共享跨 Agent 的项目 State 与关键事件。</li>
                  <li>${icon("checkCircle", 15)} 保存带 Evidence 的结构化 Memory。</li>
                  <li>${icon("xCircle", 15)} 不做全量聊天同步或原始会话归档。</li>
                  <li>${icon("xCircle", 15)} 不替代 Agent 自身的推理与执行环境。</li>
                </ul>
              </div>
            </section>
            <section class="panel">
              <div class="panel-header"><div><h2>快速开始</h2><p>三步完成第一次跨 Agent 交接</p></div></div>
              <div class="panel-body">
                <div class="quick-grid">
                  <div class="quick-card"><span class="quick-number">01</span><div><strong>创建工作流</strong><p>为项目建立共享状态与事件时间线。</p></div></div>
                  <div class="quick-card"><span class="quick-number">02</span><div><strong>接入 Agent</strong><p>配置平台来源与读写权限。</p></div></div>
                  <div class="quick-card"><span class="quick-number">03</span><div><strong>写入事件与记忆</strong><p>通过 state_ops 更新状态，并附上证据。</p></div></div>
                </div>
                <div class="form-actions">
                  <a class="button" href="#/integration">查看接入指南</a>
                  <a class="button button-primary" href="#/workflows">进入工作流${icon("arrowRight", 14)}</a>
                </div>
              </div>
            </section>
          </div>
        </div>
        <section class="panel">
          <div class="panel-body">
            <div class="code-toolbar">
              <span>当前 Workspace：${escapeHtml(workspace?.name || currentWorkspace()?.name || "—")}</span>
              <span class="badge badge-accent">${escapeHtml(roleLabel(data.role || currentWorkspace()?.role))}</span>
            </div>
            <p class="text-muted" style="margin:0;font-size:12px;">所有状态更新都通过事件完成，并保留版本与审计记录。Memory 用于承接跨 Agent 的关键结论，必须关联 Evidence。</p>
          </div>
        </section>
      </div>
    `;
  }

  function emptyState(iconName, title, description, action = "") {
    return `
      <div class="empty-state">
        <div>
          <span class="empty-state-icon">${icon(iconName, 22)}</span>
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml(description)}</p>
          ${action}
        </div>
      </div>
    `;
  }

  function shortId(value) {
    const text = String(value || "");
    return text.length > 18 ? `${text.slice(0, 8)}…${text.slice(-6)}` : text || "—";
  }

  function actionLabel(action) {
    const labels = {
      "workspace.created": "创建 Workspace",
      "workflow.created": "创建工作流",
      "workflow.event_appended": "写入工作流事件",
      "agent.created": "创建 Agent",
      "agent.updated": "更新 Agent",
      "api_key.created": "创建 API Key",
      "api_key.revoked": "撤销 API Key",
      "member.created": "添加成员",
      "member.updated": "更新成员角色",
      "member.deleted": "移除成员",
      "context.searched": "检索上下文",
      "auth.login": "登录",
      "memory.created": "写入 Memory",
    };
    return labels[action] || action || "未知操作";
  }

  function resourceLabel(resourceType) {
    const labels = {
      workspace: "Workspace",
      workflow: "工作流",
      event: "事件",
      agent: "Agent",
      api_key: "API Key",
      member: "成员",
      memory: "Memory",
      profile: "用户资料",
      query_log: "查询记录",
    };
    return labels[resourceType] || resourceType || "资源";
  }

  async function loadWorkflows(requestId) {
    const [workflowResult, agentResult] = await Promise.all([
      api(workspacePath("/workflows")),
      api(workspacePath("/agents")).catch(() => ({ agents: [] })),
    ]);
    if (requestId !== state.routeRequest) return;
    const workflows = Array.isArray(workflowResult.workflows) ? workflowResult.workflows : Array.isArray(workflowResult) ? workflowResult : [];
    state.agents = Array.isArray(agentResult.agents) ? agentResult.agents : [];
    if (!workflows.some((workflow) => workflow.id === state.workflowId)) {
      state.workflowId = workflows[0]?.id || "";
    }
    state.searchResult = null;
    renderWorkflowsShell(workflows);
    if (state.workflowId) await loadWorkflowDetail(state.workflowId);
  }

  function renderWorkflowsShell(workflows) {
    const view = root.querySelector("#view");
    view.innerHTML = `
      <div class="workflow-layout">
        <section class="panel workflow-list-panel">
          <div class="panel-header">
            <div><h2>工作流</h2><p>${formatNumber(workflows.length)} 个共享项目</p></div>
            <button class="button button-sm button-primary" type="button" data-new-workflow>${icon("plus", 14)} 新建</button>
          </div>
          ${
            workflows.length
              ? `<div class="workflow-list">${workflows
                  .map(
                    (workflow) => `
                      <button class="workflow-item ${workflow.id === state.workflowId ? "active" : ""}" type="button" data-workflow-id="${escapeHtml(workflow.id)}">
                        <span class="workflow-item-title"><span>${escapeHtml(workflow.title || workflow.external_workflow_id || "未命名工作流")}</span>${statusBadge(workflow.status)}</span>
                        <span class="workflow-item-meta"><span>${escapeHtml(workflow.workflow_type || "未分类")}</span><span>v${escapeHtml(workflow.state_version ?? 0)}</span></span>
                      </button>
                    `,
                  )
                  .join("")}</div>`
              : emptyState("workflow", "还没有工作流", "创建第一个工作流，开始记录跨 Agent 的项目交接。", '<button class="button button-primary" type="button" data-new-workflow>创建工作流</button>')
          }
        </section>
        <section id="workflowDetail" class="workflow-detail" aria-live="polite"></section>
      </div>
    `;
    view.querySelectorAll("[data-new-workflow]").forEach((button) => button.addEventListener("click", openWorkflowModal));
    view.querySelectorAll("[data-workflow-id]").forEach((button) => {
      button.addEventListener("click", () => {
        state.workflowId = button.dataset.workflowId;
        state.searchResult = null;
        view.querySelectorAll("[data-workflow-id]").forEach((item) => item.classList.toggle("active", item === button));
        loadWorkflowDetail(state.workflowId);
      });
    });
  }

  function openWorkflowModal() {
    openModal({
      title: "新建共享工作流",
      description: "为一次项目交接建立独立的状态、事件与记忆空间。",
      wide: true,
      body: `
        <form class="modal-form" id="workflow-form">
          <div class="form-grid">
            <div class="form-group">
              <label for="workflow-title">工作流标题</label>
              <input class="input" id="workflow-title" name="title" type="text" placeholder="例如：官网改版项目交接" maxlength="160" required />
            </div>
            <div class="form-group">
              <label for="workflow-external-id">外部工作流 ID</label>
              <input class="input" id="workflow-external-id" name="external_workflow_id" type="text" placeholder="例如：project-nebula-lite" maxlength="160" required />
            </div>
            <div class="form-group">
              <label for="workflow-type">工作流类型</label>
              <input class="input" id="workflow-type" name="workflow_type" type="text" placeholder="例如：项目交接" list="workflow-type-options" maxlength="80" required />
              <datalist id="workflow-type-options"><option value="项目交接"><option value="客户支持"><option value="研发协作"><option value="销售跟进"></datalist>
            </div>
            <div class="form-group">
              <label for="workflow-subject">主体标识</label>
              <input class="input" id="workflow-subject" name="subject_key" type="text" placeholder="例如：project:fabulabot" maxlength="160" required />
            </div>
            <div class="form-group full-width">
              <label for="workflow-initial-state">初始 State（JSON）</label>
              <textarea class="textarea" id="workflow-initial-state" name="initial_state" placeholder='{"status":"pending"}' spellcheck="false">{}</textarea>
            </div>
          </div>
        </form>
      `,
      footer: `
        <button class="button" type="button" data-modal-close>取消</button>
        <button class="button button-primary" type="submit" form="workflow-form">创建工作流</button>
      `,
      onMount: (modal) => {
        const form = modal.querySelector("#workflow-form");
        const button = modal.querySelector('button[type="submit"]');
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          let initialState;
          try {
            initialState = JSON.parse(form.elements.initial_state.value || "{}");
          } catch (error) {
            toast("初始 State 必须是合法 JSON。", "error");
            return;
          }
          if (!initialState || typeof initialState !== "object" || Array.isArray(initialState)) {
            toast("初始 State 必须是一个 JSON 对象。", "error");
            return;
          }
          const payload = {
            external_workflow_id: form.elements.external_workflow_id.value.trim(),
            title: form.elements.title.value.trim(),
            workflow_type: form.elements.workflow_type.value.trim(),
            subject_key: form.elements.subject_key.value.trim(),
            initial_state: initialState,
          };
          if (!payload.external_workflow_id || !payload.title || !payload.workflow_type || !payload.subject_key) {
            toast("请完整填写工作流信息。", "error");
            return;
          }
          setButtonBusy(button, true, "正在创建");
          try {
            const result = await api(workspacePath("/workflows"), { method: "POST", body: payload });
            state.workflowId = result.workflow.id;
            closeModal();
            toast("工作流已创建。", "success");
            await renderRoute();
          } catch (error) {
            toast(error.message || "创建工作流失败，请稍后重试。", "error");
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  async function loadWorkflowDetail(workflowId) {
    const requestId = ++state.workflowRequest;
    const container = root.querySelector("#workflowDetail");
    if (!container) return;
    container.innerHTML = `<div class="view-loading"><div class="spinner" aria-label="加载中"></div><span>正在加载工作流详情</span></div>`;
    try {
      const data = await api(workspacePath(`/workflows/${encodeURIComponent(workflowId)}`));
      if (requestId !== state.workflowRequest || !root.querySelector("#workflowDetail")) return;
      renderWorkflowDetail(data);
    } catch (error) {
      if (requestId !== state.workflowRequest) return;
      container.innerHTML = `
        <section class="panel">${emptyState("warning", "工作流加载失败", error.message || "请稍后重试。", '<button class="button" type="button" data-retry-workflow>重试</button>')}</section>
      `;
      container.querySelector("[data-retry-workflow]").addEventListener("click", () => loadWorkflowDetail(workflowId));
    }
  }

  function renderWorkflowDetail(data) {
    const container = root.querySelector("#workflowDetail");
    const workflow = data.workflow || {};
    const events = Array.isArray(data.events) ? data.events : [];
    const memories = Array.isArray(data.memories) ? data.memories : [];
    container.innerHTML = `
      <section class="detail-heading">
        <div>
          <h2>${escapeHtml(workflow.title || "未命名工作流")}</h2>
          <p class="mono">${escapeHtml(workflow.external_workflow_id || "—")} · ${escapeHtml(workflow.subject_key || "—")}</p>
        </div>
        <div class="detail-badges">
          ${statusBadge(workflow.status)}
          <span class="badge badge-accent">State v${escapeHtml(workflow.state_version ?? 0)}</span>
          <span class="badge">${escapeHtml(workflow.workflow_type || "未分类")}</span>
        </div>
      </section>
      <div class="detail-grid">
        <section class="panel">
          <div class="panel-header"><div><h2>当前 State</h2><p>只能通过事件中的 state_ops 更新</p></div></div>
          <div class="panel-body">
            <div class="state-meta">
              <div class="state-meta-item"><span>状态版本</span><strong>v${escapeHtml(workflow.state_version ?? 0)}</strong></div>
              <div class="state-meta-item"><span>事件数量</span><strong>${formatNumber(events.length)}</strong></div>
              <div class="state-meta-item"><span>最近更新</span><strong>${escapeHtml(formatDate(workflow.updated_at))}</strong></div>
            </div>
            <pre class="json-view">${escapeHtml(prettyJson(workflow.current_state ?? workflow.initial_state ?? {}))}</pre>
          </div>
        </section>
        <section class="panel">
          <div class="panel-header"><div><h2>Memory / Evidence</h2><p>跨 Agent 承接的结构化结论与来源</p></div><span class="badge">${formatNumber(memories.length)}</span></div>
          <div class="panel-body">${renderMemoryCards(memories)}</div>
        </section>
      </div>
      <section class="panel">
        <div class="panel-header"><div><h2>事件时间线</h2><p>按发生顺序记录项目交接过程</p></div><span class="badge">${formatNumber(events.length)}</span></div>
        <div class="panel-body">${renderEventTimeline(events)}</div>
      </section>
      <section class="form-panel">
        <div class="form-panel-header">
          <div><h3>写入事件</h3><p>追加事件、更新 State，并可同时写入一条带证据的 Memory。</p></div>
          ${icon("bolt", 18)}
        </div>
        <form id="event-form">
          <div class="form-grid">
            <div class="form-group">
              <label for="event-type">事件类型</label>
              <input class="input" id="event-type" name="event_type" type="text" placeholder="例如：handoff.completed" required />
            </div>
            <div class="form-group">
              <label for="event-actor">Agent</label>
              <input class="input" id="event-actor" name="actor_name" type="text" placeholder="选择或输入 Agent 名称" list="agent-options" required />
              <datalist id="agent-options">${state.agents.map((agent) => `<option value="${escapeHtml(agent.name)}"></option>`).join("")}</datalist>
            </div>
            <div class="form-group">
              <label for="event-platform">平台</label>
              ${platformSelect("QwenWork", "event-platform")}
            </div>
            <div class="form-group">
              <label for="event-summary">摘要</label>
              <input class="input" id="event-summary" name="summary" type="text" placeholder="简要说明本次推进或交接结果" required />
            </div>
            <div class="form-group full-width">
              <div class="code-toolbar"><span class="field-label">State 操作</span><button class="button button-sm" type="button" data-add-state-op>${icon("plus", 13)} 添加操作</button></div>
              <div class="state-ops" id="state-ops"></div>
              <p class="text-muted" style="margin:7px 0 0;font-size:10px;">路径使用点分格式，例如 handoff.status；set 的值必须是合法 JSON。</p>
            </div>
          </div>
          <details class="optional-memory">
            <summary>附加 Memory（可选）</summary>
            <div class="form-grid">
              <div class="form-group">
                <label for="memory-key">属性键</label>
                <input class="input" id="memory-key" name="attribute_key" type="text" placeholder="例如：decision" />
              </div>
              <div class="form-group">
                <label for="memory-value">记忆内容</label>
                <input class="input" id="memory-value" name="value_text" type="text" placeholder="需要跨 Agent 承接的结论" />
              </div>
              <div class="form-group full-width">
                <label for="memory-evidence">证据摘录</label>
                <textarea class="textarea" id="memory-evidence" name="evidence_excerpt" placeholder="Memory 必须包含可核验的证据摘录"></textarea>
              </div>
            </div>
          </details>
          <div class="form-actions">
            <button class="button button-primary" type="submit">${icon("plus", 15)} 写入事件</button>
          </div>
        </form>
      </section>
      <section class="form-panel">
        <div class="form-panel-header">
          <div><h3>上下文检索</h3><p>按问题检索当前工作流的 State、Memory 与相关事件。</p></div>
          ${icon("search", 18)}
        </div>
        <form id="search-form">
          <div class="form-group">
            <label for="context-query">检索内容</label>
            <input class="input" id="context-query" name="query" type="text" placeholder="例如：当前交接状态和关键决策是什么？" required />
          </div>
          <div class="form-actions"><button class="button" type="submit">${icon("search", 15)} 检索上下文</button></div>
        </form>
        <div id="search-result">${state.searchResult ? renderSearchResult(state.searchResult) : ""}</div>
      </section>
    `;

    const stateOps = container.querySelector("#state-ops");
    addStateOpRow(stateOps, { op: "set", path: "", value: "" });
    container.querySelector("[data-add-state-op]").addEventListener("click", () => addStateOpRow(stateOps, { op: "set", path: "", value: "" }));
    container.querySelector("#event-form").addEventListener("submit", (event) => handleEventSubmit(event, workflow.id));
    container.querySelector("#search-form").addEventListener("submit", (event) => handleContextSearch(event, workflow.id));
  }

  function platformSelect(selected = "QwenWork", id = "platform", name = "platform") {
    const options = [...new Set([...platformOptions, selected].filter(Boolean))];
    return `
      <select class="select" id="${escapeHtml(id)}" name="${escapeHtml(name)}">
        ${options.map((platform) => `<option value="${escapeHtml(platform)}" ${platform === selected ? "selected" : ""}>${escapeHtml(platform)}</option>`).join("")}
      </select>
    `;
  }

  function addStateOpRow(container, operation = {}) {
    const row = document.createElement("div");
    row.className = "state-op-row";
    row.innerHTML = `
      <select class="select" aria-label="State 操作类型">
        <option value="set" ${operation.op === "set" ? "selected" : ""}>set</option>
        <option value="unset" ${operation.op === "unset" ? "selected" : ""}>unset</option>
      </select>
      <input class="input" type="text" aria-label="State 路径" placeholder="status" value="${escapeHtml(Array.isArray(operation.path) ? operation.path.join(".") : operation.path || "")}" />
      <textarea class="textarea state-op-value" aria-label="State 值 JSON" placeholder='"done"' ${operation.op === "unset" ? "disabled" : ""}>${escapeHtml(operation.value === undefined ? "" : typeof operation.value === "string" ? operation.value : JSON.stringify(operation.value))}</textarea>
      <button class="icon-button state-op-remove" type="button" aria-label="删除此操作" title="删除此操作">${icon("trash", 15)}</button>
    `;
    const select = row.querySelector("select");
    const value = row.querySelector(".state-op-value");
    const syncValueState = () => {
      value.disabled = select.value === "unset";
      value.required = select.value === "set";
      value.placeholder = select.value === "unset" ? "无需值" : '"done"';
    };
    select.addEventListener("change", syncValueState);
    row.querySelector(".state-op-remove").addEventListener("click", () => {
      const rows = container.querySelectorAll(".state-op-row");
      if (rows.length === 1) {
        row.querySelector("select").value = "set";
        row.querySelector('input[type="text"]').value = "";
        value.value = "";
        syncValueState();
      } else {
        row.remove();
      }
    });
    container.appendChild(row);
    syncValueState();
  }

  function parsePath(value, index) {
    const path = String(value || "")
      .split(".")
      .map((part) => part.trim())
      .filter(Boolean);
    if (!path.length) throw new Error(`第 ${index + 1} 条 State 操作缺少路径。`);
    return path;
  }

  function collectStateOps(container) {
    return Array.from(container.querySelectorAll(".state-op-row")).map((row, index) => {
      const op = row.querySelector("select").value;
      const path = parsePath(row.querySelector('input[type="text"]').value, index);
      if (op === "unset") return { op, path };
      const rawValue = row.querySelector(".state-op-value").value.trim();
      if (!rawValue) throw new Error(`第 ${index + 1} 条 set 操作缺少 JSON 值。`);
      try {
        return { op, path, value: JSON.parse(rawValue) };
      } catch (error) {
        throw new Error(`第 ${index + 1} 条 set 操作的值不是合法 JSON。`);
      }
    });
  }

  async function handleEventSubmit(event, workflowId) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    let stateOps;
    try {
      stateOps = collectStateOps(form.querySelector("#state-ops"));
    } catch (error) {
      toast(error.message, "error");
      return;
    }
    const memoryKey = form.elements.attribute_key.value.trim();
    const memoryValue = form.elements.value_text.value.trim();
    const memoryEvidence = form.elements.evidence_excerpt.value.trim();
    if ((memoryKey || memoryValue || memoryEvidence) && (!memoryKey || !memoryValue || !memoryEvidence)) {
      toast("写入 Memory 时，属性键、内容和证据摘录都必须填写。", "error");
      return;
    }
    const payload = {
      event_type: form.elements.event_type.value.trim(),
      actor_name: form.elements.actor_name.value.trim(),
      platform: form.elements.platform.value,
      summary: form.elements.summary.value.trim(),
      state_ops: stateOps,
    };
    if (!payload.event_type || !payload.actor_name || !payload.summary) {
      toast("请完整填写事件类型、Agent 和摘要。", "error");
      return;
    }
    if (memoryKey) {
      payload.memory = {
        attribute_key: memoryKey,
        value_text: memoryValue,
        evidence_excerpt: memoryEvidence,
      };
    }
    setButtonBusy(button, true, "正在写入");
    try {
      await api(workspacePath(`/workflows/${encodeURIComponent(workflowId)}/events`), { method: "POST", body: payload });
      state.searchResult = null;
      toast("事件已写入，State 版本已更新。", "success");
      await loadWorkflowDetail(workflowId);
    } catch (error) {
      toast(error.message || "写入事件失败，请稍后重试。", "error");
      setButtonBusy(button, false);
    }
  }

  async function handleContextSearch(event, workflowId) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const query = form.elements.query.value.trim();
    if (!query) {
      toast("请输入检索内容。", "error");
      return;
    }
    setButtonBusy(button, true, "正在检索");
    try {
      const result = await api(workspacePath(`/workflows/${encodeURIComponent(workflowId)}/search`), {
        method: "POST",
        body: { query },
      });
      state.searchResult = result;
      const resultContainer = root.querySelector("#search-result");
      if (resultContainer) resultContainer.innerHTML = renderSearchResult(result);
      toast("上下文检索完成。", "success");
    } catch (error) {
      toast(error.message || "检索失败，请稍后重试。", "error");
    } finally {
      setButtonBusy(button, false);
    }
  }

  function renderSearchResult(result) {
    const memories = Array.isArray(result.memories) ? result.memories : [];
    const events = Array.isArray(result.events) ? result.events : [];
    return `
      <section class="search-result" aria-label="上下文检索结果">
        <div class="search-meta">
          <span class="badge badge-accent">State v${escapeHtml(result.state_version ?? 0)}</span>
          <span class="badge">延迟 ${escapeHtml(result.latency_ms ?? "—")} ms</span>
          <span class="badge mono">query_log_id: ${escapeHtml(result.query_log_id || "—")}</span>
        </div>
        <div class="result-grid">
          <section class="panel">
            <div class="panel-header"><div><h3>State</h3><p>检索时的状态快照</p></div></div>
            <div class="panel-body"><pre class="json-view">${escapeHtml(prettyJson(result.state ?? {}))}</pre></div>
          </section>
          <section class="panel">
            <div class="panel-header"><div><h3>Memory</h3><p>相关证据记忆</p></div><span class="badge">${formatNumber(memories.length)}</span></div>
            <div class="panel-body">${renderMemoryCards(memories)}</div>
          </section>
        </div>
        <section class="panel">
          <div class="panel-header"><div><h3>Events</h3><p>与检索内容相关的事件</p></div><span class="badge">${formatNumber(events.length)}</span></div>
          <div class="panel-body">${renderEventTimeline(events)}</div>
        </section>
      </section>
    `;
  }

  function memoryStatusLabel(status) {
    const labels = { active: "有效", superseded: "已替代", archived: "已归档", revoked: "已失效" };
    return labels[status] || status || "有效";
  }

  function renderMemoryCards(memories) {
    if (!memories.length) {
      return `<div class="empty-state" style="min-height:130px;padding:18px;"><div><h3>暂无 Memory</h3><p>写入带证据的记忆后，会显示在这里。</p></div></div>`;
    }
    return `
      <div class="memory-grid">
        ${memories
          .map(
            (memory) => `
              <article class="memory-card">
                <div class="memory-card-header">
                  <div><h4>${escapeHtml(memory.attribute_key || "未命名属性")}</h4><span class="memory-type">${escapeHtml(memory.memory_type || "memory")} · ${escapeHtml(memory.subject_key || "—")}</span></div>
                  <span class="badge ${memory.status === "active" ? "badge-success" : ""}">${escapeHtml(memoryStatusLabel(memory.status))}</span>
                </div>
                <p class="memory-value">${escapeHtml(memory.value_text || "—")}</p>
                ${
                  Array.isArray(memory.evidence) && memory.evidence.length
                    ? `<div class="evidence-list">${memory.evidence
                        .map(
                          (evidence) => `
                            <div class="evidence-item"><strong>${escapeHtml(shortId(evidence.event_id))}</strong> · ${escapeHtml(evidence.excerpt || "无摘录")}</div>
                          `,
                        )
                        .join("")}</div>`
                    : '<div class="evidence-item">暂无 Evidence</div>'
                }
              </article>
            `,
          )
          .join("")}
      </div>
    `;
  }

  function renderEventTimeline(events) {
    if (!events.length) {
      return `<div class="empty-state" style="min-height:130px;padding:18px;"><div><h3>暂无事件</h3><p>写入第一条事件后，时间线会显示在这里。</p></div></div>`;
    }
    return `
      <div class="timeline">
        ${events
          .map((event) => {
            const operations = Array.isArray(event.state_ops) ? event.state_ops : [];
            return `
              <article class="timeline-item">
                <span class="timeline-dot" aria-hidden="true"></span>
                <div class="timeline-content">
                  <div class="timeline-header"><strong>${escapeHtml(event.event_type || "event")}</strong><time>${escapeHtml(formatDate(event.occurred_at || event.created_at))}</time></div>
                  <div class="timeline-actor">${escapeHtml(event.actor || "未知 Agent")}${event.platform ? ` · ${escapeHtml(event.platform)}` : ""}</div>
                  <p class="timeline-summary">${escapeHtml(event.content || event.summary || "—")}</p>
                  ${
                    operations.length
                      ? `<div class="timeline-ops">${operations
                          .map((operation) => {
                            const path = Array.isArray(operation.path) ? operation.path.join(".") : operation.path || "";
                            const value = operation.op === "set" ? ` = ${prettyJson(operation.value)}` : "";
                            return `<span class="op-chip">${escapeHtml(operation.op)} ${escapeHtml(path)}${escapeHtml(value)}</span>`;
                          })
                          .join("")}</div>`
                      : ""
                  }
                </div>
              </article>
            `;
          })
          .join("")}
      </div>
    `;
  }

  async function loadAgents(requestId) {
    const result = await api(workspacePath("/agents"));
    if (requestId !== state.routeRequest) return;
    const agents = Array.isArray(result.agents) ? result.agents : Array.isArray(result) ? result : [];
    state.agents = agents;
    const view = root.querySelector("#view");
    view.innerHTML = `
      <div class="view-stack">
        <div class="section-header">
          <div><h2>已接入 Agent</h2><p>共 ${formatNumber(agents.length)} 个 Agent，活跃 ${formatNumber(agents.filter((agent) => agent.status === "active").length)} 个。</p></div>
          <button class="button button-primary" type="button" data-new-agent>${icon("plus", 15)} 新建 Agent</button>
        </div>
        ${
          agents.length
            ? `<section class="agent-grid">${agents.map((agent) => renderAgentCard(agent)).join("")}</section>`
            : `<section class="panel">${emptyState("bot", "还没有 Agent", "创建 Agent 后，可在工作流事件中标记来源平台并控制读写权限。", '<button class="button button-primary" type="button" data-new-agent>创建 Agent</button>')}</section>`
        }
      </div>
    `;
    view.querySelectorAll("[data-new-agent]").forEach((button) => button.addEventListener("click", () => openAgentModal()));
    view.querySelectorAll("[data-edit-agent]").forEach((button) => {
      button.addEventListener("click", () => openAgentModal(agents.find((agent) => agent.id === button.dataset.editAgent)));
    });
  }

  function renderAgentCard(agent) {
    return `
      <article class="agent-card">
        <div class="agent-card-header">
          <div class="agent-identity">
            <span class="agent-avatar">${escapeHtml(initials(agent.name))}</span>
            <div><strong>${escapeHtml(agent.name || "未命名 Agent")}</strong><span>${escapeHtml(agent.platform || "自定义")}</span></div>
          </div>
          ${statusBadge(agent.status)}
        </div>
        <div class="agent-properties">
          <div class="agent-property"><span>读写权限</span><strong>${agent.permission === "read_write" ? "读写" : "只读"}</strong></div>
          <div class="agent-property"><span>创建时间</span><strong>${escapeHtml(formatDate(agent.created_at, false))}</strong></div>
        </div>
        <div class="agent-card-footer">
          <span class="text-muted mono">${escapeHtml(shortId(agent.id))}</span>
          <button class="button button-sm" type="button" data-edit-agent="${escapeHtml(agent.id)}">${icon("edit", 13)} 编辑</button>
        </div>
      </article>
    `;
  }

  function openAgentModal(agent = null) {
    const isEdit = Boolean(agent);
    const selectedPlatform = agent?.platform || "QwenWork";
    const isCustom = !platformOptions.includes(selectedPlatform) || selectedPlatform === "自定义";
    openModal({
      title: isEdit ? "编辑 Agent" : "新建 Agent",
      description: "配置 Agent 的来源平台、读写权限与运行状态。",
      body: `
        <form class="modal-form" id="agent-form">
          <div class="form-group">
            <label for="agent-name">Agent 名称</label>
            <input class="input" id="agent-name" name="name" type="text" placeholder="例如：项目交接助手" value="${escapeHtml(agent?.name || "")}" maxlength="120" required />
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label for="agent-platform">平台来源</label>
              ${platformSelect(isCustom ? "自定义" : selectedPlatform, "agent-platform")}
            </div>
            <div class="form-group">
              <label for="agent-permission">读写权限</label>
              <select class="select" id="agent-permission" name="permission">
                <option value="read" ${agent?.permission === "read" ? "selected" : ""}>只读</option>
                <option value="read_write" ${agent?.permission !== "read" ? "selected" : ""}>读写</option>
              </select>
            </div>
            <div class="form-group full-width" id="custom-platform-group" ${isCustom ? "" : "hidden"}>
              <label for="agent-custom-platform">自定义平台名称</label>
              <input class="input" id="agent-custom-platform" name="custom_platform" type="text" placeholder="例如：内部 Agent 平台" value="${escapeHtml(isCustom && selectedPlatform !== "自定义" ? selectedPlatform : "")}" />
            </div>
            <div class="form-group full-width">
              <label for="agent-status">状态</label>
              <select class="select" id="agent-status" name="status">
                <option value="active" ${agent?.status !== "paused" ? "selected" : ""}>活跃</option>
                <option value="paused" ${agent?.status === "paused" ? "selected" : ""}>暂停</option>
              </select>
            </div>
          </div>
        </form>
      `,
      footer: `
        <button class="button" type="button" data-modal-close>取消</button>
        <button class="button button-primary" type="submit" form="agent-form">${isEdit ? "保存修改" : "创建 Agent"}</button>
      `,
      onMount: (modal) => {
        const form = modal.querySelector("#agent-form");
        const button = modal.querySelector('button[type="submit"]');
        const platform = form.elements.platform;
        const customGroup = form.querySelector("#custom-platform-group");
        const customInput = form.elements.custom_platform;
        const syncPlatform = () => {
          const custom = platform.value === "自定义";
          customGroup.hidden = !custom;
          customInput.required = custom;
          if (custom) customInput.focus();
        };
        platform.addEventListener("change", syncPlatform);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const platformValue = platform.value === "自定义" ? customInput.value.trim() : platform.value;
          if (!platformValue) {
            toast("请输入自定义平台名称。", "error");
            return;
          }
          const payload = {
            name: form.elements.name.value.trim(),
            platform: platformValue,
            permission: form.elements.permission.value,
            status: form.elements.status.value,
          };
          if (!payload.name) {
            toast("请输入 Agent 名称。", "error");
            return;
          }
          setButtonBusy(button, true, "正在保存");
          try {
            const path = isEdit ? workspacePath(`/agents/${encodeURIComponent(agent.id)}`) : workspacePath("/agents");
            await api(path, { method: isEdit ? "PATCH" : "POST", body: payload });
            closeModal();
            toast(isEdit ? "Agent 已更新。" : "Agent 已创建。", "success");
            await renderRoute();
          } catch (error) {
            toast(error.message || "保存 Agent 失败，请稍后重试。", "error");
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  async function loadKeys(requestId) {
    const result = await api(workspacePath("/keys"));
    if (requestId !== state.routeRequest) return;
    const keys = Array.isArray(result.keys) ? result.keys : Array.isArray(result.api_keys) ? result.api_keys : [];
    const view = root.querySelector("#view");
    view.innerHTML = `
      <div class="view-stack">
        <div class="section-header">
          <div><h2>访问密钥</h2><p>API Key 仅在下一次创建时完整显示一次。</p></div>
          <button class="button button-primary" type="button" data-new-key>${icon("plus", 15)} 创建 API Key</button>
        </div>
        ${
          keys.length
            ? `<section class="key-list">${keys.map((key) => renderKeyCard(key)).join("")}</section>`
            : `<section class="panel">${emptyState("key", "还没有 API Key", "创建密钥后，Agent 可通过 API 或 MCP 写入事件并检索上下文。", '<button class="button button-primary" type="button" data-new-key>创建 API Key</button>')}</section>`
        }
      </div>
    `;
    view.querySelectorAll("[data-new-key]").forEach((button) => button.addEventListener("click", openKeyModal));
    view.querySelectorAll("[data-revoke-key]").forEach((button) => {
      button.addEventListener("click", () => revokeKey(keys.find((key) => key.id === button.dataset.revokeKey)));
    });
  }

  function renderKeyCard(key) {
    const revoked = Boolean(key.revoked_at);
    const scopes = Array.isArray(key.scopes) ? key.scopes : [];
    return `
      <article class="key-card">
        <div class="key-main">
          <div class="key-title-row"><strong>${escapeHtml(key.name || "未命名密钥")}</strong>${revoked ? '<span class="badge badge-danger">已撤销</span>' : '<span class="badge badge-success">使用中</span>'}</div>
          <code class="key-prefix">${escapeHtml(key.key_prefix || "—")}</code>
          <div class="scope-list">${scopes.length ? scopes.map((scope) => `<span class="scope-chip">${escapeHtml(scope)}</span>`).join("") : '<span class="text-muted">无权限范围</span>'}</div>
          <span class="text-muted" style="font-size:10px;">创建于 ${escapeHtml(formatDate(key.created_at))}${revoked ? ` · 撤销于 ${escapeHtml(formatDate(key.revoked_at))}` : ""}</span>
        </div>
        <button class="button button-sm ${revoked ? "" : "button-danger"}" type="button" data-revoke-key="${escapeHtml(key.id)}" ${revoked ? "disabled" : ""}>${revoked ? "已撤销" : "撤销密钥"}</button>
      </article>
    `;
  }

  function openKeyModal() {
    openModal({
      title: "创建 API Key",
      description: "为 Agent 选择最小必要的权限范围。",
      body: `
        <form class="modal-form" id="key-form">
          <div class="form-group">
            <label for="key-name">密钥名称</label>
            <input class="input" id="key-name" name="name" type="text" placeholder="例如：QwenWork 交接 Agent" maxlength="120" required />
          </div>
          <div class="form-group">
            <span class="field-label">权限范围</span>
            <div class="checkbox-grid">
              ${scopeOptions
                .map(
                  (scope, index) => `
                    <label class="checkbox-row">
                      <input type="checkbox" name="scopes" value="${escapeHtml(scope.value)}" ${index < 2 ? "checked" : ""} />
                      <span><strong>${escapeHtml(scope.label)}</strong><span>${escapeHtml(scope.description)}</span></span>
                    </label>
                  `,
                )
                .join("")}
            </div>
          </div>
          <div class="secret-warning">${icon("warning", 16)} 完整密钥只在创建成功后显示一次，请立即复制并妥善保存。</div>
        </form>
      `,
      footer: `
        <button class="button" type="button" data-modal-close>取消</button>
        <button class="button button-primary" type="submit" form="key-form">创建密钥</button>
      `,
      onMount: (modal) => {
        const form = modal.querySelector("#key-form");
        const button = modal.querySelector('button[type="submit"]');
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const name = form.elements.name.value.trim();
          const scopes = Array.from(form.querySelectorAll('input[name="scopes"]:checked')).map((input) => input.value);
          if (!name) {
            toast("请输入密钥名称。", "error");
            return;
          }
          if (!scopes.length) {
            toast("请至少选择一个权限范围。", "error");
            return;
          }
          setButtonBusy(button, true, "正在创建");
          try {
            const result = await api(workspacePath("/keys"), { method: "POST", body: { name, scopes } });
            closeModal();
            try {
              await renderRoute();
            } catch (error) {
              toast("密钥已创建，但列表刷新失败。", "error");
            }
            openSecretKeyModal(result.plaintext_key, result.api_key);
          } catch (error) {
            toast(error.message || "创建密钥失败，请稍后重试。", "error");
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  function openSecretKeyModal(plaintextKey, key) {
    openModal({
      title: "API Key 已创建",
      description: "请立即复制并保存。关闭此窗口后无法再次查看完整密钥。",
      body: `
        <div class="secret-warning">${icon("warning", 16)} 完整 Key 仅显示这一次。不要将密钥提交到代码仓库或发送给无关人员。</div>
        <pre class="secret-key" id="plaintext-key"></pre>
        <p class="text-muted" style="margin:12px 0 0;font-size:11px;">密钥名称：${escapeHtml(key?.name || "—")}${key?.key_prefix ? ` · ${escapeHtml(key.key_prefix)}` : ""}</p>
      `,
      footer: `
        <button class="button" type="button" data-copy-secret>${icon("copy", 15)} 复制完整 Key</button>
        <button class="button button-primary" type="button" data-modal-close>我已保存</button>
      `,
      onMount: (modal) => {
        modal.querySelector("#plaintext-key").textContent = plaintextKey || "";
        modal.querySelector("[data-copy-secret]").addEventListener("click", async (event) => {
          const button = event.currentTarget;
          try {
            await copyText(plaintextKey || "");
            toast("API Key 已复制。", "success");
          } catch (error) {
            toast(error.message || "复制失败，请手动复制。", "error");
          } finally {
            setButtonBusy(button, false);
          }
        });
      },
    });
  }

  function revokeKey(key) {
    if (!key) return;
    confirmAction({
      title: "撤销 API Key",
      message: `撤销后，使用密钥「${key.name || key.key_prefix || "未命名密钥"}」的 Agent 将立即无法访问 API。此操作不可恢复。`,
      confirmText: "确认撤销",
      danger: true,
      onConfirm: async () => {
        await api(workspacePath(`/keys/${encodeURIComponent(key.id)}/revoke`), { method: "POST" });
        toast("API Key 已撤销。", "success");
        await renderRoute();
      },
    });
  }

  async function loadAudit(requestId) {
    const result = await api(`${workspacePath("/audit")}?limit=50`);
    if (requestId !== state.routeRequest) return;
    state.auditLogs = Array.isArray(result.logs) ? result.logs : [];
    const view = root.querySelector("#view");
    view.innerHTML = `
      <div class="view-stack">
        <div class="section-header">
          <div><h2>审计记录</h2><p>显示最近 ${formatNumber(state.auditLogs.length)} 条操作记录。</p></div>
        </div>
        <div class="audit-filters">
          <input class="input" id="audit-filter" type="search" placeholder="按操作名称筛选，例如：创建、撤销" value="${escapeHtml(state.auditFilter)}" aria-label="筛选操作" />
          <span class="text-muted" id="audit-filter-count">${formatNumber(state.auditLogs.length)} 条记录</span>
        </div>
        <section class="panel">
          ${
            state.auditLogs.length
              ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>操作</th><th>资源</th><th>操作者</th><th>时间</th><th>详情</th></tr></thead><tbody id="audit-rows"></tbody></table></div>`
              : emptyState("audit", "暂无审计记录", "工作空间内的关键操作会显示在这里。")
          }
        </section>
      </div>
    `;
    renderAuditRows();
    view.querySelector("#audit-filter").addEventListener("input", (event) => {
      state.auditFilter = event.target.value;
      renderAuditRows();
    });
  }

  function renderAuditRows() {
    const tbody = root.querySelector("#audit-rows");
    const count = root.querySelector("#audit-filter-count");
    if (!tbody) return;
    const keyword = state.auditFilter.trim().toLowerCase();
    const logs = state.auditLogs.filter((log) => {
      if (!keyword) return true;
      return [log.action, actionLabel(log.action), log.resource_type, resourceLabel(log.resource_type), log.actor_label]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });
    if (count) count.textContent = `${formatNumber(logs.length)} 条记录`;
    tbody.innerHTML = logs.length
      ? logs
          .map(
            (log) => `
              <tr>
                <td class="table-primary">${escapeHtml(actionLabel(log.action))}<span class="table-secondary mono">${escapeHtml(log.action || "—")}</span></td>
                <td>${escapeHtml(resourceLabel(log.resource_type))}<span class="table-secondary mono">${escapeHtml(shortId(log.resource_id))}</span></td>
                <td>${escapeHtml(log.actor_label || "系统")}</td>
                <td class="text-muted">${escapeHtml(formatDate(log.created_at))}</td>
                <td>
                  <details class="audit-details">
                    <summary>查看详情</summary>
                    <pre>${escapeHtml(prettyJson(log.metadata || {}))}</pre>
                  </details>
                </td>
              </tr>
            `,
          )
          .join("")
      : '<tr><td colspan="5"><div class="empty-state" style="min-height:150px;padding:20px;"><div><h3>没有匹配的记录</h3><p>请尝试其他操作关键词。</p></div></div></td></tr>';
  }

  async function loadUsage(requestId) {
    const result = await api(workspacePath("/usage"));
    if (requestId !== state.routeRequest) return;
    const usage = result.usage || {};
    const recent = Array.isArray(result.recent) ? result.recent : [];
    const view = root.querySelector("#view");
    view.innerHTML = `
      <div class="view-stack">
        <section class="metric-grid" aria-label="用量指标">
          ${metricCard({ label: "事件写入", value: usage.event_writes, note: "当前计费周期内的写入量", iconName: "activity" })}
          ${metricCard({ label: "上下文查询", value: usage.context_queries, note: "当前计费周期内的检索量", iconName: "search" })}
          ${metricCard({ label: "活跃 Agent", value: result.active_agents, note: "当前工作空间的活跃接入", iconName: "bot" })}
          ${metricCard({ label: "已存储记忆", value: result.stored_memories, note: "当前工作空间的 Memory 总量", iconName: "database" })}
        </section>
        <section class="panel">
          <div class="panel-header"><div><h2>最近用量记录</h2><p>按时间倒序展示最近的指标变化</p></div><span class="badge">${formatNumber(recent.length)} 条</span></div>
          ${
            recent.length
              ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>指标</th><th>数量</th><th>记录时间</th></tr></thead><tbody>${recent
                  .map(
                    (item) => `
                      <tr>
                        <td class="table-primary">${escapeHtml(metricLabel(item.metric))}<span class="table-secondary mono">${escapeHtml(item.metric || "—")}</span></td>
                        <td class="mono">${escapeHtml(formatNumber(item.quantity))}</td>
                        <td class="text-muted">${escapeHtml(formatDate(item.created_at))}</td>
                      </tr>
                    `,
                  )
                  .join("")}</tbody></table></div>`
              : emptyState("chart", "暂无用量记录", "产生事件写入或上下文查询后，记录会显示在这里。")
          }
        </section>
      </div>
    `;
  }

  function metricLabel(metric) {
    const labels = {
      event_writes: "事件写入",
      context_queries: "上下文查询",
      active_agents: "活跃 Agent",
      stored_memories: "已存储记忆",
    };
    return labels[metric] || metric || "未知指标";
  }

  function renderIntegration(requestId) {
    if (requestId !== undefined && requestId !== state.routeRequest) return;
    const view = root.querySelector("#view");
    const origin = location.origin;
    const workflowPathId = state.workflowId ? encodeURIComponent(state.workflowId) : "<workflow_id>";
    const curl = `curl -X POST "${origin}/api/v1/workspaces/${encodeURIComponent(state.workspaceId)}/workflows/${workflowPathId}/events" \\
  -H "X-API-Key: <你的 API Key>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "event_type": "handoff.completed",
    "actor_name": "QwenWork Agent",
    "platform": "QwenWork",
    "summary": "交接已完成，已完成评审并确认采用方案 B",
    "state_ops": [
      { "op": "set", "path": ["status"], "value": "done" }
    ],
    "memory": {
      "attribute_key": "decision",
      "value_text": "采用方案 B",
      "evidence_excerpt": "已完成评审并确认采用方案 B"
    }
  }'`;
    const mcpConfig = JSON.stringify(
      {
        mcpServers: {
          fabulabot: {
            url: `${origin}/api/mcp`,
            headers: {
              "X-API-Key": "<你的 API Key>",
            },
          },
        },
      },
      null,
      2,
    );

    view.innerHTML = `
      <div class="view-stack">
        <section class="panel">
          <div class="panel-header"><div><h2>接入方式</h2><p>使用 API Key 访问当前 Workspace 的工作流能力</p></div><span class="badge badge-accent">${escapeHtml(currentWorkspace()?.name || "—")}</span></div>
          <div class="panel-body">
            <ul class="integration-notes">
              <li>${icon("key", 15)} 在 API Key 页面创建密钥，并只授予必要权限。</li>
              <li>${icon("lock", 15)} 密钥仅完整显示一次，请保存在服务端或 Agent 的安全配置中。</li>
              <li>${icon("workflow", 15)} State 只能通过事件中的 state_ops 更新，不支持直接覆盖。</li>
              <li>${icon("database", 15)} Memory 必须提供 Evidence，以便跨 Agent 核验结论来源。</li>
            </ul>
          </div>
        </section>
        <div class="integration-grid">
          <section class="panel">
            <div class="panel-header"><div><h2>API cURL 示例</h2><p>写入一条交接完成事件，同时更新 State 与 Memory</p></div></div>
            <div class="panel-body">
              <div class="code-toolbar"><span>请求示例</span><button class="button button-sm" type="button" data-copy-target="curl-example">${icon("copy", 13)} 复制</button></div>
              <pre class="code-block" id="curl-example">${escapeHtml(curl)}</pre>
            </div>
          </section>
          <section class="panel">
            <div class="panel-header"><div><h2>MCP JSON 配置</h2><p>将以下配置加入支持 MCP 的 Agent 客户端</p></div></div>
            <div class="panel-body">
              <div class="code-toolbar"><span>客户端配置</span><button class="button button-sm" type="button" data-copy-target="mcp-example">${icon("copy", 13)} 复制</button></div>
              <pre class="code-block" id="mcp-example">${escapeHtml(mcpConfig)}</pre>
            </div>
          </section>
        </div>
        <section class="panel">
          <div class="panel-header"><div><h2>MCP 工具</h2><p>Agent 可通过以下工具参与共享工作流</p></div></div>
          <div class="panel-body">
            <div class="tool-list">
              <article class="tool-item"><code>nebula_append_event</code><p>追加项目事件，通过 state_ops 更新 State，并可同时写入带 Evidence 的 Memory。</p></article>
              <article class="tool-item"><code>nebula_search_context</code><p>检索当前工作流的状态、相关记忆与事件，用于跨 Agent 交接和继续任务。</p></article>
              <article class="tool-item"><code>nebula_get_state</code><p>读取工作流当前 State 与版本，确认最新项目进展。</p></article>
            </div>
          </div>
        </section>
      </div>
    `;
    view.querySelectorAll("[data-copy-target]").forEach((button) => {
      button.addEventListener("click", async () => {
        const target = view.querySelector(`#${button.dataset.copyTarget}`);
        try {
          await copyText(target?.textContent || "");
          toast("示例已复制。", "success");
        } catch (error) {
          toast(error.message || "复制失败，请手动复制。", "error");
        }
      });
    });
  }

  window.addEventListener("hashchange", () => {
    if (!state.profile) return;
    state.route = readRoute();
    state.searchResult = null;
    renderApp();
  });

  async function init() {
    try {
      await bootstrapSession();
    } catch (error) {
      state.profile = null;
      state.workspaces = [];
      renderAuth();
      if (error.message && !error.message.includes("登录")) toast(error.message, "error");
    }
  }

  init();
})();
