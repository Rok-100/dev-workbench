'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { inflateRawSync, crc32 } = require('node:zlib');
const AdmZip = require('adm-zip');
const semver = require('semver');

const MiB = 1024 * 1024;
const deviceName = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu;
const forbidden = /[\x00-\x1f<>:"\\|?*]/u;

function safeRelativePath(value) {
  if (typeof value !== 'string' || value.length > 1024) throw new Error('扩展包路径无效。');
  for (const part of value.split('/')) {
    if (!part || Buffer.byteLength(part) > 255 || part.endsWith('.') || part.endsWith(' ') ||
        deviceName.test(part) || forbidden.test(part)) {
      throw new Error('扩展包包含无效或不兼容 Windows 的路径。');
    }
  }
  return value;
}

function validManifest(data) {
  if (!data || data.apiVersion !== 1) throw new Error('不支持此扩展的接口版本，当前支持版本 1。');
  if (typeof data.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(data.id) || deviceName.test(data.id)) {
    throw new Error('扩展标识无效。');
  }
  const parsed = typeof data.version === 'string' && semver.parse(data.version);
  const canonical = parsed && parsed.version + (parsed.build.length ? '+' + parsed.build.join('.') : '');
  if (!parsed || data.version !== canonical) throw new Error('扩展版本须使用标准语义化版本。');
  if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 128 ||
      typeof data.description !== 'string' || data.description.length > 4096) {
    throw new Error('扩展名称或说明无效。');
  }
  const { id, name, version, apiVersion, description } = data;
  const ui = safeRelativePath(data.ui);
  if (!/\.html$/i.test(ui)) throw new Error('扩展界面入口须为 HTML 文件。');
  const result = { id, name, version, apiVersion, description, ui };
  if (data.backend !== undefined) {
    result.backend = safeRelativePath(data.backend);
    if (!/\.cjs$/i.test(result.backend)) throw new Error('扩展后台入口须为 .cjs 文件。');
  }
  return result;
}

function indexArchive(zip) {
  const count = zip.getEntryCount();
  if (count === 0 || count > 4096) throw new Error('扩展包的文件数量无效。');
  const entries = zip.getEntries();
  const files = new Set();
  const paths = new Map();
  let totalSize = 0;
  for (const entry of entries) {
    const name = safeRelativePath(entry.isDirectory ? entry.entryName.replace(/\/$/, '') : entry.entryName);
    // Treat paths as Windows would even when the package is inspected on macOS.
    const parts = name.split('/');
    for (let i = 0; i < parts.length; i++) {
      const full = parts.slice(0, i + 1).join('/');
      const key = full.normalize('NFC').toUpperCase();
      const exact = i === parts.length - 1;
      const isFile = exact && !entry.isDirectory;
      const existing = paths.get(key);
      if (existing && (existing.full !== full || existing.isFile || isFile || (exact && existing.explicit))) {
        throw new Error('扩展包内存在冲突或重复的文件路径。');
      }
      if (!existing || exact) paths.set(key, { full, isFile, explicit: exact });
    }
    const fileType = (entry.attr >>> 16) & 0o170000;
    if ((entry.attr & 0x400) || (fileType && fileType !== (entry.isDirectory ? 0o040000 : 0o100000))) {
      throw new Error('扩展包只支持普通文件和目录。');
    }
    const { flags, method, size } = entry.header;
    if ((flags & 1) || ![0, 8].includes(method)) throw new Error('不支持此扩展包的加密或压缩方式。');
    if (entry.isDirectory && size !== 0) throw new Error('扩展包目录记录无效。');
    totalSize += size;
    if (size > 32 * MiB || totalSize > 128 * MiB) throw new Error('扩展包解压后超出大小限制。');
    if (!entry.isDirectory) files.add(name);
  }
  if (!files.has('extension.json')) throw new Error('扩展包根目录缺少 extension.json。');
  return { files, entries };
}

function readEntry(entry) {
  const header = entry.header;
  const compressed = entry.getCompressedData();
  const data = header.method === 0 ? compressed :
    inflateRawSync(compressed, { maxOutputLength: Math.max(1, header.size) });
  if (compressed.length !== header.compressedSize || data.length !== header.size || crc32(data) !== header.crc) {
    throw new Error('扩展包文件校验失败。');
  }
  return data;
}

function parseManifest(text) {
  return validManifest(JSON.parse(text.replace(/^\uFEFF/, '')));
}

function packageDirectory(packages, release) {
  if (!/^pkg-[a-zA-Z0-9]{6}$/.test(release.directory)) throw new Error('扩展版本目录无效。');
  return path.join(packages, release.directory);
}

function releaseAsset(packages, release, relativePath) {
  const root = fs.realpathSync(packageDirectory(packages, release));
  if (path.dirname(root) !== fs.realpathSync(packages)) throw new Error('扩展版本目录无效。');
  const asset = fs.realpathSync(path.join(root, safeRelativePath(relativePath)));
  const relative = path.relative(root, asset);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
      !fs.statSync(asset).isFile()) throw new Error('无效的扩展资源。');
  return asset;
}

function readObject(filename) {
  let data;
  try {
    data = fs.readFileSync(filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const result = JSON.parse(data);
  if (!result || Array.isArray(result) || typeof result !== 'object') throw new Error('工作台数据文件无效。');
  return result;
}

function writeObject(filename, value) {
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', flag: 'wx', flush: true });
    fs.renameSync(temporary, filename);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function publicRecord(record) {
  return { ...record.active.manifest, enabled: record.enabled, previousVersion: record.previous?.manifest.version ?? null };
}

function recordFor(registry, id) {
  if (!Object.hasOwn(registry, id)) throw new Error('未找到此扩展。');
  return registry[id];
}

function checkSettingKey(key) {
  if (typeof key !== 'string' || !key || key.length > 256) throw new Error('配置键无效。');
}

class ExtensionManager extends EventEmitter {
  constructor(userDataBasePath) {
    super();
    this.packages = path.join(userDataBasePath, 'extensions', 'packages');
    this.settings = path.join(userDataBasePath, 'extensions', 'settings');
    this.registry = path.join(userDataBasePath, 'extensions', 'registry.json');
    fs.mkdirSync(this.packages, { recursive: true });
    fs.mkdirSync(this.settings, { recursive: true });
  }

  list() {
    return Object.values(readObject(this.registry)).map(publicRecord);
  }

  install(zipPath) {
    const stat = fs.statSync(zipPath);
    if (!stat.isFile() || stat.size > 64 * MiB) throw new Error('扩展包须为不超过 64 MiB 的文件。');
    let staging;
    let manifest;
    let registry;
    let previous;
    try {
      const zip = new AdmZip(zipPath);
      const { files, entries } = indexArchive(zip);
      manifest = parseManifest(readEntry(zip.getEntry('extension.json')).toString('utf8'));
      if (!files.has(manifest.ui) || (manifest.backend && !files.has(manifest.backend))) {
        throw new Error('扩展包缺少声明的入口文件。');
      }
      registry = readObject(this.registry);
      previous = Object.hasOwn(registry, manifest.id) ? registry[manifest.id] : null;
      if (previous && !semver.gt(manifest.version, previous.active.manifest.version)) {
        throw new Error('安装升级包时，扩展版本须高于当前版本。');
      }
      staging = fs.mkdtempSync(path.join(this.packages, 'pkg-'));
      for (const entry of entries) {
        const target = path.join(staging, entry.entryName);
        if (entry.isDirectory) {
          fs.mkdirSync(target, { recursive: true });
        } else {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, readEntry(entry), { flag: 'wx' });
        }
      }
      registry[manifest.id] = {
        active: { directory: path.basename(staging), manifest },
        previous: previous?.active ?? null,
        enabled: previous?.enabled ?? true,
      };
      // The complete package becomes visible in one registry rename.
      writeObject(this.registry, registry);
    } catch (error) {
      if (staging) fs.rmSync(staging, { recursive: true, force: true });
      throw new Error('扩展包安装失败：' + error.message, { cause: error });
    }
    this.emit('change', { id: manifest.id, type: 'install' });
    this.discard(previous?.previous);
    return publicRecord(registry[manifest.id]);
  }

  setEnabled(id, enabled) {
    if (typeof enabled !== 'boolean') throw new Error('启用状态无效。');
    const registry = readObject(this.registry);
    const record = recordFor(registry, id);
    if (record.enabled !== enabled) {
      record.enabled = enabled;
      writeObject(this.registry, registry);
      this.emit('change', { id, type: enabled ? 'enable' : 'disable' });
    }
    return publicRecord(record);
  }

  rollback(id) {
    const registry = readObject(this.registry);
    const record = recordFor(registry, id);
    if (!record.previous) throw new Error('没有可回滚的版本。');
    // A partial backup restore or external cleanup can leave the old copy incomplete.
    try {
      const oldFile = releaseAsset(this.packages, record.previous, 'extension.json');
      const old = parseManifest(fs.readFileSync(oldFile, 'utf8'));
      if (old.id !== id || old.version !== record.previous.manifest.version ||
          old.ui !== record.previous.manifest.ui || old.backend !== record.previous.manifest.backend) {
        throw new Error('历史版本与清单记录不一致。');
      }
      releaseAsset(this.packages, record.previous, old.ui);
      if (old.backend) releaseAsset(this.packages, record.previous, old.backend);
    } catch (error) {
      throw new Error('历史版本无效，已保留当前版本：' + error.message, { cause: error });
    }
    const replaced = record.active;
    record.active = record.previous;
    record.previous = null;
    writeObject(this.registry, registry);
    this.emit('change', { id, type: 'rollback' });
    this.discard(replaced);
    return publicRecord(record);
  }

  discard(release) {
    if (release) {
      try {
        fs.rmSync(packageDirectory(this.packages, release), { recursive: true, force: true });
      } catch {
        // A Windows process can still hold a file open. Its directory is no longer referenced.
      }
    }
  }

  resolveAsset(id, relativePath) {
    const record = recordFor(readObject(this.registry), id);
    if (!record.enabled) throw new Error('扩展已停用。');
    return releaseAsset(this.packages, record.active, relativePath);
  }

  getSetting(id, key) {
    recordFor(readObject(this.registry), id);
    checkSettingKey(key);
    const values = readObject(path.join(this.settings, id + '.json'));
    return Object.hasOwn(values, key) ? values[key] : undefined;
  }

  setSetting(id, key, value) {
    recordFor(readObject(this.registry), id);
    checkSettingKey(key);
    if (value === undefined) throw new Error('配置值须可保存为 JSON。');
    const file = path.join(this.settings, id + '.json');
    const values = readObject(file);
    Object.defineProperty(values, key, { value, writable: true, enumerable: true, configurable: true });
    writeObject(file, values);
  }
}

module.exports = { ExtensionManager };
