const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const engine = import(pathToFileURL(path.join(__dirname, "../engine.js")).href).then(() => globalThis.sqlTemplates);

test("重复和中文占位符共享参数，零值及美元字符按原文保留", async () => {
  const { analyze, render } = await engine;
  const sql = "SELECT {{ 订单 }}, {{n}}, {{订单}}, {{missing}}";
  assert.deepEqual(analyze(sql), { names: ["订单", "n", "missing"], invalid: [] });
  assert.equal(render(sql, new Map([["订单", "'$&'"], ["n", "0"]])), "SELECT '$&', 0, '$&', {{missing}}");
  assert.deepEqual(analyze("{{ bad-name }}").invalid, ["{{ bad-name }}"]);
});
test("从 UTF-8 SQL 或 JSON 模板集导入并验证每一条记录", async () => {
  const { parseImport } = await engine;
  assert.deepEqual(parseImport("订单.sql", "\uFEFFSELECT 1;"), [{ name: "订单", sql: "SELECT 1;" }]);
  assert.deepEqual(parseImport("a.json", '[{"name":"Q","sql":"SELECT 2;"}]'), [{ name: "Q", sql: "SELECT 2;" }]);
  assert.throws(() => parseImport("a.json", '[{"name":"Q","sql":"SELECT 1"},{}]'));
  assert.throws(() => parseImport("a.sql", " "));
});
