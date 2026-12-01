'use strict';
const input = document.querySelector('#input');
const result = document.querySelector('output');
const button = document.querySelector('button');
const api = window.workbench;

api.onProgress(message => { result.textContent = message; });
api.getSetting('recentText').then(saved => {
  if (!input.value && typeof saved === 'string') input.value = saved;
}).catch(error => { result.textContent = error.message; });

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const { lines, characters } = await api.invoke('count', input.value);
    result.textContent = '共 ' + lines + ' 行，' + characters + ' 个字符';
  } catch (error) {
    result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
