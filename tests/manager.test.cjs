'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { ExtensionManager } = require('../src/main/manager.cjs');

const original = {
  id: 'text-tool', name: '工具', version: '1.0.0', apiVersion: 1,
  description: '文本测试', ui: 'ui/index.html',
};

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-manager-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manager = new ExtensionManager(root);
  const archive = path.join(root, 'candidate.zip');
  const write = (changes = {}, extra = () => {}) => {
    const manifest = { ...original, ...changes };
    const zip = new AdmZip();
    zip.addFile('extension.json', Buffer.from(JSON.stringify(manifest)));
    zip.addFile(original.ui, Buffer.from(manifest.version));
    extra(zip);
    zip.writeZip(archive);
    return archive;
  };
  return { root, manager, archive, write };
}

test('升级与单次回滚保留配置和启用状态，重启仍可读取', t => {
  const { root, manager, write } = setup(t);
  const { id, ui } = original;
  assert.deepEqual(manager.install(write()), { ...original, previousVersion: null, enabled: true });
  manager.setSetting(id, 'preferences', { language: '中文' });
  manager.setEnabled(id, false);
  const upgraded = manager.install(write({ version: '1.1.0-beta.1+build.5' }));
  assert.equal(upgraded.enabled, false);
  assert.equal(upgraded.previousVersion, '1.0.0');
  assert.throws(() => manager.resolveAsset(id, ui), /停用/);

  const reopened = new ExtensionManager(root);
  reopened.setEnabled(id, true);
  assert.equal(fs.readFileSync(reopened.resolveAsset(id, ui), 'utf8'), upgraded.version);
  assert.throws(() => reopened.install(write()), /高于/);
  const rolled = reopened.rollback(id);
  assert.equal(rolled.version, original.version);
  assert.equal(rolled.previousVersion, null);
  assert.equal(fs.readFileSync(reopened.resolveAsset(id, ui), 'utf8'), '1.0.0');
  assert.deepEqual(reopened.getSetting(id, 'preferences'), { language: '中文' });
  assert.throws(() => reopened.rollback(id), /没有可回滚/);
});

test('安装失败保留已安装的版本与资源', t => {
  const { manager, write, archive } = setup(t);
  manager.install(write());
  const before = manager.list();
  const candidates = [
    [{ apiVersion: 2 }, null],
    [{ version: '2' }, null],
    [{ backend: 'missing.cjs' }, null],
    [{ ui: '../index.html' }, null],
    [{ id: 'nul' }, null],
    [{}, zip => zip.addFile('UI/extra.txt', Buffer.from('x'))],
    [{}, zip => zip.addFile('NUL.txt', Buffer.from('x'))],
    [{}, zip => {
      zip.addFile('special', Buffer.from('ui/index.html'));
      zip.getEntry('special').attr = (0o120777 << 16) >>> 0;
    }],
  ];
  for (const [changes, extra] of candidates) {
    write({ version: '2.0.0', ...changes }, extra || (() => {}));
    assert.throws(() => manager.install(archive), /安装失败/);
    assert.deepEqual(manager.list(), before);
  }
  fs.writeFileSync(archive, '不是压缩包');
  assert.throws(() => manager.install(archive), /安装失败/);
  assert.equal(fs.readFileSync(manager.resolveAsset(original.id, original.ui), 'utf8'), '1.0.0');
  for (const invalid of ['../extension.json', '/extension.json', 'C:/extension.json', 'ui/..', 'ui\\index.html']) {
    assert.throws(() => manager.resolveAsset(original.id, invalid));
  }
});

test('各扩展配置独立并支持普通 JSON 属性名', t => {
  const { manager, write } = setup(t);
  manager.install(write());
  manager.install(write({ id: 'constructor' }));
  manager.setSetting(original.id, '__proto__', '本地配置');
  manager.setSetting('constructor', '__proto__', '另一项');
  assert.equal(manager.getSetting(original.id, '__proto__'), '本地配置');
  assert.equal(manager.getSetting('constructor', '__proto__'), '另一项');
  assert.equal(manager.getSetting('constructor', 'toString'), undefined);
  assert.throws(() => manager.setSetting('missing', 'key', true), /未找到/);
});

test('Windows 编辑器生成的字节序标记可读取，历史文件缺失时回滚保留当前版本', t => {
  const { manager, write } = setup(t);
  manager.install(write({}, zip => {
    zip.updateFile('extension.json', Buffer.from('\uFEFF' + JSON.stringify(original)));
  }));
  const oldPage = manager.resolveAsset(original.id, original.ui);
  manager.install(write({ version: '2.0.0' }));
  fs.rmSync(oldPage);
  assert.throws(() => manager.rollback(original.id), /已保留当前版本/);
  assert.equal(manager.list()[0].version, '2.0.0');
  assert.equal(fs.readFileSync(manager.resolveAsset(original.id, original.ui), 'utf8'), '2.0.0');
});

test('安装途中无法切换注册表时撤销暂存文件并保留原版本', t => {
  const { manager, write } = setup(t);
  manager.install(write());
  const before = fs.readdirSync(manager.packages);
  const update = write({ version: '2.0.0' });
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === manager.registry) throw new Error('注册表被占用');
    return rename(from, to);
  });
  assert.throws(() => manager.install(update), /注册表被占用/);
  assert.deepEqual(fs.readdirSync(manager.packages), before);
  assert.equal(manager.list()[0].version, '1.0.0');
});
