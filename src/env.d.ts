declare const __BUILD__: string

interface ImportMetaEnv {
  readonly VITE_GAS_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
