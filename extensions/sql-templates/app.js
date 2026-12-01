(() => {
  const byId = (id) => document.getElementById(id);
  const bridge = window.workbench;
  const engine = window.sqlTemplates;
  const text = byId("sql");
  const title = byId("name");
  const library = byId("library");
  const settingsKey = "templates.v1";
  const starter = [
    { id: "orders", name: "按日期查询订单", sql: "SELECT order_id, status, created_at\nFROM orders\nWHERE created_at >= {{start_date}}\n  AND status = {{status}}\nORDER BY created_at DESC;" },
    { id: "lookup", name: "按编号查询需求", sql: "SELECT requirement_id, title, owner\nFROM requirements\nWHERE requirement_id = {{requirement_id}};" }
  ];
  const starterValues = { orders: { start_date: "'2026-01-01'", status: "'open'" }, lookup: { requirement_id: "'REQ-1042'" } };
  let templates = [];
  let current = null;
  let ready = false;
  let busy = false;
  let values = new Map();
  let analysis = { names: [], invalid: [] };

  function notify(message = "", error = false) {
    byId("notice").textContent = message;
    byId("notice").classList.toggle("error", error);
  }

  function updateControls() {
    const dirty = current && (title.value !== current.name || text.value !== current.sql);
    library.disabled = byId("new").disabled = byId("import").disabled = !ready || busy || Boolean(dirty);
    title.disabled = text.disabled = !ready || busy;
    byId("save").disabled = !dirty || busy || !title.value.trim() || !text.value.trim();
    byId("revert").disabled = !dirty || busy;
  }

  function preview() {
    const missing = analysis.names.filter((name) => !values.get(name)?.trim());
    byId("preview").textContent = engine.render(text.value, values);
    const message = analysis.invalid.length ? "请修正占位符 " + analysis.invalid.join("、") :
      missing.length ? "待填写 " + missing.join("、") : "";
    byId("validation").textContent = message;
    byId("copy").disabled = !ready || !text.value.trim() || Boolean(message);
  }

  function renderParameters() {
    analysis = engine.analyze(text.value);
    const controls = analysis.names.map((name) => {
      const label = document.createElement("label");
      label.className = "field";
      label.textContent = name;
      const input = document.createElement("input");
      input.className = "mono";
      input.value = values.get(name) || "";
      input.addEventListener("input", () => {
        values.set(name, input.value);
        preview();
      });
      label.append(input);
      return label;
    });
    byId("parameters").replaceChildren(...controls);
    if (!controls.length) byId("parameters").textContent = "当前模板没有可填写的参数。";
    preview();
  }

  function openTemplate(template) {
    current = template;
    title.value = template.name;
    text.value = template.sql;
    values = new Map(Object.entries(starterValues[template.id] || {}));
    library.replaceChildren(...templates.map(({ id, name }) => new Option(name, id)));
    library.value = template.id;
    updateControls();
    renderParameters();
  }

  function makeId() {
    return "template-" + Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(16)).join("-");
  }

  async function persist(next, selected, message) {
    busy = true;
    updateControls();
    try {
      await bridge.setSetting(settingsKey, next);
      templates = next;
      openTemplate(selected);
      notify(message);
    } catch (error) {
      notify("保存失败：" + error.message, true);
    } finally {
      busy = false;
      updateControls();
    }
  }

  library.addEventListener("change", () => {
    openTemplate(templates.find((item) => item.id === library.value));
    notify();
  });
  title.addEventListener("input", updateControls);
  text.addEventListener("input", () => { updateControls(); renderParameters(); });
  byId("revert").addEventListener("click", () => { openTemplate(current); notify("已恢复上次保存的模板。"); });
  byId("save").addEventListener("click", async () => {
    const changed = { ...current, name: title.value.trim(), sql: text.value };
    await persist(templates.map((item) => item.id === changed.id ? changed : item), changed, "模板已保存。");
  });
  byId("new").addEventListener("click", async () => {
    const record = { id: makeId(), name: "新模板", sql: "SELECT {{value}};" };
    await persist([...templates, record], record, "新模板已创建。");
    title.select();
  });
  byId("import").addEventListener("click", () => byId("file").click());
  byId("file").addEventListener("change", async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length) return;
    busy = true;
    updateControls();
    try {
      const imported = [];
      for (const file of files) {
        if (file.size > 2 * 1024 * 1024) throw new Error(file.name + " 超出每个文件 2 MB 的限制。");
        const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        for (const record of engine.parseImport(file.name, content)) imported.push({ ...record, id: makeId() });
      }
      await persist([...templates, ...imported], imported[0], "已导入 " + imported.length + " 个模板。");
    } catch (error) {
      notify("导入失败：" + error.message, true);
    } finally {
      busy = false;
      updateControls();
    }
  });
  byId("copy").addEventListener("click", async () => {
    try {
      await bridge.copyText(byId("preview").textContent);
      notify("SQL 已复制到剪贴板。");
    } catch (error) {
      notify("复制失败：" + error.message, true);
    }
  });
  async function init() {
    const saved = await bridge.getSetting(settingsKey);
    if (saved != null && (!Array.isArray(saved) || !saved.length || saved.some((t) => !t || typeof t.id !== "string" ||
        typeof t.name !== "string" || typeof t.sql !== "string"))) throw new Error("已保存的模板库格式无效。");
    templates = saved || starter;
    ready = true;
    openTemplate(templates[0]);
  }
  init().catch((error) => notify("无法打开模板库：" + error.message, true));
})();
