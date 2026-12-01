(() => {
  const tokens = /\{\{([^{}]*)\}\}/gu;
  const identifier = /^[\p{L}_][\p{L}\p{N}_]*$/u;

  function analyze(sql) {
    const names = new Set();
    const invalid = new Set();
    for (const match of sql.matchAll(tokens)) {
      const key = match[1].trim();
      if (identifier.test(key)) names.add(key);
      else invalid.add(match[0]);
    }
    return { names: [...names], invalid: [...invalid] };
  }

  function render(sql, values) {
    return sql.replace(tokens, (token, content) => {
      const key = content.trim();
      const value = values.get(key);
      return identifier.test(key) && value?.trim() ? value : token;
    });
  }

  function parseImport(filename, content) {
    const text = content.replace(/^\uFEFF/, "");
    let records;
    if (/\.sql$/i.test(filename)) records = [{ name: filename.slice(0, -4), sql: text }];
    else if (/\.json$/i.test(filename)) {
      const parsed = JSON.parse(text);
      records = Array.isArray(parsed) ? parsed : [parsed];
    } else throw new Error("请选择 .sql 或 .json 文件。");
    if (!records.length || records.some((record) => !record || typeof record.name !== "string" ||
        !record.name.trim() || record.name.trim().length > 120 || typeof record.sql !== "string" || !record.sql.trim())) {
      throw new Error("每个模板都需要名称（1–120 字）和非空 SQL 正文，JSON 字段为 name 和 sql。");
    }
    return records.map(({ name, sql }) => ({ name: name.trim(), sql }));
  }

  globalThis.sqlTemplates = { analyze, render, parseImport };
})();
