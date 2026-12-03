import { randomUUID } from "node:crypto";

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function applyStateOps(initialState, operations) {
  if (initialState === null || typeof initialState !== "object" || Array.isArray(initialState)) {
    throw new HttpError(400, "State 必须是 JSON 对象");
  }
  if (!Array.isArray(operations)) {
    throw new HttpError(400, "state_ops 必须是数组");
  }
  const state = structuredClone(initialState);
  for (const operation of operations) {
    if (!operation || !["set", "unset"].includes(operation.op)) {
      throw new HttpError(400, "state_ops 仅支持 set 与 unset");
    }
    if (!Array.isArray(operation.path) || operation.path.length === 0 || operation.path.some((part) => typeof part !== "string" || !part)) {
      throw new HttpError(400, "每个 state_ops 都需要非空字符串路径数组");
    }
    if (operation.path.some((part) => ["__proto__", "prototype", "constructor"].includes(part))) {
      throw new HttpError(400, "state_ops 路径包含禁止的保留字段");
    }
    if (operation.op === "set" && !Object.hasOwn(operation, "value")) {
      throw new HttpError(400, "set 操作必须提供 value");
    }
    let cursor = state;
    for (const segment of operation.path.slice(0, -1)) {
      if (!Object.hasOwn(cursor, segment) || cursor[segment] === null || typeof cursor[segment] !== "object" || Array.isArray(cursor[segment])) {
        if (operation.op === "unset") {
          cursor = null;
          break;
        }
        cursor[segment] = {};
      }
      cursor = cursor[segment];
    }
    if (cursor === null) continue;
    const key = operation.path.at(-1);
    if (operation.op === "set") cursor[key] = structuredClone(operation.value);
    else delete cursor[key];
  }
  return state;
}

export function contentText(content) {
  if (typeof content === "string") return content;
  if (!content || typeof content !== "object") return "";
  return [content.summary, content.details, content.body, content.text]
    .filter((value) => typeof value === "string")
    .join("\n");
}

export function lexicalRank(items, query, getText, limit = 8) {
  const terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return items.slice(0, limit);
  return items
    .map((item) => {
      const text = String(getText(item) || "").toLowerCase();
      const score = terms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0);
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function newApiKey() {
  return `nl_${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`;
}

export function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
