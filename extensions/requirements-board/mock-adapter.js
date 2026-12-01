(() => {
  const statuses = [
    { id: "planned", name: "待处理" }, { id: "active", name: "进行中" }, { id: "done", name: "已完成" }
  ];
  const seeds = [
    { id: "REQ-1042", title: "支持按订单状态筛选", owner: "林悦", summary: "在订单列表增加状态条件，同时更新筛选测试。", status: "active" },
    { id: "REQ-1045", title: "导出需求列表", owner: "陈一", summary: "支持导出当前筛选结果，保留负责人和状态。", status: "planned" },
    { id: "REQ-1039", title: "增加日期输入校验", owner: "周禾", summary: "对缺失或格式错误的日期给出字段提示。", status: "done" },
    { id: "REQ-1048", title: "完善异常日志", owner: "林悦", summary: "记录接口失败原因，便于定位需求同步问题。", status: "planned" }
  ];

  // The private implementation can satisfy list() and updateStatus() with its
  // authenticated internal platform API. Keep credentials outside the package.
  function createBoardAdapter(settings) {
    const key = "board.v1";
    return {
      async list() {
        const saved = await settings.getSetting(key);
        if (saved == null) return seeds.map((row) => ({ ...row }));
        if (!Array.isArray(saved) || saved.some((row) => !row || typeof row.id !== "string" ||
            typeof row.title !== "string" || !statuses.some((s) => s.id === row.status))) {
          throw new Error("已保存的示例需求格式无效。");
        }
        return saved;
      },
      async updateStatus(id, status) {
        if (!statuses.some((s) => s.id === status)) throw new Error("无效的需求状态。");
        const rows = await this.list();
        if (!rows.some((item) => item.id === id)) throw new Error("找不到该需求。");
        const next = rows.map((item) => item.id === id ? { ...item, status } : item);
        await settings.setSetting(key, next);
        return next;
      }
    };
  }
  window.boardExample = { statuses, createBoardAdapter };
})();
