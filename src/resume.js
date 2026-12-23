const storagePrefix = 'relinguapp.resume.v1'

export function lessonResume(languageId, lesson) {
  const key = [storagePrefix, languageId, lesson.meta.moduleId, lesson.meta.revision].join(':')
  let record
  try {
    record = JSON.parse(localStorage.getItem(key))
  } catch {
    // Navigation still works when storage is blocked or the saved record is invalid.
  }
  const valid = lesson.studySets?.some(({ id }) => id === record?.sectionId)
  let current = valid ? record : null

  return {
    get record() { return current },
    save(sectionId, content) {
      const opened = content ? Array.from(content.querySelectorAll('.reading-topics > details[data-block][open]'),
        (topic) => topic.dataset.block) : []
      const blocks = content ? [...content.querySelectorAll('.reading-topics > [data-block]')] : []
      const atReading = (content?.getBoundingClientRect().top ?? 1) <= 0
      const block = atReading
        ? blocks.find((item) => item.getBoundingClientRect().bottom > 0) ?? blocks.at(-1)
        : null

      current = {
        sectionId, opened, blockId: block?.dataset.block,
        offset: block ? Math.round(-block.getBoundingClientRect().top) : 0,
      }
      try {
        localStorage.setItem(key, JSON.stringify(current))
      } catch {
        // The in-memory record is available until the learner leaves this lesson.
      }
    },
  }
}

export function restoreResume(reading, record) {
  const { opened, blockId, offset } = record ?? {}
  if (Array.isArray(opened)) {
    for (const id of opened) reading.select(id)
  }
  if (!blockId || !Number.isFinite(offset)) return
  const block = [...reading.node.querySelectorAll('.reading-topics > [data-block]')].find((node) => node.dataset.block === blockId)
  if (!block) return
  const bounds = block.getBoundingClientRect()
  const withinBlock = Math.min(Math.max(offset, 0), bounds.height)
  window.scrollTo(0, window.scrollY + bounds.top + withinBlock)
  return block.matches('details') ? block.firstElementChild : block
}
