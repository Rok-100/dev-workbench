const { changes, createMockAdapter } = require("./mock-adapter.cjs");
const recordsKey = "workflows.v1";
const knownFiles = new Set(changes.map((item) => item.path));

function validateStart(input) {
  if (!input || typeof input.id !== "string" || !/^[a-zA-Z0-9-]{8,80}$/.test(input.id)) {
    throw new Error("无效的流程标识。");
  }
  if (typeof input.summary !== "string" || !input.summary.trim() || input.summary.trim().length > 160) {
    throw new Error("需要 1–160 字的提交说明。");
  }
  if (typeof input.requirementId !== "string" || input.requirementId.trim().length > 80) {
    throw new Error("需求编号最长为 80 字。");
  }
  if (!Array.isArray(input.files) || !input.files.length || input.files.some((file) => !knownFiles.has(file))) {
    throw new Error("请至少选择一个有效的示例文件。");
  }
}

function createRunner(adapter) {
  return async function run(command, input, ctx) {
    if (command === "changes") return changes;
    const records = (await ctx.getSetting(recordsKey)) ?? [];
    if (!Array.isArray(records)) throw new Error("已保存的上库记录格式无效。");
    if (command === "list") return records;
    if (command !== "start" && command !== "resume") throw new Error("未知的上库操作。");
    if (command === "start") validateStart(input);

    let request = records.find((row) => row.id === input?.id);
    if (!request) {
      if (command === "resume") throw new Error("找不到对应的上库记录。");
      request = {
        id: input.id,
        summary: input.summary.trim(),
        requirementId: input.requirementId.trim(),
        files: [...new Set(input.files)],
        createdAt: new Date().toISOString(),
        commitId: null,
        applicationId: null
      };
      records.unshift(request);
      await ctx.setSetting(recordsKey, records);
    }

    if (!request.commitId) {
      ctx.progress("正在提交所选的示例文件…");
      request.commitId = await adapter.commit(request);
      await ctx.setSetting(recordsKey, records);
    }
    if (command === "start" && input.pauseAfterCommit && !request.applicationId) return request;
    if (!request.applicationId) {
      ctx.progress("正在向模拟内网平台发起申请…");
      request.applicationId = await adapter.apply(request);
      await ctx.setSetting(recordsKey, records);
    }
    return request;
  };
}
module.exports = { run: createRunner(createMockAdapter()), createRunner };
