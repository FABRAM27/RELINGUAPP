import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { catalogueModules } from '../../scripts/content/catalogue.js';
import { currentCatalogue, repository } from './content-fixtures.js';

// A synthetic publication runs with its own code bindings in the test server.
// The real registry and application build never import the fixture module.
function fixtureRegistry(catalogue) {
  const pins = catalogueModules(catalogue).map(({ id, revision, hash }) => ({ id, revision, hash }));
  return {
    name: 'isolated-fixture-registry',
    enforce: 'pre',
    transform(_, id) {
      if (!id.endsWith('/src/registry.js')) return;
      return `import * as implementation from '/tests/support/fixture-implementation.js'
        export const registrations = ${JSON.stringify(pins)}.map(pin => ({ ...pin, implementation }))`;
    },
  };
}

export async function browserSetup(t, options) {
  const server = await createServer({
    root: repository,
    configFile: false,
    plugins: options.fixtureRegistry ? [fixtureRegistry(await currentCatalogue(options))] : [],
    cacheDir: join(options.root, 'vite-cache'),
    publicDir: dirname(options.output),
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const { port } = server.httpServer.address();

  const installedChromium = '/usr/bin/chromium';
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || (!existsSync(chromium.executablePath()) && existsSync(installedChromium) ? installedChromium : undefined);
  const browser = await chromium.launch({
    executablePath,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  t.after(() => browser.close());
  return { browser, url: `http://127.0.0.1:${port}/` };
}
