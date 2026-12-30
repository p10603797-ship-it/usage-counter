// node scan.mjs <session id>
//
// Brings the usage ledger up to date with the transcripts on this computer and
// prints the totals as JSON. The ledger keeps every response it has counted, so
// lifetime totals survive Claude Code deleting old transcripts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'

import { priceOf } from './prices.mjs'
import { readUsage } from './read-usage.mjs'

const PARALLEL_FROM = 64 << 20
const LOCK_WAIT_MS = 5 * 60_000

const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const projectsDir = path.join(configDir, 'projects')
const ledgerDir = path.join(configDir, 'usage-counter')

const openLedger = () => {
  fs.mkdirSync(ledgerDir, { recursive: true })
  const db = new DatabaseSync(path.join(ledgerDir, 'ledger.db'))
  db.exec(`
    PRAGMA busy_timeout = ${LOCK_WAIT_MS};
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY, offset INTEGER NOT NULL, tail TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS responses (
      id TEXT PRIMARY KEY, model TEXT NOT NULL, at INTEGER NOT NULL,
      input INTEGER NOT NULL, output INTEGER NOT NULL, cacheRead INTEGER NOT NULL,
      write5m INTEGER NOT NULL, write1h INTEGER NOT NULL,
      webSearches INTEGER NOT NULL, isFast INTEGER NOT NULL,
      isUsOnly INTEGER NOT NULL, usd REAL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS session_responses (
      session TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (session, id)
    ) WITHOUT ROWID;
  `)

  return db
}

const transcripts = directory => {
  let entries

  try {
    entries = fs.readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    // A folder may be cleaned up while it is being listed.
    if (error.code === 'ENOENT') {
      return []
    }

    throw error
  }

  return entries.flatMap(entry => {
    const full = path.join(directory, entry.name)

    if (entry.isDirectory()) {
      return transcripts(full)
    }

    return entry.isFile() && entry.name.endsWith('.jsonl') ? [full] : []
  })
}

// <project>/<session>.jsonl is a chat; everything in <project>/<session>/ is
// its subagents, which count towards it.
const sessionOf = file =>
  path.relative(projectsDir, file).split(path.sep)[1]?.replace(/\.jsonl$/, '')

const changedFiles = db => {
  const known = new Map(
    db.prepare('SELECT path, offset, tail FROM files').all().map(row => [row.path, row]),
  )

  return transcripts(projectsDir).flatMap(file => {
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size
    const { offset = 0, tail = '' } = known.get(file) ?? {}

    return size === undefined || size === offset ? [] : [{ path: file, offset, tail, size }]
  })
}

const readInParallel = (files, onResult) => {
  const queue = files.toSorted((a, b) => b.size - b.offset - (a.size - a.offset))
  const count = Math.min(4, Math.max(1, os.availableParallelism() >> 1), queue.length)

  const drain = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./read-worker.mjs', import.meta.url))
      const next = () => {
        const file = queue.shift()

        if (file === undefined) {
          void worker.terminate()
          resolve()
        } else {
          worker.postMessage(file)
        }
      }
      worker.on('error', reject)
      worker.on('message', result => {
        try {
          onResult(result)
          next()
        } catch (error) {
          reject(error)
        }
      })
      next()
    })

  return Promise.all(Array.from({ length: count }, drain))
}

const update = async db => {
  const saveResponse = db.prepare(`
    INSERT INTO responses VALUES (
      :id, :model, :at, :input, :output, :cacheRead, :write5m, :write1h,
      :webSearches, :isFast, :isUsOnly, :usd
    )
    ON CONFLICT (id) DO UPDATE SET
      model = excluded.model, at = excluded.at, input = excluded.input,
      output = excluded.output, cacheRead = excluded.cacheRead,
      write5m = excluded.write5m, write1h = excluded.write1h,
      webSearches = excluded.webSearches, isFast = excluded.isFast,
      isUsOnly = excluded.isUsOnly, usd = excluded.usd
    WHERE excluded.output > responses.output
  `)
  const saveSession = db.prepare('INSERT OR IGNORE INTO session_responses VALUES (?, ?)')
  const saveFile = db.prepare('INSERT OR REPLACE INTO files VALUES (?, ?, ?)')

  const save = result => {
    // An unreadable file keeps its old offset and is tried again next time.
    if (result.error !== undefined) {
      console.error(`${result.path}: ${result.error}`)

      return
    }

    const session = sessionOf(result.path)

    for (const row of result.rows) {
      saveResponse.run({
        ...row,
        isFast: Number(row.isFast),
        isUsOnly: Number(row.isUsOnly),
        usd: priceOf(row),
      })
      saveSession.run(session, row.id)
    }

    saveFile.run(result.path, result.offset, result.tail)
  }

  // Chats refresh at the same time. One holds the ledger while it reads, and the
  // others wait, then find the work already done.
  db.exec('BEGIN IMMEDIATE')

  try {
    const files = changedFiles(db)
    const bytes = files.reduce((sum, file) => sum + file.size - file.offset, 0)

    if (bytes >= PARALLEL_FROM) {
      await readInParallel(files, save)
    } else {
      for (const file of files) {
        let result

        try {
          result = readUsage(file)
        } catch (error) {
          result = { path: file.path, error: String(error) }
        }

        save(result)
      }
    }

    // A model that had no price when it was used may have one in a later version.
    const setPrice = db.prepare('UPDATE responses SET usd = ? WHERE id = ?')

    for (const row of db.prepare('SELECT * FROM responses WHERE usd IS NULL').all()) {
      const usd = priceOf(row)

      if (usd !== null) {
        setPrice.run(usd, row.id)
      }
    }

    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const SUMS = `
  COALESCE(SUM(input + output + cacheRead + write5m + write1h), 0) AS tokens,
  COALESCE(SUM(usd), 0) AS usd,
  COUNT(*) - COUNT(usd) AS unpriced
`

const totals = (db, session) => ({
  session: {
    ...db
      .prepare(`SELECT ${SUMS} FROM session_responses JOIN responses USING (id) WHERE session = ?`)
      .get(session),
  },
  lifetime: { ...db.prepare(`SELECT ${SUMS} FROM responses`).get() },
})

const db = openLedger()

try {
  await update(db)
  console.log(JSON.stringify(totals(db, process.argv[2] ?? '')))
} finally {
  db.close()
}
