const { createHash } = require("node:crypto");

const changes = [
  { path: "src/order-filter.ts", status: "修改" },
  { path: "tests/order-filter.test.ts", status: "新增" },
  { path: "docs/filters.md", status: "修改" }
];

function operationId(kind, requestId) {
  return createHash("sha256").update(kind + ":" + requestId).digest("hex").slice(0, 12);
}

// The private adapter must reconcile or retry each external operation by the same
// key if an acknowledgement is lost before the local progress write completes.
function createMockAdapter() {
  return {
    async commit(request) { return "demo-" + operationId("commit", request.id); },
    async apply(request) { return "APP-" + operationId("apply", request.id).toUpperCase(); }
  };
}
module.exports = { changes, createMockAdapter };
