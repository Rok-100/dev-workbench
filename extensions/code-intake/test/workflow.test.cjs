const assert = require("node:assert/strict");
const test = require("node:test");
const { createRunner } = require("../backend.cjs");
const { createMockAdapter } = require("../mock-adapter.cjs");

function createStorage() {
  let saved;
  return {
    async getSetting() { return structuredClone(saved); },
    async setSetting(_key, value) { saved = structuredClone(value); },
    progress() {}
  };
}

const input = { id: "test-run-001", requirementId: "REQ-1042", summary: "更新筛选条件", files: ["src/order-filter.ts"] };

test("提交后关闭，重新建立运行器后从申请阶段继续", async () => {
  let commits = 0;
  let applications = 0;
  const adapter = {
    async commit() { commits++; return "test-commit-1"; },
    async apply() { applications++; return "test-application-1"; }
  };
  const ctx = createStorage();
  const a = await createRunner(adapter)("start", { ...input, pauseAfterCommit: true }, ctx);
  assert.equal(a.applicationId, null);
  const restarted = createRunner(adapter);
  const b = await restarted("resume", { id: input.id }, ctx);
  assert.equal(b.commitId, a.commitId);
  assert.equal(b.applicationId, "test-application-1");
  await restarted("start", input, ctx);
  await restarted("resume", { id: input.id }, ctx);
  assert.deepEqual([commits, applications], [1, 1]);
  assert.equal((await restarted("list", {}, ctx)).length, 1);
});

test("申请成功但本地保存失败，重试同一请求获得同一申请编号", async () => {
  const ctx = createStorage();
  const run = createRunner(createMockAdapter());
  await run("start", { ...input, pauseAfterCommit: true }, ctx);
  let unacknowledged;
  const fault = { ...ctx, setSetting: async (_key, records) => {
    unacknowledged = records[0].applicationId;
    throw new Error("模拟写入中断");
  }};
  await assert.rejects(run("resume", { id: input.id }, fault));
  assert.equal((await run("resume", { id: input.id }, ctx)).applicationId, unacknowledged);
});
