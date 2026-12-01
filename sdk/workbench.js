(() => {
  'use strict';
  const channel = 'dev-workbench';
  const hostOrigin = 'workbench://app';
  const pending = new Map();
  const listeners = { open: new Set(), progress: new Set() };
  let sequence = 0;
  let opened = false;
  let openInput;

  function send(message) {
    window.parent.postMessage({ channel, ...message }, hostOrigin);
  }

  function request(method, args) {
    if (window.parent === window) return Promise.reject(new Error('请在开发工作台中打开扩展'));
    const requestId = String(++sequence);
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      try {
        send({ type: 'request', requestId, method, args });
      } catch (error) {
        pending.delete(requestId);
        reject(error);
      }
    });
  }

  function subscribe(event, listener) {
    if (typeof listener !== 'function') throw new TypeError('订阅回调必须是函数');
    const group = listeners[event];
    group.add(listener);
    if (event === 'open' && opened) {
      listener(openInput);
    }
    return () => group.delete(listener);
  }

  window.addEventListener('message', event => {
    const message = event.data;
    if (event.source !== window.parent || event.origin !== hostOrigin || !message || message.channel !== channel) return;
    if (message.type === 'response') {
      const entry = pending.get(message.requestId);
      if (!entry) return;
      pending.delete(message.requestId);
      if (typeof message.error === 'string') entry.reject(new Error(message.error));
      else entry.resolve(message.value);
    } else if (message.type === 'open' || message.type === 'progress') {
      if (message.type === 'open') {
        opened = true;
        openInput = message.value;
      }
      for (const callback of listeners[message.type]) callback(message.value);
    }
  });

  window.workbench = Object.freeze({
    invoke: (...args) => request('invoke', args),
    getSetting: (...args) => request('getSetting', args),
    setSetting: (...args) => request('setSetting', args),
    chooseDirectory: () => request('chooseDirectory', []),
    copyText: (...args) => request('copyText', args),
    openTool: (...args) => request('openTool', args),
    onOpen: listener => subscribe('open', listener),
    onProgress: listener => subscribe('progress', listener)
  });
  if (window.parent !== window) send({ type: 'ready' });
})();
