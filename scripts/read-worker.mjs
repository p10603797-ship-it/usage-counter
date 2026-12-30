import { parentPort } from 'node:worker_threads'

import { readUsage } from './read-usage.mjs'

parentPort.on('message', file => {
  try {
    parentPort.postMessage(readUsage(file))
  } catch (error) {
    parentPort.postMessage({ path: file.path, error: String(error) })
  }
})
