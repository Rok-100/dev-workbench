'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { crc32, deflateRawSync } = require('node:zlib');

// Both headers use a fixed DOS date (1980-01-01). Identical input produces identical archives.
const dosDate = 33;
const utf8 = 0x0800;
const MiB = 1024 * 1024;

function writeZip(output, files) {
  if (files.length > 4096) throw new Error('扩展包最多包含 4096 项');
  const chunks = [];
  const directory = [];
  let offset = 0;
  let totalSize = 0;

  for (const { name, read } of files) {
    const nameBytes = Buffer.from(name);
    const contents = read();
    totalSize += contents.length;
    if (contents.length > 32 * MiB || totalSize > 128 * MiB) {
      throw new Error('单个文件上限为 32 MiB，扩展解包总大小上限为 128 MiB');
    }
    if (nameBytes.length > 0xffff) throw new Error('文件路径过长');
    const compressed = deflateRawSync(contents);
    const checksum = crc32(contents);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(utf8, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(contents.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    chunks.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + compressed.length;
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  if (offset + directorySize + end.length > 64 * MiB) throw new Error('压缩包上限为 64 MiB');

  const destination = path.resolve(output);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temp = path.join(path.dirname(destination), '.' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, Buffer.concat([...chunks, ...directory, end]), { flag: 'wx' });
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

module.exports = { writeZip };
