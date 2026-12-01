'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const AdmZip = require('adm-zip');
const cli = path.resolve(__dirname, '../sdk/cli.cjs');

function invoke(cwd, bin, ...args) {
  return execFileSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
}

test('发布的 SDK 可在独立目录创建、打包、运行后台，无需安装依赖', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-sdk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  invoke(dir, cli, 'bundle', 'sdk.zip');
  const unpacked = path.join(dir, 'sdk');
  new AdmZip(path.join(dir, 'sdk.zip')).extractAllTo(unpacked);
  assert.ok(fs.existsSync(path.join(unpacked, 'workbench-sdk.cmd')));
  const standalone = path.join(unpacked, 'cli.cjs');
  invoke(dir, standalone, 'create', 'demo', 'team-tool');
  const project = path.join(dir, 'demo');
  const manifestFile = path.join(project, 'extension.json');
  fs.writeFileSync(manifestFile, '\uFEFF' + fs.readFileSync(manifestFile, 'utf8'));
  fs.writeFileSync(path.join(project, '说明.txt'), '中文资源');
  fs.mkdirSync(path.join(project, 'test'));
  fs.writeFileSync(path.join(project, 'test', 'internal.js'), 'throw new Error();');
  invoke(dir, standalone, 'pack', 'demo', 'ext.zip');
  invoke(dir, standalone, 'pack', 'demo', 'second.zip');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'ext.zip')), fs.readFileSync(path.join(dir, 'second.zip')));
  const archive = new AdmZip(path.join(dir, 'ext.zip'));
  const manifest = JSON.parse(archive.readAsText('extension.json').replace(/^\uFEFF/, ''));
  assert.equal(manifest.id, 'team-tool');
  assert.ok(archive.getEntry('workbench.js'));
  assert.equal(archive.readAsText('说明.txt'), '中文资源');
  assert.equal(archive.getEntry('test/internal.js'), null);
  assert.equal(archive.getEntry('workbench.d.ts'), null);
  const installed = path.join(dir, 'installed');
  archive.extractAllTo(installed);
  const saved = new Map();
  const result = await require(path.join(installed, manifest.backend)).run('count', '猫\r\n🪴', {
    setSetting: (key, value) => saved.set(key, value),
    progress() {}
  });
  assert.deepEqual(result, { characters: 4, lines: 2 });
  assert.equal(saved.get('recentText'), '猫\r\n🪴');
});

test('窗口桥接保留首次打开参数、传递调用和错误，忽略其他窗口', async () => {
  let onMessage;
  const sent = [];
  const origin = 'workbench://app';
  const parent = { postMessage(value, targetOrigin) {
    assert.equal(targetOrigin, origin);
    sent.push(value);
  } };
  const window = { parent, addEventListener: (_, cb) => { onMessage = cb; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../sdk/workbench.js'), 'utf8'), { window });
  const deliver = (data, source = parent, from = origin) => onMessage({ source, origin: from, data: { channel: 'dev-workbench', ...data } });
  assert.equal(sent.shift().type, 'ready');
  deliver({ type: 'open', value: { issue: 'REQ-1' } });
  const opened = [];
  const unsubscribe = window.workbench.onOpen(value => opened.push(value));
  assert.deepEqual(opened, [{ issue: 'REQ-1' }]);
  unsubscribe();
  deliver({ type: 'open', value: 'next' });
  assert.equal(opened.length, 1);
  const pending = window.workbench.chooseDirectory();
  const request = sent.shift();
  assert.equal(request.method, 'chooseDirectory');
  deliver({ type: 'response', requestId: request.requestId, value: 'ignored' }, {});
  deliver({ type: 'response', requestId: request.requestId, value: 'wrong origin' }, parent, 'https://example.invalid');
  deliver({ type: 'response', requestId: request.requestId, value: null });
  assert.equal(await pending, null);
  const failed = window.workbench.invoke('test');
  deliver({ type: 'response', requestId: sent.shift().requestId, error: '任务失败' });
  await assert.rejects(failed, /任务失败/);
});

test('工作台内置的 Electron 运行时可以直接离线创建与打包扩展', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-sdk-runtime-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  invoke(dir, cli, 'bundle', 'sdk.zip');
  new AdmZip(path.join(dir, 'sdk.zip')).extractAllTo(path.join(dir, 'sdk'));
  const electron = require('electron');
  const commands = [['create', 'project', 'from-electron'], ['pack', 'project', 'result.zip']];
  for (const args of commands) {
    if (process.platform === 'win32') {
      const line = 'sdk\\workbench-sdk.cmd "%WORKBENCH_TEST_EXECUTABLE%" ' + args.join(' ');
      execFileSync('cmd.exe', ['/d', '/s', '/c', line], {
        cwd: dir, windowsVerbatimArguments: true, env: { ...process.env, WORKBENCH_TEST_EXECUTABLE: electron }
      });
    } else {
      execFileSync(electron, [path.join('sdk', 'cli.cjs'), ...args], {
        cwd: dir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
      });
    }
  }
  const archive = new AdmZip(path.join(dir, 'result.zip'));
  assert.equal(JSON.parse(archive.readAsText('extension.json')).id, 'from-electron');
});
