import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { verifyOutline } from './curriculum.js';
import { canonicalJson, moduleHash, readModuleJson } from './encoding.js';
import { validateCompanions } from './resources.js';
import { validateModuleSemantics } from './semantics.js';
import { loadPackage } from './source.js';

const supportedSchemas = new Set(['1.0.0']);

export function createValidator(schemaRoot, { limits, checkCurriculum }) {
  const validators = new Map();

  async function validator(version) {
    if (!supportedSchemas.has(version)) throw new Error(`Unsupported meta.schemaVersion: ${version ?? 'missing'}`);
    if (!validators.has(version)) {
      const schema = JSON.parse(await readFile(join(schemaRoot, `${version}.schema.json`), 'utf8'));
      const ajv = new Ajv2020({ strict: false, allErrors: true });
      addFormats(ajv);
      validators.set(version, ajv.compile(schema));
    }
    return validators.get(version);
  }

  return async candidate => {
    let id = candidate.stem;
    let category = 'package';
    try {
      const { moduleBytes, files } = await loadPackage(candidate, limits);
      category = 'JSON';
      const module = readModuleJson(moduleBytes);
      id = module?.meta?.moduleId ?? id;
      category = 'schema';
      const validate = await validator(module?.meta?.schemaVersion);
      if (!validate(module)) {
        const diagnostics = validate.errors.filter(error => error.keyword !== 'if');
        const details = diagnostics.slice(0, 8).map(error => {
          const key = error.params.missingProperty ?? error.params.additionalProperty;
          const pointer = `${error.instancePath || '/'}${key ? ` ${key}` : ''}`;
          return `${pointer} ${error.message}`;
        });
        throw new Error(details.join('; '));
      }
      category = 'release status';
      if (module.meta.status !== 'complete') {
        throw new Error(`meta.status is ${module.meta.status}; official publication requires complete`);
      }
      category = 'semantic';
      validateModuleSemantics(module, candidate, message => { throw new Error(message); });
      if (checkCurriculum) verifyOutline(module);
      category = 'resource';
      const resources = validateCompanions(module, files);
      const normalized = canonicalJson(module);
      const hash = moduleHash(normalized, resources);
      return { module, normalized, resources, hash, source: candidate.path };
    } catch (error) {
      throw new Error(`${candidate.path} (${id}) [${category}]: ${error.message}`, { cause: error });
    }
  };
}
