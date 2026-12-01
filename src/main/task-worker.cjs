'use strict';

const port = process.parentPort;
const pendingSettings = new Map();
let nextRequestId = 0;
let started = false;

function requestSetting(type, key, value) {
  return new Promise((resolve, reject) => {
    const requestId = ++nextRequestId;
    pendingSettings.set(requestId, { resolve, reject });
    try {
      port.postMessage({ type, requestId, key, value });
    } catch (error) {
      pendingSettings.delete(requestId);
      reject(error);
    }
  });
}

const context = {
  getSetting: key => requestSetting('getSetting', key),
  setSetting: (key, value) => requestSetting('setSetting', key, value),
  progress: text => port.postMessage({ type: 'progress', text: String(text) }),
};

port.on('message', async ({ data: message }) => {
  if (message.type === 'settingReply') {
    const request = pendingSettings.get(message.requestId);
    if (!request) return;
    pendingSettings.delete(message.requestId);
    if (message.error) request.reject(new Error(message.error));
    else request.resolve(message.value);
  }
  if (message.type === 'run' && !started) {
    started = true;
    try {
      const backend = require(message.backend);
      if (typeof backend.run !== 'function') throw new Error('后台入口须导出 run 方法。');
      const value = await backend.run(message.command, message.input, context);
      port.postMessage({ type: 'done', value });
    } catch (error) {
      port.postMessage({ type: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }
});
