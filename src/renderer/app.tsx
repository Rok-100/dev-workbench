import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Blocks,
  Box,
  CheckCircle2,
  ChevronRight,
  Columns3,
  Database,
  FileArchive,
  GitPullRequest,
  LayoutGrid,
  ListFilter,
  Monitor,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { ToolFrame } from "./ToolFrame";
import {
  messageOf,
  type Manifest,
  type Snapshot,
  type OpenRequest,
} from "./host";
import "./style.css";

const designs: Record<
  string,
  { icon: typeof Box; style: string; category: string }
> = {
  "sql-templates": { icon: Database, style: "sql", category: "数据工具" },
  "requirements-board": {
    icon: Columns3,
    style: "board",
    category: "内网示例",
  },
  "code-intake": { icon: GitPullRequest, style: "code", category: "内网示例" },
};
const generic = { icon: Blocks, style: "generic", category: "本地扩展" };
const home = "@home",
  manage = "@manage";
const filters = ["全部工具", "已启用", "可安装"] as const;
function visual(id: string) {
  return Object.hasOwn(designs, id) ? designs[id] : generic;
}
function Brand() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
function Artwork({ id }: { id: string }) {
  const { style, icon: Icon } = visual(id);
  return (
    <div className={"art " + style} aria-hidden="true">
      <span className="art-lines" />
      <span className="orbit orb-one" />
      <span className="orbit orb-two" />
      <span className="plate">
        <Icon size={35} strokeWidth={1.5} />
      </span>
    </div>
  );
}

function App() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [page, setPage] = useState(home);
  const [opened, setOpened] = useState<Record<string, OpenRequest>>({});
  const [filter, setFilter] = useState<string>(filters[0]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    failed: boolean;
  } | null>(null);
  const [compact, setCompact] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    const next = await window.desktop.state();
    setData(next);
    const active = new Set(
      next.installed.filter((tool) => tool.enabled).map((tool) => tool.id),
    );
    setOpened((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => active.has(id))),
    );
    setPage((prev) =>
      prev === home || prev === manage || active.has(prev) ? prev : manage,
    );
  };
  useEffect(() => {
    refresh().catch((error) =>
      setNotice({ text: messageOf(error), failed: true }),
    );
  }, []);
  useEffect(() => {
    if (!notice || notice.failed) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPage(home);
        requestAnimationFrame(() => search.current?.focus());
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const run = async (op: () => Promise<unknown>, text: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await op();
      await refresh();
      if (result !== null) setNotice({ text, failed: false });
    } catch (error) {
      setNotice({ text: messageOf(error), failed: true });
    } finally {
      setBusy(false);
    }
  };
  const installed = data?.installed ?? [];
  const enabled = installed.filter((tool) => tool.enabled);
  const catalog = data?.catalog ?? [];
  const tools = new Map<string, Manifest>(
    catalog.map((tool) => [tool.id, tool]),
  );
  for (const tool of installed) tools.set(tool.id, tool);
  const open = (id: string, input?: unknown) => {
    if (!enabled.some((tool) => tool.id === id))
      throw new Error("请先在工作台安装并启用目标扩展");
    setOpened((prev) =>
      Object.hasOwn(prev, id) && input === undefined
        ? prev
        : { ...prev, [id]: { input } },
    );
    setPage(id);
  };
  const importZip = () => run(() => window.desktop.importZip(), "扩展包已安装");
  const action = (tool: Manifest) => {
    const record = installed.find((t) => t.id === tool.id);
    if (record?.enabled) return open(tool.id);
    if (record)
      return run(
        () => window.desktop.setEnabled(tool.id, true),
        "已启用 " + tool.name,
      );
    return run(
      () => window.desktop.installBundled(tool.id),
      "已安装 " + tool.name,
    );
  };
  const selected = tools.get(page);
  const activeTitle =
    page === home ? "工作台" : page === manage ? "扩展管理" : selected?.name;
  const matches = [...tools.values()].filter((tool) => {
    const rec = installed.find((t) => t.id === tool.id);
    return (
      (filter === filters[0] ||
        (filter === filters[1] ? !!rec?.enabled : !rec)) &&
      (tool.name + tool.id + tool.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    );
  });
  return (
    <div className={"shell" + (compact ? " collapsed" : "")}>
      <aside className="sidebar">
        <div className="identity">
          <Brand />
          <div>
            <strong>Dev Workbench</strong>
            <small>开发工作台</small>
          </div>
        </div>
        <div className="nav-group">
          <span className="nav-label">工作空间</span>
          <button
            title="工作台"
            className={"nav " + (page === home ? "selected" : "")}
            onClick={() => setPage(home)}
          >
            <LayoutGrid /> <span>工作台</span>
          </button>
          <button
            title="扩展管理"
            className={"nav " + (page === manage ? "selected" : "")}
            onClick={() => setPage(manage)}
          >
            <Package /> <span>扩展管理</span>
          </button>
        </div>
        <div className="nav-group extension-nav">
          <span className="nav-label">
            已启用的工具 <b>{enabled.length}</b>
          </span>
          {enabled.length === 0 && (
            <p className="side-empty">安装后，工具将出现在这里。</p>
          )}
          {enabled.map((t) => {
            const Icon = visual(t.id).icon;
            return (
              <button
                key={t.id}
                title={t.name}
                className={"nav " + (page === t.id ? "selected" : "")}
                onClick={() => open(t.id)}
              >
                <Icon />
                <span>{t.name}</span>
              </button>
            );
          })}
        </div>
        <div className="sidebar-foot">
          <Monitor size={17} />
          <div>
            <strong>本地工作空间</strong>
            <small>Dev Workbench · v{data?.version ?? "…"}</small>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <button
            className="icon"
            title={compact ? "展开侧栏" : "收起侧栏"}
            aria-label={compact ? "展开侧栏" : "收起侧栏"}
            onClick={() => setCompact(!compact)}
          >
            {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
          <i className="vline" />
          <span>工作空间</span>
          <ChevronRight size={14} />
          <strong>{activeTitle}</strong>
        </header>
        {(page === home || page === manage) && (
          <section className="workspace">
            <div className="page-heading">
              <div>
                <h1>{activeTitle}</h1>
                <p>
                  {page === home
                    ? "浏览、安装并打开本地开发工具。"
                    : "管理已安装的扩展及其版本。"}
                </p>
              </div>
              <button className="primary" disabled={busy} onClick={importZip}>
                <Plus size={17} />
                安装扩展包
              </button>
            </div>
            {page === home ? (
              <>
                <section className="overview" aria-label="工作空间概况">
                  <div className="metric">
                    <span className="metric-icon mint">
                      <Blocks />
                    </span>
                    <div>
                      <span>可用工具</span>
                      <strong>{tools.size}</strong>
                    </div>
                  </div>
                  <div className="metric">
                    <span className="metric-icon amber">
                      <Package />
                    </span>
                    <div>
                      <span>已安装</span>
                      <strong>{installed.length}</strong>
                    </div>
                  </div>
                  <div className="metric">
                    <span className="metric-icon blue">
                      <Activity />
                    </span>
                    <div>
                      <span>已启用</span>
                      <strong>{enabled.length}</strong>
                    </div>
                  </div>
                </section>
                <div className="section-heading">
                  <h2>工具目录</h2>
                  <label className="search">
                    <Search size={16} />
                    <input
                      ref={search}
                      aria-label="搜索工具"
                      placeholder="搜索工具…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query && (
                      <button
                        className="clear"
                        title="清空搜索"
                        onClick={() => setQuery("")}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </label>
                </div>
                <div className="tabs">
                  {filters.map((f) => (
                    <button
                      key={f}
                      aria-pressed={f === filter}
                      className={f === filter ? "active" : ""}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="grid">
                  {matches.map((tool) => {
                    const rec = installed.find((t) => t.id === tool.id);
                    return (
                      <article className="card" key={tool.id}>
                        <Artwork id={tool.id} />
                        <div className="card-body">
                          <div className="card-meta">
                            <span>{visual(tool.id).category}</span>
                            <code>v{tool.version}</code>
                          </div>
                          <h3>{tool.name}</h3>
                          <p>{tool.description}</p>
                          <button
                            className={
                              "card-action " + (rec?.enabled ? "is-open" : "")
                            }
                            disabled={busy}
                            onClick={() => action(tool)}
                          >
                            {rec?.enabled ? (
                              <ArrowRight size={15} />
                            ) : (
                              <ArrowDownToLine size={15} />
                            )}
                            {rec?.enabled
                              ? "打开工具"
                              : rec
                                ? "启用工具"
                                : "安装工具"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {matches.length === 0 && (
                  <div className="empty">
                    <ListFilter />
                    <h3>{query ? "没有匹配的工具" : "此分类暂无工具"}</h3>
                    <button
                      className="plain"
                      onClick={() => {
                        setFilter(filters[0]);
                        setQuery("");
                      }}
                    >
                      查看全部工具
                    </button>
                  </div>
                )}
              </>
            ) : installed.length ? (
              <div className="manage-list">
                {installed.map((t) => {
                  const Icon = visual(t.id).icon;
                  return (
                    <article key={t.id} className="manage-row">
                      <span className={"mini-art " + visual(t.id).style}>
                        <Icon />
                      </span>
                      <div className="manage-title">
                        <h3>{t.name}</h3>
                        <code>
                          {t.id} · v{t.version}
                        </code>
                      </div>
                      <span className={"status " + (t.enabled ? "on" : "")}>
                        {t.enabled ? "已启用" : "已停用"}
                      </span>
                      {t.previousVersion && (
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => window.desktop.rollback(t.id),
                              "已回退扩展版本",
                            )
                          }
                        >
                          <RotateCcw size={14} />
                          回退至 {t.previousVersion}
                        </button>
                      )}
                      <button
                        className="outline"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => window.desktop.setEnabled(t.id, !t.enabled),
                            t.enabled ? "已停用扩展" : "已启用扩展",
                          )
                        }
                      >
                        {t.enabled ? "停用" : "启用"}
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                <FileArchive size={30} />
                <h3>尚未安装扩展</h3>
                <p>导入本地 ZIP 扩展包，或前往工具目录安装随附工具。</p>
                <button className="outline" onClick={() => setPage(home)}>
                  打开工具目录
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
          </section>
        )}
        {enabled
          .filter((t) => Object.hasOwn(opened, t.id))
          .map((t) => (
            <ToolFrame
              key={t.id + "@" + t.version}
              tool={t}
              active={page === t.id}
              request={opened[t.id]}
              open={open}
            />
          ))}
      </main>
      {notice && (
        <div
          role={notice.failed ? "alert" : "status"}
          className={"notice " + (notice.failed ? "error" : "")}
        >
          {notice.failed ? <Terminal size={16} /> : <CheckCircle2 size={16} />}
          <span>{notice.text}</span>
          <button
            className="clear"
            aria-label="关闭提示"
            onClick={() => setNotice(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
