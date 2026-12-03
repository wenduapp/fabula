import test from "node:test";
import assert from "node:assert/strict";
import { applyStateOps, contentText, lexicalRank, newApiKey } from "../lib/domain.js";

test("State 仅按显式 set/unset 操作确定性更新", () => {
  const initial = { project: "Fabula", phase: "build", nested: { keep: 1, remove: 2 } };
  const ops = [
    { op: "set", path: ["phase"], value: "acceptance" },
    { op: "set", path: ["nested", "added"], value: true },
    { op: "unset", path: ["nested", "remove"] },
  ];
  const first = applyStateOps(initial, ops);
  const second = applyStateOps(initial, ops);
  assert.deepEqual(first, second);
  assert.deepEqual(first, { project: "Fabula", phase: "acceptance", nested: { keep: 1, added: true } });
  assert.deepEqual(initial, { project: "Fabula", phase: "build", nested: { keep: 1, remove: 2 } });
});

test("非法 State 操作被拒绝", () => {
  assert.throws(() => applyStateOps({}, [{ op: "replace", path: ["x"], value: 1 }]), /仅支持/);
  assert.throws(() => applyStateOps({}, [{ op: "set", path: [], value: 1 }]), /路径/);
  assert.throws(() => applyStateOps({}, [{ op: "set", path: ["x"] }]), /value/);
  assert.throws(() => applyStateOps({}, [{ op: "set", path: ["__proto__", "polluted"], value: true }]), /保留字段/);
  assert.equal({}.polluted, undefined);
  assert.throws(() => applyStateOps([], []), /JSON 对象/);
});

test("上下文词法排序与内容提取可用", () => {
  const items = [{ text: "State 重放" }, { text: "MCP 验收" }, { text: "Evidence 校验" }];
  assert.equal(contentText({ summary: "摘要", details: "详情" }), "摘要\n详情");
  assert.deepEqual(lexicalRank(items, "MCP", (item) => item.text, 2).map((item) => item.text), ["MCP 验收"]);
});

test("API Key 足够随机且只返回明文创建结果", () => {
  const first = newApiKey();
  const second = newApiKey();
  assert.match(first, /^nl_[a-f0-9]{64}$/);
  assert.notEqual(first, second);
});
