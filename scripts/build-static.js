import { mkdir, mkdtemp, rename, rm, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { catalogueModules, verifyContent } from './content/index.js'

const state = resolve('.relinguapp')
const lock = join(state, 'static-build.lock')
const destination = resolve('dist')

await mkdir(state, { recursive: true })
await mkdir(lock)
let staging
let preserveStaging = false

try {
  staging = await mkdtemp(join(state, 'static-build-'))
  const candidate = join(staging, 'site')
  const previous = join(staging, 'previous')
  await build({ build: { outDir: candidate, emptyOutDir: true } })
  const catalogue = await verifyContent(join(candidate, 'content'))

  let hadPrevious = true
  try {
    await rename(destination, previous)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    hadPrevious = false
  }

  try {
    await rename(candidate, destination)
  } catch (error) {
    if (hadPrevious) {
      preserveStaging = true
      await rename(previous, destination).catch((restoreError) => {
        throw new AggregateError([error, restoreError], `Previous build available at ${previous}`)
      })
      preserveStaging = false
    }
    throw error
  }

  console.log(`Verified ${catalogueModules(catalogue).length} module(s) in static release ${catalogue.releaseId}`)
} finally {
  try {
    if (staging && !preserveStaging) await rm(staging, { recursive: true, force: true })
  } finally {
    await rmdir(lock)
  }
}
