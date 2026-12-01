'use strict';

async function run(command, input, ctx) {
  if (command !== 'count') throw new Error('未知命令');
  if (typeof input !== 'string') throw new TypeError('请输入文本');
  ctx.progress('正在统计…');
  await ctx.setSetting('recentText', input);
  return {
    lines: input ? input.split(/\r\n|\r|\n/).length : 0,
    characters: Array.from(input).length
  };
}

module.exports = { run };
