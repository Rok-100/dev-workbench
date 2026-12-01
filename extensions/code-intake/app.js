(() => {
  const bridge = window.workbench;
  const byId = (id) => document.getElementById(id);
  const refreshButton = byId("refresh");
  const form = byId("form");
  let busy = true;
  let pendingId;

  function makeId() {
    return "run-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join("-");
  }

  function el(tag, content, className) {
    const node = document.createElement(tag);
    node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function notice(message, error = false) {
    byId("notice").textContent = message;
    byId("notice").classList.toggle("error", error);
  }

  function setBusy(value) {
    busy = value;
    for (const control of form.elements) control.disabled = value;
    refreshButton.disabled = value;
    for (const button of byId("history").querySelectorAll("button")) button.disabled = value;
  }

  function showRecords(records) {
    const cards = records.map((record) => {
      const card = document.createElement("article");
      card.className = "process stack";
      const head = document.createElement("div");
      head.className = "row";
      const stage = record.applicationId ? "已发起申请" : record.commitId ? "待发起申请" : "待提交";
      head.append(el("h3", record.summary), el("span", stage, "tag"));
      const meta = el("div", "", "details");
      if (record.requirementId) meta.append(el("span", "需求 " + record.requirementId));
      meta.append(el("span", "变更 " + record.files.length + " 个文件"), el("time", new Date(record.createdAt).toLocaleString("zh-CN")));
      const steps = document.createElement("ol");
      steps.append(el("li", "代码提交" + (record.commitId ? " · " + record.commitId : " · 待处理")));
      steps.append(el("li", "上库申请" + (record.applicationId ? " · " + record.applicationId : " · 待处理")));
      card.append(head, meta, steps);
      if (!record.applicationId) {
        const actions = el("div", "", "actions");
        const resume = el("button", "继续上库");
        resume.type = "button";
        resume.disabled = busy;
        resume.addEventListener("click", () => execute("resume", { id: record.id }));
        actions.append(resume);
        card.append(actions);
      }
      return card;
    });
    byId("history").replaceChildren(...cards);
  }

  async function loadRecords() {
    showRecords(await bridge.invoke("list"));
  }

  async function execute(command, input) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await bridge.invoke(command, input);
      if (command === "start") {
        pendingId = undefined;
        byId("summary").value = "";
      }
      notice(result.applicationId ? "已生成示例申请 " + result.applicationId : "已保存提交标识，可在上库记录中继续。");
    } catch (error) {
      notice("操作未完成：" + error.message, true);
    } finally {
      try { await loadRecords(); } catch (error) { notice("无法读取上库记录：" + error.message, true); }
      setBusy(false);
    }
  }

  function submitRequest() {
    if (busy || !form.reportValidity()) return;
    const files = [...byId("changes").querySelectorAll("input:checked")].map((node) => node.value);
    if (!files.length) return notice("请先选择本次需要提交的文件。", true);
    pendingId ||= makeId();
    execute("start", { id: pendingId, files, summary: byId("summary").value, requirementId: byId("requirement").value, pauseAfterCommit: byId("pause").checked });
  }
  byId("start").addEventListener("click", submitRequest);
  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.type === "text") {
      event.preventDefault();
      submitRequest();
    }
  });
  form.addEventListener("input", () => { pendingId = undefined; });
  refreshButton.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    try { await loadRecords(); notice("已刷新上库记录。"); }
    catch (error) { notice(error.message, true); }
    finally { setBusy(false); }
  });
  bridge.onOpen((input) => {
    if (typeof input?.requirementId !== "string") return;
    pendingId = undefined;
    byId("requirement").value = input.requirementId;
    if (typeof input.title === "string") byId("summary").value = input.title;
  });
  bridge.onProgress((message) => notice(typeof message === "string" ? message : message?.message || "正在处理…"));

  async function init() {
    const changes = await bridge.invoke("changes");
    const rows = changes.map((change) => {
      const label = el("label", "", "check");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = change.path;
      box.checked = true;
      label.append(box, el("span", change.status, "tag"), el("code", change.path));
      return label;
    });
    byId("changes").replaceChildren(...rows);
    await loadRecords();
    setBusy(false);
  }
  init().catch((error) => notice("无法打开上库示例：" + error.message, true));
})();
