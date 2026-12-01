'use strict';

const path = require('node:path');

function launchWorker(id) {
  const { app, utilityProcess } = require('electron');
  const appPath = app.getAppPath();
  const script = appPath.endsWith('.asar')
    ? path.join(appPath + '.unpacked', 'src/main/task-worker.cjs')
    : path.join(__dirname, 'task-worker.cjs');
  return utilityProcess.fork(script, [], {
    serviceName: '扩展后台 ' + id,
    stdio: 'ignore',
  });
}

class TaskRunner {
  constructor(manager, launch = launchWorker) {
    this.manager = manager;
    this.launch = launch;
    this.jobs = new Map();
    manager.on('change', ({ id, type }) => {
      if (type !== 'enable') this.stop(id);
    });
  }

  async invoke(id, command, input, onProgress = () => {}) {
    if (typeof command !== 'string' || !command.trim()) throw new Error('后台命令不能为空。');
    if (this.jobs.has(id)) throw new Error('此扩展已有任务正在执行。');
    const extension = this.manager.list().find(item => item.id === id);
    if (!extension?.enabled) throw new Error('扩展不存在或已停用。');
    if (!extension.backend) throw new Error('此扩展没有后台入口。');
    const backend = this.manager.resolveAsset(id, extension.backend);
    const worker = this.launch(id);
    return new Promise((resolve, reject) => {
      // Look up the job by identity so late messages from a cancelled worker cannot affect its successor.
      const finish = (error, value) => {
        if (this.jobs.get(id) !== job) return;
        this.jobs.delete(id);
        try { worker.kill(); } catch { /* The process may already have exited. */ }
        if (error) reject(error);
        else resolve(value);
      };
      const job = { cancel: () => finish(new Error('扩展任务已取消。')) };
      this.jobs.set(id, job);
      worker.once('exit', code => finish(new Error('扩展后台意外退出，退出码 ' + code + '。')));
      worker.once('error', error => finish(new Error('扩展后台启动失败：' + error.message)));
      worker.on('message', message => {
        if (this.jobs.get(id) !== job || !message) return;
        try {
          switch (message.type) {
            case 'progress':
              onProgress(String(message.text));
              break;
            case 'getSetting':
            case 'setSetting': {
              let reply;
              try {
                const value = message.type === 'getSetting'
                  ? this.manager.getSetting(id, message.key)
                  : this.manager.setSetting(id, message.key, message.value);
                reply = { value };
              } catch (error) {
                reply = { error: error.message };
              }
              worker.postMessage({ type: 'settingReply', requestId: message.requestId, ...reply });
              break;
            }
            case 'done':
              finish(null, message.value);
              break;
            case 'failed':
              finish(new Error('扩展任务失败：' + message.error));
              break;
          }
        } catch (error) {
          finish(error);
        }
      });
      worker.once('spawn', () => {
        if (this.jobs.get(id) !== job) {
          worker.kill();
          return;
        }
        try {
          worker.postMessage({ type: 'run', backend, command, input });
        } catch (error) {
          finish(error);
        }
      });
    });
  }

  stop(id) {
    this.jobs.get(id)?.cancel();
  }

  stopAll() {
    for (const job of this.jobs.values()) job.cancel();
  }
}

module.exports = { TaskRunner };
