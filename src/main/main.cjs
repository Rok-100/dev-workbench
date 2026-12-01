const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  protocol,
  session,
  ipcMain,
  clipboard,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { ExtensionManager } = require("./manager.cjs");
const { TaskRunner } = require("./tasks.cjs");

const appOrigin = "workbench://app";
const extensionScheme = "workbench-extension";
const catalogRoot = path.join(app.getAppPath(), "build/catalog");
const rendererRoot = path.join(app.getAppPath(), "build/renderer");

protocol.registerSchemesAsPrivileged(
  ["workbench", extensionScheme].map((scheme) => ({
    scheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  })),
);

const hostPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src workbench-extension:; object-src 'none'; base-uri 'none'";
const extensionPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors workbench://app; object-src 'none'; base-uri 'none'";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

let windowRef;
let manager;
let tasks;
let catalog;

function serve(scheme, resolver, policy) {
  protocol.handle(scheme, async (request) => {
    try {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      const relative =
        decodeURIComponent(url.pathname.slice(1)) || "index.html";
      if (
        relative.includes("\\") ||
        relative
          .split("/")
          .some((part) => !part || part === "." || part === "..")
      ) {
        return new Response(null, { status: 400 });
      }
      const file = resolver(url.host, relative);
      const data = await fs.promises.readFile(file);
      return new Response(data, {
        headers: {
          "Content-Type":
            mime[path.extname(file).toLowerCase()] ||
            "application/octet-stream",
          "Content-Security-Policy": policy,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function bind(name, handler) {
  ipcMain.handle("workbench:" + name, async (event, ...args) => {
    const frame = event.senderFrame;
    if (
      !windowRef ||
      event.sender !== windowRef.webContents ||
      !frame ||
      frame !== event.sender.mainFrame ||
      !frame.url.startsWith(appOrigin + "/")
    )
      throw new Error("仅工作台主界面可调用此接口");
    return handler(...args);
  });
}

function setupHost() {
  manager = new ExtensionManager(app.getPath("userData"));
  tasks = new TaskRunner(manager);
  catalog = JSON.parse(
    fs.readFileSync(path.join(catalogRoot, "catalog.json"), "utf8"),
  );
  serve(
    "workbench",
    (host, relative) => {
      if (host !== "app") throw new Error();
      const candidate = path.resolve(rendererRoot, relative);
      if (!candidate.startsWith(rendererRoot + path.sep)) throw new Error();
      return candidate;
    },
    hostPolicy,
  );
  serve(
    extensionScheme,
    (host, relative) => {
      // A name prefix keeps numeric extension IDs from being interpreted as IPv4 hosts.
      if (!host.startsWith("tool-")) throw new Error();
      return manager.resolveAsset(host.slice(5), relative);
    },
    extensionPolicy,
  );
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) =>
    done(false),
  );

  bind("state", () => ({
    installed: manager.list(),
    catalog,
    version: app.getVersion(),
  }));
  bind("import", async () => {
    const picked = await dialog.showOpenDialog(windowRef, {
      title: "安装扩展包",
      properties: ["openFile"],
      filters: [{ name: "工作台扩展包", extensions: ["zip"] }],
    });
    return picked.canceled ? null : manager.install(picked.filePaths[0]);
  });
  bind("installBundled", (id) => {
    const entry = catalog.find((item) => item.id === id);
    if (!entry) throw new Error("找不到随附扩展");
    return manager.install(path.join(catalogRoot, entry.id + ".zip"));
  });
  bind("setEnabled", (id, enabled) => {
    if (typeof enabled !== "boolean") throw new Error("启用状态无效");
    return manager.setEnabled(id, enabled);
  });
  bind("rollback", (id) => manager.rollback(id));
  bind("extension", async (id, method, args) => {
    if (
      !manager.list().some((item) => item.id === id && item.enabled) ||
      !Array.isArray(args)
    ) {
      throw new Error("扩展不可用");
    }
    switch (method) {
      case "getSetting":
        return manager.getSetting(id, args[0]);
      case "setSetting":
        return manager.setSetting(id, args[0], args[1]);
      case "chooseDirectory": {
        const picked = await dialog.showOpenDialog(windowRef, {
          title: "选择工作目录",
          properties: ["openDirectory"],
        });
        return picked.canceled ? null : picked.filePaths[0];
      }
      case "copyText":
        if (typeof args[0] !== "string") throw new Error("剪贴板仅接受文本");
        clipboard.writeText(args[0]);
        return;
      case "invoke":
        return tasks.invoke(id, args[0], args[1], (message) => {
          windowRef?.webContents.send("workbench:progress", { id, message });
        });
      default:
        throw new Error("工作台未提供该接口");
    }
  });
}

function createWindow() {
  windowRef = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 800,
    minHeight: 580,
    show: false,
    title: "开发工作台",
    backgroundColor: "#f6f8f6",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  windowRef.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && !event.url.startsWith(extensionScheme + "://"))
      event.preventDefault();
  });
  windowRef.once("ready-to-show", () => windowRef?.show());
  windowRef.on("closed", () => {
    windowRef = undefined;
    tasks.stopAll();
  });
  return windowRef.loadURL(appOrigin + "/index.html");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (windowRef?.isMinimized()) windowRef.restore();
    windowRef?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      setupHost();
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
          {
            label: "编辑",
            submenu: [
              { role: "undo", label: "撤销" },
              { role: "redo", label: "重做" },
              { type: "separator" },
              { role: "cut", label: "剪切" },
              { role: "copy", label: "复制" },
              { role: "paste", label: "粘贴" },
              { role: "selectAll", label: "全选" },
            ],
          },
          {
            label: "开发",
            submenu: [
              { role: "toggleDevTools", label: "开发者工具" },
              { role: "reload", label: "重新载入工作台" },
            ],
          },
        ]),
      );
      await createWindow();
      app.on("activate", () => {
        if (!windowRef) void createWindow();
      });
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("before-quit", () => tasks?.stopAll());
}
