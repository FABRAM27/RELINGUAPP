import { LEVELS, compareModules, unitTitle } from './curriculum.js';
import { canonicalJson, sha256 } from './encoding.js';

export function releaseHash(modules) {
  const editions = modules.map(({ id, hash }) => [id, hash]).sort(([left], [right]) => (
    left < right ? -1 : Number(left > right)
  ));
  return sha256(canonicalJson(editions));
}

export function summarizeModule({ meta, inventory, alignment }, hash) {
  return {
    meta,
    hash,
    wordCount: inventory.words.length,
    expressionCount: inventory.expressions.length,
    prerequisites: alignment.prerequisites,
  };
}

export function createCatalogue(packages) {
  const releaseId = releaseHash(packages.map(({ meta, hash }) => ({ id: meta.moduleId, hash })));
  const byLanguage = new Map();
  for (const item of [...packages].sort(compareModules)) {
    const { meta, hash, wordCount, expressionCount, prerequisites } = item;
    let language = byLanguage.get(meta.languageTag);
    if (!language) {
      language = {
        id: meta.languageTag,
        name: meta.languageName,
        varieties: [],
        levels: [],
      };
      byLanguage.set(meta.languageTag, language);
    }
    if (!language.varieties.includes(meta.standardVariety)) language.varieties.push(meta.standardVariety);
    let level = language.levels.find(value => value.id === meta.level);
    if (!level) {
      level = { id: meta.level, units: [], modules: [] };
      language.levels.push(level);
    }
    const assetBase = `releases/${releaseId}/${meta.moduleId}/`;
    const entry = {
      id: meta.moduleId,
      universalId: meta.universalModuleId,
      title: meta.originalTitle,
      type: meta.moduleType,
      position: meta.coursePosition ?? null,
      lessonNumber: meta.levelLessonNumber ?? null,
      unitLessonNumber: meta.unitLessonNumber ?? null,
      revision: meta.revision,
      wordCount,
      expressionCount,
      prerequisites,
      modulePath: `${assetBase}${meta.moduleId}.json`,
      assetBase,
      parentId: meta.parentModuleId ?? null,
      hash,
    };
    if (meta.unitId) {
      let unit = level.units.find(value => value.id === meta.unitId);
      if (!unit) {
        unit = { id: meta.unitId, title: unitTitle(meta.unitId), modules: [] };
        level.units.push(unit);
      }
      unit.modules.push(entry);
    } else {
      level.modules.push(entry);
    }
  }
  const languages = [...byLanguage.values()].sort((left, right) => left.id < right.id ? -1 : Number(left.id > right.id));
  for (const language of languages) {
    language.levels.sort((left, right) => LEVELS.indexOf(left.id) - LEVELS.indexOf(right.id));
  }
  return { formatVersion: 1, releaseId, languages };
}

export function catalogueModules(catalogue) {
  return catalogue.languages.flatMap(language => language.levels.flatMap(level => (
    [...level.units.flatMap(unit => unit.modules), ...level.modules]
  )));
}
