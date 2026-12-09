import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import chokidar from 'chokidar'
import { defineConfig } from 'vite'

function watchLessons() {
  return {
    name: 'watch-educational-content',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      let timer
      let active = false
      let pending = false
      let closed = false

      function rebuild() {
        if (closed || active || !pending) return
        pending = false
        active = true
        const child = spawn(process.execPath, ['scripts/content/cli.js', 'build'], {
          cwd: root,
          stdio: ['ignore', 'inherit', 'inherit'],
        })
        child.on('error', (error) => server.config.logger.error(error.message))
        child.on('close', (code) => {
          active = false
          if (closed) return
          if (code === 0) {
            server.ws.send({ type: 'full-reload', path: '*' })
          } else {
            server.config.logger.error('Lesson update rejected. The previous catalogue is still active.')
          }
          if (pending) schedule()
        })
      }

      function schedule() {
        pending = true
        clearTimeout(timer)
        timer = setTimeout(rebuild, 300)
      }

      const watcher = chokidar.watch([resolve(root, 'lessons'), resolve(root, 'schemas')], {
        ignoreInitial: true,
        awaitWriteFinish: { stabilityThreshold: 700, pollInterval: 100 },
      })
      watcher.on('all', schedule)
      watcher.on('error', (error) => server.config.logger.error(error.message))

      server.httpServer?.once('close', () => {
        closed = true
        clearTimeout(timer)
        void watcher.close()
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [watchLessons()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/lessons/**', '**/.relinguapp/**'] },
    watch: { ignored: ['**/lessons/**', '**/schemas/**', '**/.relinguapp/**'] },
  },
  preview: { host: '0.0.0.0', port: 4173, strictPort: true },
})
