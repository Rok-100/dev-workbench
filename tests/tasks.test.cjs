'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { TaskRunner } = require('../src/main/tasks.cjs');

// Exercise the production worker script with the same message events as Electron's parentPort.
function launchThread() {
  const source = `
    const { parentPort, workerData } = require('node:worker_threads');
    process.parentPort = {
      on: (name, fn) => parentPort.on(name, data => fn({ data })),
      postMessage: value => parentPort.postMessage(value),
    };
    require(workerData);
  `;
  const worker = new Worker(source, { eval: true, workerData: require.resolve('../src/main/task-worker.cjs') });
  worker.once('online', () => worker.emit('spawn'));
  worker.kill = () => { void worker.terminate(); };
  return worker;
}

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-tasks-'));
  const backend = path.join(root, 'backend.cjs');
  fs.writeFileSync(backend, `
    exports.run = async (command, input, ctx) => {
      if (command === 'wait') {
        ctx.progress('等待中');
        return new Promise(() => {});
      }
      if (command === 'crash') process.exit(17);
      if (command === 'fail') throw new Error('示例错误');
      await ctx.setSetting('value', input);
      ctx.progress('已保存');
      return ctx.getSetting('value');
    };
  `);
  const manager = new EventEmitter();
  manager.list = () => [{ id: 'tool', enabled: true, backend: 'backend.cjs' }];
  manager.resolveAsset = () => backend;
  const values = new Map();
  manager.getSetting = (id, key) => values.get(id + ':' + key);
  manager.setSetting = (id, key, value) => { values.set(id + ':' + key, value); };
  const tasks = new TaskRunner(manager, launchThread);
  t.after(() => {
    tasks.stopAll();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { manager, tasks };
}

test('工作进程执行任务、报告进度、按扩展读写配置，崩溃后能再次调用', async t => {
  const { tasks, manager } = setup(t);
  const progress = [];
  assert.deepEqual(await tasks.invoke('tool', 'echo', { n: 3 }, msg => progress.push(msg)), { n: 3 });
  assert.deepEqual(progress, ['已保存']);
  assert.deepEqual(manager.getSetting('tool', 'value'), { n: 3 });
  await assert.rejects(tasks.invoke('tool', 'fail'), /示例错误/);
  await assert.rejects(tasks.invoke('tool', 'crash'), /17/);
  assert.equal(await tasks.invoke('tool', 'echo', 7), 7);
});

test('防止重复执行，在停用、升级或回滚时取消正在运行的任务', async t => {
  const { tasks, manager } = setup(t);
  for (const type of ['disable', 'install', 'rollback']) {
    const updates = new EventEmitter();
    const ready = once(updates, 'progress');
    const running = tasks.invoke('tool', 'wait', null, () => updates.emit('progress'));
    await ready;
    await assert.rejects(tasks.invoke('tool', 'echo', 1), /正在执行/);
    manager.emit('change', { id: 'tool', type });
    await assert.rejects(running, /取消/);
  }
  assert.equal(await tasks.invoke('tool', 'echo', true), true);
});
