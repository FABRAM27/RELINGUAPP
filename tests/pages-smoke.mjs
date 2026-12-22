import assert from 'node:assert/strict'
import { appendFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const [site, expectedRelease] = process.argv.slice(2)
const home = new URL(site.endsWith('/') ? site : site + '/')
const catalogueUrl = new URL('content/catalogue.json', home).href
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
})

async function openDetails(details) {
  const summary = details.locator(':scope > summary')
  if (await summary.count() && !await details.evaluate(node => node.open)) await summary.click()
}

async function openStudyPlayer(page, lesson) {
  const player = page.locator('audio:visible').first()
  if (await player.count()) return player

  const inventory = lesson.sections.find(section => section.role === 'newInventory')
  if (!inventory) return null
  const section = page.locator(`[id="${inventory.id}"]`)
  if (await section.count()) await openDetails(section)
  const tables = lesson.blocks.filter(block =>
    inventory.blockIds.includes(block.id) && block.type === 'inventoryTable')
  for (const { id } of tables) {
    const table = page.locator(`[id="${id}"]`)
    if (await table.count()) {
      await openDetails(table)
      await table.locator('table').waitFor()
    }
    if (await player.count()) return player
  }
  return null
}

async function verifySite() {
  const page = await browser.newPage()
  const [response] = await Promise.all([
    page.waitForResponse(catalogueUrl),
    page.goto(home.href),
  ])
  assert.ok(response.ok(), `Catalogue returned HTTP ${response.status()}`)
  const catalogue = await response.json()
  assert.equal(catalogue.releaseId, expectedRelease, 'Pages has not served the new publication yet')
  await page.getByRole('heading', { name: 'Language courses', exact: true }).waitFor()

  const available = catalogue.languages.flatMap(language => language.levels.flatMap(level =>
    [...level.units.flatMap(unit => unit.modules), ...level.modules].map(module => ({ language, module })),
  ))
  if (!available.length) return 'The public home page loaded the verified empty catalogue.'

  // Exercise the original acceptance lesson while published, then follow available content.
  const { language, module } = available.find(item => item.module.id === 'nb-PRE_A1_U01_L01')
    ?? available.find(item => item.module.type === 'lesson') ?? available[0]
  await page.getByRole('link', { name: `Open ${language.name} course`, exact: true }).click()
  await page.getByRole('heading', { name: language.name, level: 1, exact: true }).waitFor()
  const path = `#/courses/${encodeURIComponent(language.id)}/modules/${encodeURIComponent(module.id)}`
  const [moduleResponse] = await Promise.all([
    page.waitForResponse(new URL(module.modulePath, catalogueUrl).href),
    page.locator(`a.module-link[href="${path}"]`).click(),
  ])
  assert.ok(moduleResponse.ok())
  const lesson = await moduleResponse.json()
  const heading = page.getByRole('heading', { name: module.title, exact: true, level: 1 })
  await heading.waitFor()
  const result = `Opened ${language.name} → ${module.title} at ${page.url()}.`
  const audioPaths = lesson.resources.filter(r => r.delivery === 'companion' && r.format.startsWith('audio/'))
    .map(r => new URL(r.path, new URL(module.assetBase, catalogueUrl)).href)
  if (!audioPaths.length) return result + ' This module declares no companion audio.'

  // Only play recordings offered by the lesson UI. Some recordings are reserved for answer reveal.
  const player = await openStudyPlayer(page, lesson)
  if (module.id === 'nb-PRE_A1_U01_L01' && module.revision === 1) {
    assert.ok(player, 'The original lesson must offer a recording in its study view')
  }
  if (!player) return result + ' Its study view contains no audio controls.'
  const source = await player.evaluate(node => node.src)
  assert.ok(audioPaths.includes(source), 'The player must reference a recording from the published manifest')
  await heading.click()
  const [audioResponse] = await Promise.all([
    page.waitForResponse(source),
    player.evaluate(node => node.play()),
  ])
  assert.ok(audioResponse.ok(), `Audio returned HTTP ${audioResponse.status()}`)
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio')
    return audio && audio.currentTime >= Math.min(0.25, audio.duration / 2)
  })
  const played = await player.evaluate(node => ({ time: node.currentTime, duration: node.duration }))
  assert.ok(Number.isFinite(played.duration) && played.duration > 0)
  return `${result} Played ${new URL(source).pathname} (HTTP ${audioResponse.status()}, ${played.time.toFixed(3)} s of ${played.duration.toFixed(2)} s).`
}

try {
  const result = await verifySite()
  console.log(result)
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `Public Chromium check\n\n    ${result}\n`)
  }
} finally {
  await browser.close()
}
