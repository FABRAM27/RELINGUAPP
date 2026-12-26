import { resolve } from 'node:path';
import { buildContent, catalogueModules, verifyContent } from './index.js';

const [command, target] = process.argv.slice(2);
try {
  let catalogue;
  if (command === 'verify') {
    catalogue = await verifyContent(resolve(target ?? 'public/content'));
  } else if (['validate', 'build', 'accept'].includes(command)) {
    const limits = process.env.RELINGUAPP_CONTENT_LIMITS;
    catalogue = await buildContent({
      publish: command !== 'validate',
      onSource({ id, revision, hash, registered }) {
        console.log(`  Validated ${id} revision ${revision} (${registered ? 'registered' : 'source only'}) ${hash}`);
      },
      accept: command === 'accept',
      limits: limits ? JSON.parse(limits) : undefined,
    });
  } else {
    throw new Error('Usage: node scripts/content/cli.js validate|build|accept|verify [generated content directory]');
  }
  const modules = catalogueModules(catalogue);
  console.log(`${command}: ${modules.length} materialized module(s), release ${catalogue.releaseId}`);
  for (const item of modules) {
    console.log(`  ${item.id} revision ${item.revision}, ${item.wordCount} words, ${item.expressionCount} expressions`);
  }
} catch (error) {
  console.error(`Content ${command ?? 'command'} failed: ${error.message}`);
  process.exitCode = 1;
}
