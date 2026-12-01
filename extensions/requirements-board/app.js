(() => {
  const { statuses, createBoardAdapter } = window.boardExample;
  const bridge = window.workbench;
  const adapter = createBoardAdapter(bridge);
  const search = document.getElementById("search");
  const board = document.getElementById("board");
  let records = [];
  let saving = false;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function notice(message, error = false) {
    const node = document.getElementById("notice");
    node.textContent = message;
    node.classList.toggle("error", error);
  }

  function cardFor(record) {
    const card = el("article", "", "card stack");
    card.append(el("div", record.id, "meta"), el("h3", record.title), el("p", record.summary), el("p", "负责人 · " + record.owner));
    const status = document.createElement("select");
    status.setAttribute("aria-label", record.id + " 的需求状态");
    status.append(...statuses.map((s) => new Option(s.name, s.id)));
    status.value = record.status;
    status.disabled = saving;
    status.addEventListener("change", async () => {
      if (saving) return;
      const nextStatus = status.value;
      saving = true;
      for (const select of board.querySelectorAll("select")) select.disabled = true;
      try {
        records = await adapter.updateStatus(record.id, nextStatus);
        notice(record.id + " 的状态已更新。");
      } catch (error) {
        notice("更新失败：" + error.message, true);
      } finally {
        saving = false;
        render();
      }
    });
    const open = el("button", "关联代码上库");
    open.addEventListener("click", async () => {
      try { await bridge.openTool("code-intake", { requirementId: record.id, title: record.title }); }
      catch (error) { notice("无法打开代码上库，请确认该扩展已安装并启用。" + error.message, true); }
    });
    card.append(status, open);
    return card;
  }

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const filtered = records.filter((row) => [row.id, row.title, row.owner].join(" ").toLocaleLowerCase().includes(query));
    board.replaceChildren(...statuses.map((status) => {
      const col = el("section", "", "column");
      const items = filtered.filter((row) => row.status === status.id);
      const title = el("h2", status.name);
      title.append(el("span", String(items.length), "count"));
      col.append(title, ...items.map(cardFor));
      if (!items.length) col.append(el("p", query ? "没有匹配的需求" : "暂无需求", "hint"));
      return col;
    }));
  }
  search.addEventListener("input", render);
  adapter.list().then((result) => {
    records = result;
    search.disabled = false;
    render();
  }).catch((error) => notice("读取示例平台失败：" + error.message, true));
})();
