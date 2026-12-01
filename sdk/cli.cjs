#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeZip } = require('./zip.cjs');

const usage = [
  '开发工作台扩展 SDK v1 · Node.js 22 LTS 或更高版本',
  '  node cli.cjs create <工程目录> [扩展标识]',
  '  node cli.cjs pack <扩展目录> <输出.zip>',
  '  node cli.cjs bundle <SDK输出.zip>'
].join('\n');

const deviceName = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
const ignoredDirs = new Set(['node_modules', 'test', 'tests', '__tests__', 'coverage']);
const sdkFiles = ['workbench-sdk.cmd', 'cli.cjs', 'zip.cjs', 'workbench.js', 'workbench.d.ts', 'README.md'];

function readManifest(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) && !deviceName.test(id);
}

function validVersion(version) {
  if (typeof version !== 'string' || version.length > 256) return false;
  const parts = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  return !!parts && parts.slice(1, 4).every(n => Number.isSafeInteger(Number(n)))
    && !(parts[4] || '').split('.').some(n => /^0\d+$/.test(n));
}

function checkFileName(name, fullName) {
  if (fullName.length > 1024 || Buffer.byteLength(name) > 255) throw new Error('包内路径过长：' + fullName);
  if (/[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) || deviceName.test(name)) {
    throw new Error('无法在 Windows 安装此文件名：' + name);
  }
}

function fileEntry(name, file) {
  return {
    name,
    read: () => {
      if (fs.statSync(file).size > 32 * 1024 * 1024) throw new Error('文件超过 32 MiB：' + name);
      return fs.readFileSync(file);
    }
  };
}

function collect(dir, prefix, skip) {
  const files = [];
  const seen = new Set();
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + item.name;
    const full = path.join(dir, item.name);
    if (skip?.(item, full, name)) continue;
    checkFileName(item.name, name);
    const normalized = item.name.normalize('NFC').toUpperCase();
    if (seen.has(normalized)) throw new Error('文件名在 Windows 上冲突：' + name);
    seen.add(normalized);
    if (item.isDirectory()) files.push(...collect(full, name + '/', skip));
    else if (item.isFile()) files.push(fileEntry(name, full));
    else throw new Error('扩展包仅支持普通文件和目录：' + name);
  }
  return files;
}

function validateManifest(manifest, files) {
  if (!manifest || !validId(manifest.id)) throw new Error('扩展标识应为 1–64 个小写字母、数字或连字符，使用字母或数字开头');
  if (!validVersion(manifest.version)) throw new Error('扩展版本必须符合语义化版本规范，例如 1.0.0');
  if (manifest.apiVersion !== 1) throw new Error('当前 SDK 支持的 apiVersion 为 1');
  if (typeof manifest.name !== 'string' || !manifest.name.trim() || manifest.name.length > 128) {
    throw new Error('扩展名称应为 1–128 个字符');
  }
  if (typeof manifest.description !== 'string' || manifest.description.length > 4096) {
    throw new Error('扩展描述应为不超过 4096 个字符的字符串');
  }
  const names = new Set(files.map(file => file.name));
  for (const [field, suffix] of [['ui', '.html'], ['backend', '.cjs']]) {
    if (field === 'backend' && !(field in manifest)) continue;
    const entry = manifest[field];
    if (typeof entry !== 'string' || !entry.toLowerCase().endsWith(suffix) || !names.has(entry)) {
      throw new Error('清单 ' + field + ' 必须指向包内的 ' + suffix + ' 文件');
    }
  }
}

function writeFiles(output, entries) {
  entries.sort((left, right) => Buffer.compare(Buffer.from(left.name), Buffer.from(right.name)));
  writeZip(output, entries);
}

function create(dir, idArg) {
  const destination = path.resolve(dir);
  const id = idArg ?? path.basename(destination);
  if (!validId(id)) throw new Error('请指定有效的扩展标识，例如 team-tool');
  if (fs.existsSync(destination) && fs.readdirSync(destination).length !== 0) {
    throw new Error('工程目录已有文件，请选择空目录');
  }
  fs.mkdirSync(destination, { recursive: true });
  fs.cpSync(path.join(__dirname, 'template'), destination, { recursive: true });
  const manifestPath = path.join(destination, 'extension.json');
  const manifest = readManifest(manifestPath);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, id, name: id }, null, 2) + '\n');
  fs.copyFileSync(path.join(__dirname, 'workbench.d.ts'), path.join(destination, 'workbench.d.ts'));
  console.log('已创建扩展工程 ' + destination);
}

function pack(dir, output) {
  const source = path.resolve(dir);
  const destination = path.resolve(output);
  if (path.extname(destination).toLowerCase() !== '.zip') throw new Error('输出文件应使用 .zip 扩展名');
  const manifestFile = path.join(source, 'extension.json');
  if (!fs.lstatSync(manifestFile).isFile()) throw new Error('extension.json 必须是普通文件');
  const manifest = readManifest(manifestFile);
  const files = collect(source, '', (item, full) => {
    if (full === destination || item.name.startsWith('.')) return true;
    if (item.isDirectory()) return ignoredDirs.has(item.name);
    return /^(?:README(?:\..*)?|package-lock\.json|tsconfig\.json)$/i.test(item.name)
      || /\.d\.ts$|\.(?:test|spec)\.(?:[mc]?[jt]sx?)$/.test(item.name);
  });
  if (files.some(file => file.name.toLowerCase() === 'workbench.js')) {
    throw new Error('workbench.js 由 SDK 打包时提供，请移除工程根目录下的同名文件');
  }
  validateManifest(manifest, files);
  files.push(fileEntry('workbench.js', path.join(__dirname, 'workbench.js')));
  writeFiles(destination, files);
  console.log('已生成扩展包 ' + destination);
}

function bundle(output) {
  if (path.extname(output).toLowerCase() !== '.zip') throw new Error('输出文件应使用 .zip 扩展名');
  const files = sdkFiles.map(name => fileEntry(name, path.join(__dirname, name)));
  files.push(...collect(path.join(__dirname, 'template'), 'template/'));
  writeFiles(output, files);
  console.log('已生成离线开发套件 ' + path.resolve(output));
}

function main([command, ...args]) {
  if (command === 'create' && args.length >= 1 && args.length <= 2) create(...args);
  else if (command === 'pack' && args.length === 2) pack(...args);
  else if (command === 'bundle' && args.length === 1) bundle(...args);
  else if (!command || command === '--help' || command === '-h') console.log(usage);
  else throw new Error(usage);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { create, pack, bundle };
