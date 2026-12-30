import { hash } from 'node:crypto'
import fs from 'node:fs'

const CHUNK = 16 << 20
const NEWLINE = 10
// Enough to hold a line's own ids: lines often end in the same words.
const TAIL = 4096
const IS_ASSISTANT = Buffer.from('"type":"assistant"')
const HAS_USAGE = Buffer.from('"usage"')

// Most of a transcript is request bodies, megabytes to a line, so a line is
// parsed only once its bytes say it is a response that reports usage.
const usageOf = line => {
  if (!line.includes(IS_ASSISTANT) || !line.includes(HAS_USAGE)) {
    return null
  }

  let entry

  try {
    entry = JSON.parse(line.toString('utf8'))
  } catch {
    return null
  }

  const { message, type } = entry
  const usage = message?.usage

  if (type !== 'assistant' || !usage || !message.id || message.model === '<synthetic>') {
    return null
  }

  const written = usage.cache_creation_input_tokens ?? 0
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0

  return {
    id: message.id,
    model: message.model ?? 'unknown',
    at: Date.parse(entry.timestamp) || 0,
    input: usage.input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    // Whatever names no lifetime was written for five minutes, the default.
    write5m: Math.max(0, written - write1h),
    write1h,
    webSearches: usage.server_tool_use?.web_search_requests ?? 0,
    isFast: usage.speed === 'fast',
    isUsOnly: usage.inference_geo === 'us',
  }
}

const readAt = (fd, start, length) => {
  const bytes = Buffer.allocUnsafe(length)
  const count = fs.readSync(fd, bytes, 0, length, start)

  return bytes.subarray(0, count)
}

const tailAt = (fd, offset) =>
  hash('sha256', readAt(fd, Math.max(0, offset - TAIL), Math.min(TAIL, offset)))

/**
 * Reads the usage in the whole lines of `path` between `offset` and `size`.
 *
 * Transcripts only grow, so the next read starts where this one stopped. If the
 * bytes before `offset` are not the ones last seen, the file was rewritten and
 * is read again from its start.
 */
export const readUsage = ({ path, offset, size, tail }) => {
  const fd = fs.openSync(path, 'r')

  try {
    const isSameFile = offset <= size && tailAt(fd, offset) === tail
    let position = isSameFile ? offset : 0
    let end = position
    let pieces = []
    // A response is written once per content block, with the same usage each time.
    const rows = new Map()

    while (position < size) {
      const chunk = readAt(fd, position, Math.min(CHUNK, size - position))

      if (chunk.length === 0) {
        break
      }

      let start = 0

      for (
        let stop = chunk.indexOf(NEWLINE);
        stop !== -1;
        stop = chunk.indexOf(NEWLINE, start)
      ) {
        pieces.push(chunk.subarray(start, stop))
        const row = usageOf(pieces.length === 1 ? pieces[0] : Buffer.concat(pieces))

        if (row !== null && row.output >= (rows.get(row.id)?.output ?? 0)) {
          rows.set(row.id, row)
        }

        pieces = []
        start = stop + 1
        end = position + start
      }

      if (start < chunk.length) {
        pieces.push(chunk.subarray(start))
      }

      position += chunk.length
    }

    return { path, offset: end, tail: tailAt(fd, end), rows: [...rows.values()] }
  } finally {
    fs.closeSync(fd)
  }
}
