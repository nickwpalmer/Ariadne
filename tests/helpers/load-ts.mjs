import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(__dirname, '..', '..')

/**
 * Bundles a TypeScript module from src/ in memory using the repo's existing esbuild
 * dependency and dynamically imports it as an ES module (zero temp files on disk).
 *
 * Pass a unique `cacheBust` string whenever reloading a module with different
 * `import.meta.env` values or after resetting mocked browser globals.
 */
export async function loadTs(relPath, options = {}) {
  const absPath = path.resolve(REPO_ROOT, relPath)
  const env = options.env ?? {}
  const define = {
    'import.meta.env': JSON.stringify(env),
    'import.meta.env.VITE_GAS_URL': JSON.stringify(env.VITE_GAS_URL ?? ''),
    __BUILD__: JSON.stringify(options.buildId ?? 'test-build'),
    ...(options.define ?? {}),
  }

  const result = await build({
    entryPoints: [absPath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    define,
    sourcemap: false,
    // Modules that reach the app store also reach the PWA virtual module, which only Vite provides.
    plugins: [{
      name: 'stub-virtual-pwa',
      setup(b) {
        b.onResolve({ filter: /^virtual:pwa-register$/ }, (a) => ({ path: a.path, namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const registerSW = () => () => {}' }))
      },
    }],
  })

  const code = result.outputFiles[0].text
  const tag = options.cacheBust ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const b64 = Buffer.from(`${code}\n//# sourceURL=${relPath}?t=${tag}\n`, 'utf8').toString('base64')
  return import(`data:text/javascript;base64,${b64}`)
}

/** Simple in-memory localStorage mock matching the Web Storage API. */
export function createMemoryStorage() {
  const store = new Map()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(k) {
      return store.has(String(k)) ? store.get(String(k)) : null
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null
    },
    removeItem(k) {
      store.delete(String(k))
    },
    setItem(k, v) {
      store.set(String(k), String(v))
    },
  }
}

/**
 * Installs minimal browser globals needed by client modules (`queue.ts`, `gas.ts`, `db.ts`)
 * and returns a `restore()` function to put original global descriptors back.
 */
export function installBrowserStubs(overrides = {}) {
  const keys = ['localStorage', 'navigator', 'window', 'document', 'addEventListener', 'removeEventListener', 'fetch']
  const saved = new Map()
  for (const k of keys) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k))
  }

  const localStorage = overrides.localStorage ?? createMemoryStorage()
  const listeners = new Map()
  const addEventListener = (type, fn) => {
    const arr = listeners.get(type) ?? []
    arr.push(fn)
    listeners.set(type, arr)
  }
  const removeEventListener = (type, fn) => {
    const arr = listeners.get(type) ?? []
    listeners.set(type, arr.filter((x) => x !== fn))
  }
  const navigator = overrides.navigator ?? { onLine: true }
  const document = overrides.document ?? {
    visibilityState: 'visible',
    addEventListener,
    removeEventListener,
  }
  const windowObj = overrides.window ?? {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener,
    removeEventListener,
    location: { hash: '', origin: 'https://example.test' },
  }

  const defineGlobal = (name, value) => {
    Object.defineProperty(globalThis, name, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    })
  }

  defineGlobal('localStorage', localStorage)
  defineGlobal('navigator', navigator)
  defineGlobal('document', document)
  defineGlobal('window', windowObj)
  defineGlobal('addEventListener', addEventListener)
  defineGlobal('removeEventListener', removeEventListener)
  if (overrides.fetch) defineGlobal('fetch', overrides.fetch)

  return {
    localStorage,
    navigator,
    document,
    window: windowObj,
    restore() {
      for (const [k, desc] of saved.entries()) {
        if (desc) Object.defineProperty(globalThis, k, desc)
        else delete globalThis[k]
      }
    },
  }
}
