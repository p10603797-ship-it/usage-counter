// node --test scripts/
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { priceOf } from './prices.mjs'

const run = promisify(execFile)
const SCAN = fileURLToPath(new URL('./scan.mjs', import.meta.url))

const response = (id, usage = {}, model = 'claude-opus-5-6') =>
  `${JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-30T00:00:00Z',
    message: { id, model, usage: { input_tokens: 100, output_tokens: 10, ...usage } },
  })}\n`

const setUp = t => {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-counter-'))
  t.after(() => fs.rmSync(config, { recursive: true, force: true }))
  const write = (name, text, flag = 'w') => {
    const file = path.join(config, 'projects', 'project', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, { flag })

    return file
  }
  const scan = async session => {
    const env = { ...process.env, CLAUDE_CONFIG_DIR: config }
    const { stdout } = await run(process.execPath, [SCAN, session], { env })
    const { session: own, lifetime } = JSON.parse(stdout)

    return { session: own.tokens, lifetime: lifetime.tokens, unpriced: lifetime.unpriced }
  }

  return { write, scan }
}

const row = {
  model: 'claude-opus-5-6', input: 0, output: 0, cacheRead: 0,
  write5m: 0, write1h: 0, webSearches: 0, isFast: false, isUsOnly: false,
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`)

test('a response is priced by kind of token, prompt length, speed and region', () => {
  near(priceOf({ ...row, input: 1e6 }), 4)
  near(priceOf({ ...row, output: 1e6 }), 20)
  near(priceOf({ ...row, cacheRead: 1e6 }), 0.2)
  near(priceOf({ ...row, write5m: 1e6 }), 5)
  near(priceOf({ ...row, write1h: 1e6 }), 8)
  near(priceOf({ ...row, output: 1e6, isFast: true }), 40)
  near(priceOf({ ...row, output: 1e6, isUsOnly: true }), 22)
  near(priceOf({ ...row, webSearches: 3 }), 0.03)
  near(priceOf({ ...row, model: 'claude-haiku-5-5', input: 100_000 }), 0.01)
  near(priceOf({ ...row, model: 'claude-haiku-5-5', input: 100_001 }), 0.0500005)
})

test('a model is found under each spelling of its id, and never guessed', () => {
  for (const model of [
    'claude-opus-4-5', 'claude-opus-4-5-20251101', 'claude-opus-4-5[1m]',
    'us.anthropic.claude-opus-4-5-20251101-v1:0', 'claude-opus-4-5@20251101',
  ]) {
    near(priceOf({ ...row, model, input: 1e6 }), 5)
  }

  near(priceOf({ ...row, model: 'claude-sonnet-4-20250514', input: 1e6 }), 3)
  near(priceOf({ ...row, model: 'claude-fable-5', cacheRead: 1e6 }), 1)
  assert.equal(priceOf({ ...row, model: 'claude-opus-9', input: 1e6 }), null)
  assert.equal(priceOf({ ...row, model: 'claude-opus-5-9', input: 1e6 }), null)
})

test('repeated and forked responses count once; subagents count for their chat', async t => {
  const { write, scan } = setUp(t)
  write('one.jsonl', response('a') + response('a') + response('b'))
  write('one/subagents/workflows/w/agent.jsonl', response('c'))
  write('two.jsonl', response('a') + response('d'))
  assert.deepEqual(await scan('one'), { session: 330, lifetime: 440, unpriced: 0 })
  assert.deepEqual(await scan('two'), { session: 220, lifetime: 440, unpriced: 0 })
  assert.deepEqual(await scan('new'), { session: 0, lifetime: 440, unpriced: 0 })
})

test('a line half written is counted once it is whole', async t => {
  const { write, scan } = setUp(t)
  const line = response('b')
  write('one.jsonl', response('a') + line.slice(0, 40))
  assert.equal((await scan('one')).session, 110)
  write('one.jsonl', line.slice(40), 'a')
  assert.equal((await scan('one')).session, 220)
  assert.equal((await scan('one')).session, 220)
})

test('lifetime survives a deleted transcript and a rewritten one', async t => {
  const { write, scan } = setUp(t)
  const file = write('one.jsonl', response('a') + response('b'))
  assert.equal((await scan('one')).lifetime, 220)
  write('one.jsonl', response('z') + response('a') + response('b') + response('c'))
  assert.equal((await scan('one')).lifetime, 440)
  fs.rmSync(file)
  assert.equal((await scan('one')).lifetime, 440)
})

test('text that looks like usage, broken lines and unknown models do no harm', async t => {
  const { write, scan } = setUp(t)
  const quoted = JSON.stringify({ type: 'user', message: { content: response('fake') } })
  const empty = JSON.stringify({ type: 'assistant', message: { id: 'x', model: '<synthetic>', usage: { input_tokens: 9 } } })
  write('one.jsonl', `${quoted}\n${empty}\n{"type":"assistant","usage"\n\n${response('a', {}, 'claude-nova-9')}`)
  assert.deepEqual(await scan('one'), { session: 110, lifetime: 110, unpriced: 1 })
})

test('chats that scan at the same moment agree', async t => {
  const { write, scan } = setUp(t)
  write('one.jsonl', Array.from({ length: 500 }, (_, i) => response(`r${i}`)).join(''))
  const results = await Promise.all(Array.from({ length: 6 }, () => scan('one')))
  assert.deepEqual(new Set(results.map(result => result.lifetime)), new Set([55_000]))
})

test('a line longer than one read, in files large enough to read in parallel', async t => {
  const { write, scan } = setUp(t)
  const long = `${JSON.stringify({ type: 'api-request-blob', body: 'x'.repeat(36 << 20) })}\n`
  write('one.jsonl', response('a') + long + response('b'))
  write('two.jsonl', long + response('c'))
  assert.deepEqual(await scan('one'), { session: 220, lifetime: 330, unpriced: 0 })
})
