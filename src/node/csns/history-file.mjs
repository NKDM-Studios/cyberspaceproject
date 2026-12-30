// Persist point history in its private directory for the standalone Node server.
// meet.mjs opens this store. Do not retain registration envelopes, routes or content.
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync, mkdirSync } from 'node:fs'
import { history } from './history.mjs'

export function pointFile(dir) {
  if (!dir) return { archive: history(), close() {} }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'history.sqlite')
  if (!lstatSync(dir).isDirectory()) throw Error('Invalid point directory')
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('Invalid point history')
  }
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA secure_delete=ON')
    db.exec('CREATE TABLE IF NOT EXISTS past (id TEXT PRIMARY KEY, entry TEXT NOT NULL)')
    const put = db.prepare('INSERT OR REPLACE INTO past VALUES (?, ?)')
    const remove = db.prepare('DELETE FROM past WHERE id=?')
    const archive = history({
      change(key, row) {
        if (row) put.run(key, JSON.stringify(row))
        else remove.run(key)
      },
    })
    for (const { id, entry } of db.prepare('SELECT id,entry FROM past').all()) {
      if (!archive.restore(id, JSON.parse(entry))) remove.run(id)
    }
    return { archive, close: () => db.close() }
  } catch (error) {
    db.close()
    throw error
  }
}
