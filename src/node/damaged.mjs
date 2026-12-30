// Handles a setting that can no longer be read. The owner may choose again, but the old bytes are
// kept beside the file first. Nothing happens before that choice. A file written by a newer program
// is not damaged: its reader decides that before calling this module.
import fs from 'node:fs'

export function setAside(file) {
  const s = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!s) return null
  if (!s.isFile() || s.nlink !== 1) throw Error('Not a plain file')
  for (let n = 1; n < 100; n++) {
    const copy = file + '.damaged' + (n === 1 ? '' : '-' + n)
    try {
      fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      if (error.code === 'EEXIST') continue
      throw error
    }
    const fd = fs.openSync(copy, 'r+')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    return copy
  }
  throw Error('Too many damaged copies')
}
