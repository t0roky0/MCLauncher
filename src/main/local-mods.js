'use strict';

const fs = require('fs');
const path = require('path');

// Copy only explicitly dropped files. Existing enabled or disabled mods are
// never replaced, and one bad file does not discard the rest of the batch.
async function importFiles(dir, files) {
  if (!Array.isArray(files) || !files.length || files.length > 256)
    throw new Error('Drop between 1 and 256 mod files.');
  await fs.promises.mkdir(dir, { recursive: true });
  const existing = new Set((await fs.promises.readdir(dir)).map(name => name.toLowerCase().replace(/\.disabled$/, '')));
  const result = { added: [], skipped: [], rejected: [] };
  for (const source of files) {
    const name = typeof source === 'string' ? path.basename(source) : '';
    try {
      if (typeof source !== 'string' || source.length > 32767 || !path.isAbsolute(source) || !/\.jar(\.disabled)?$/i.test(name))
        throw new Error('Expected a .jar mod file.');
      const stat = await fs.promises.stat(source);
      if (!stat.isFile()) throw new Error('Folders cannot be imported as mods.');
      const key = name.toLowerCase().replace(/\.disabled$/, '');
      if (existing.has(key)) {
        result.skipped.push(name);
        continue;
      }
      const handle = await fs.promises.open(source, 'r');
      try {
        const header = Buffer.alloc(4);
        const { bytesRead } = await handle.read(header, 0, 4, 0);
        if (bytesRead !== 4 || header.readUInt32LE(0) !== 0x04034b50)
          throw new Error('This file is not a JAR archive.');
      } finally {
        await handle.close();
      }
      await fs.promises.copyFile(source, path.join(dir, name), fs.constants.COPYFILE_EXCL);
      existing.add(key);
      result.added.push(name);
    } catch (error) {
      if (error.code === 'EEXIST') result.skipped.push(name);
      else result.rejected.push({ file: name, error: error.message });
    }
  }
  return result;
}

module.exports = { importFiles };
