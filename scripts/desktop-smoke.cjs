'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { _electron: electron } = require('playwright-core');
const AdmZip = require('adm-zip');

const root = path.resolve(__dirname, '..');
const labels = { sql: 'SQL 模板', board: '需求看板', intake: '代码上库', external: '离线统计示例' };

function prepareExternalExtension(temp) {
  const sdkArchive = path.join(temp, 'sdk.zip');
  const sdkDir = path.join(temp, 'offline-sdk');
  const destination = path.join(temp, 'extension-source');
  const env = { ...process.env, NODE_PATH: '', npm_config_offline: 'true' };
  const cli = (script, ...args) => execFileSync(process.execPath, [script, ...args], { cwd: temp, env });
  cli(path.join(root, 'sdk/cli.cjs'), 'bundle', sdkArchive);
  new AdmZip(sdkArchive).extractAllTo(sdkDir);
  const standaloneCli = path.join(sdkDir, 'cli.cjs');
  cli(standaloneCli, 'create', destination, 'smoke-external');
  const manifestFile = path.join(destination, 'extension.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  manifest.name = labels.external;
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const first = path.join(temp, 'external-v1.zip');
  cli(standaloneCli, 'pack', destination, first);
  manifest.version = '1.1.0';
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const ui = path.join(destination, manifest.ui);
  fs.writeFileSync(ui, fs.readFileSync(ui, 'utf8').replace('<h1>文本统计</h1>', '<h1>文本统计新版</h1>'));
  const second = path.join(temp, 'external-v2.zip');
  cli(standaloneCli, 'pack', destination, second);
  const damaged = path.join(temp, 'damaged.zip');
  fs.writeFileSync(damaged, 'incomplete download');
  return { first, second, damaged };
}

const card = (container, name) => container.locator('article').filter({ has: container.getByRole('heading', { name, exact: true }) });
const button = (container, name) => container.getByRole('button', { name, exact: true });
const frame = (page, name) => page.frameLocator('iframe[title="' + name + '"]');
const nav = (page, name) => button(page.locator('aside'), name);

async function importArchive(app, page, filename) {
  // Replace only the native picker; ZIP reading, validation, storage and navigation run normally.
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, filename);
  await button(page, '安装扩展包').click();
}
async function launch(profile) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.WORKBENCH_TEST_EXECUTABLE;
  const args = ['--user-data-dir=' + profile, '--disable-background-networking'];
  if (!executablePath) args.unshift(root);
  const app = await electron.launch({ executablePath, args, cwd: root, env, timeout: 35_000 });
  try {
    const actualProfile = await app.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(fs.realpathSync(actualProfile), fs.realpathSync(profile), '测试必须使用隔离的数据目录');
    // Record what Electron would copy without replacing the developer's system clipboard.
    await app.evaluate(({ clipboard }) => { clipboard.writeText = (value) => { globalThis.smokeCopiedText = value; }; });
    const page = await app.firstWindow({ timeout: 15_000 });
    page.setDefaultTimeout(12_000);
    page.on('pageerror', error => console.error('[renderer]', error.message));
    await page.context().route(/^https?:\/\//, route => route.abort());
    await card(page, labels.sql).waitFor();
    return { app, page };
  } catch (error) {
    await app.close();
    throw error;
  }
}

async function test() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-workbench-e2e-'));
  const profile = path.join(temp, 'profile');
  fs.mkdirSync(profile);
  let app;
  let page;
  try {
    const external = prepareExternalExtension(temp);
    ({ app, page } = await launch(profile));
    for (const name of [labels.sql, labels.board, labels.intake]) {
      const entry = card(page, name);
      await button(entry, '安装工具').click();
      await button(entry, '打开工具').waitFor();
      await nav(page, name).waitFor();
    }
    console.log('通过：从工具目录安装三个独立扩展');

    await nav(page, labels.sql).click();
    const sql = frame(page, labels.sql);
    await sql.locator('#file').setInputFiles({ name: '示例查询.sql', mimeType: 'text/plain', buffer: Buffer.from('SELECT {{参数}};') });
    await sql.getByText('已导入 1 个模板。', { exact: true }).waitFor();
    await sql.getByRole('textbox', { name: '参数', exact: true }).fill('42');
    await sql.getByText('SELECT 42;', { exact: true }).waitFor();
    await button(sql, '复制结果').click();
    await sql.getByText('SQL 已复制到剪贴板。').waitFor();
    assert.equal(await app.evaluate(() => globalThis.smokeCopiedText), 'SELECT 42;');
    console.log('通过：本地 SQL 导入、中文参数替换和复制请求');

    await nav(page, labels.board).click();
    const board = frame(page, labels.board);
    const requirement = board.locator('article').filter({ hasText: 'REQ-1042' });
    await requirement.locator('select').selectOption('done');
    await board.getByText('REQ-1042 的状态已更新。', { exact: true }).waitFor();
    await button(requirement, '关联代码上库').click();
    const intake = frame(page, labels.intake);
    await intake.locator('#pause').check();
    assert.equal(await intake.locator('#requirement').inputValue(), 'REQ-1042');
    assert.equal(await intake.locator('#summary').inputValue(), '支持按订单状态筛选');
    await button(intake, '提交并发起申请').click();
    await button(intake, '继续上库').waitFor();
    const commitStep = await intake.getByText(/代码提交 · demo-/).textContent();
    console.log('通过：需求关联上库、后台提交和阶段保存');

    await nav(page, '扩展管理').click();
    await button(card(page, labels.sql), '停用').click();
    await nav(page, labels.sql).waitFor({ state: 'detached' });
    await app.close();
    app = undefined;
    ({ app, page } = await launch(profile));
    assert.equal(await nav(page, labels.sql).count(), 0);
    await nav(page, '扩展管理').click();
    await button(card(page, labels.sql), '启用').click();
    await nav(page, labels.sql).click();
    const restoredSql = frame(page, labels.sql);
    await restoredSql.locator('#library').selectOption({ label: '示例查询' });
    assert.equal(await restoredSql.locator('#sql').inputValue(), 'SELECT {{参数}};');
    await nav(page, labels.intake).click();
    const restoredIntake = frame(page, labels.intake);
    await button(restoredIntake, '继续上库').click();
    await restoredIntake.getByText(/上库申请 · APP-/).waitFor();
    assert.equal(await restoredIntake.getByText(/代码提交 · demo-/).textContent(), commitStep);
    assert.equal(await restoredIntake.locator('#history article').count(), 1);
    console.log('通过：重启后启停、数据持久化和上库续办');

    await nav(page, '扩展管理').click();
    await importArchive(app, page, external.first);
    await nav(page, labels.external).click();
    const tool = frame(page, labels.external);
    await tool.getByRole('heading', { name: '文本统计', exact: true }).waitFor();
    await tool.locator('#input').fill('ab\nc');
    await button(tool, '统计').click();
    await tool.locator('output').filter({ hasText: /共 2 行/ }).waitFor();
    await nav(page, '扩展管理').click();
    await importArchive(app, page, external.second);
    const externalRow = card(page, labels.external);
    await externalRow.getByText(/v1\.1\.0/).waitFor();
    await nav(page, labels.external).click();
    await tool.getByRole('heading', { name: '文本统计新版', exact: true }).waitFor();
    await nav(page, '扩展管理').click();
    await importArchive(app, page, external.damaged);
    await page.getByRole('alert').waitFor();
    await externalRow.getByText(/v1\.1\.0/).waitFor();
    await button(externalRow, '回退至 1.0.0').click();
    await externalRow.getByText(/v1\.0\.0/).waitFor();
    await nav(page, labels.external).click();
    await tool.getByRole('heading', { name: '文本统计', exact: true }).waitFor();
    console.log('通过：离线 SDK 新建、ZIP 导入、真实后台命令、升级、损坏包保护和版本回退');
  } finally {
    try { if (app) await app.close(); }
    finally { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); }
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
