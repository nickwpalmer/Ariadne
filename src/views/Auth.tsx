import { useRef, useState } from 'preact/hooks'
import { DEFAULT_GAS_URL, gasCallWith, saveGasConfig, validateGasUrl } from '../lib/gas'
import { hydrateBootstrap } from '../lib/db'
import { setState, toast } from '../lib/store'
import { Icon } from '../ui/icons'
import { logoUrl, type LogoKey } from '../lib/prefs'

const savedLogo = (): LogoKey => {
  try {
    return (localStorage.getItem('life-logo') as LogoKey) || 'classic'
  } catch {
    return 'classic'
  }
}

export function AuthScreen() {
  const [token, setToken] = useState('')
  const [url, setUrl] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [showCustomUrl, setShowCustomUrl] = useState(!DEFAULT_GAS_URL)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const tokenRef = useRef<HTMLInputElement>(null)
  const urlRef = useRef<HTMLInputElement>(null)

  async function submit(e: Event) {
    e.preventDefault()
    if (busy) return
    const cleanToken = token.trim()
    const cleanUrl = url.trim() || DEFAULT_GAS_URL

    if (!cleanToken) {
      setErr('Enter your API token to connect this device.')
      tokenRef.current?.focus()
      return
    }
    const check = validateGasUrl(cleanUrl)
    if (!check.ok) {
      setErr(check.error || 'Enter a valid https:// Apps Script Web App URL.')
      setShowCustomUrl(true)
      setTimeout(() => urlRef.current?.focus(), 20)
      return
    }

    setErr('')
    setBusy(true)
    try {
      const data = await gasCallWith<Record<string, unknown>>(check.url, cleanToken, 'bootstrap')
      saveGasConfig(cleanToken, url.trim())
      hydrateBootstrap(data)
      setState({ connected: true })
      toast(check.warning ? `Connected (${check.warning})` : 'Device connected')
    } catch (e) {
      const msg = (e as Error).message || 'Could not connect.'
      setErr(/unauthorized|token/i.test(msg) ? 'That API token was rejected by Apps Script.' : msg)
      tokenRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="center lockscreen">
      <div class="auth">
        <img class="logo still" src={logoUrl(savedLogo())} alt="" />
        <h1>Connect to Ariadne</h1>
        <p class="muted small">Link this device to your Ariadne Google Workspace backend. Your token stays in local browser storage only.</p>

        {err && (
          <p id="connect-err" class="err" role="alert" aria-live="polite" style="margin-top:14px">
            {err}
          </p>
        )}

        <form onSubmit={submit} noValidate aria-label="Connect device">
          <div class="field">
            <label htmlFor="api-token">API token</label>
            <div class="input-wrap">
              <input
                ref={tokenRef}
                id="api-token"
                name="token"
                class="input"
                type={showToken ? 'text' : 'password'}
                autoComplete="current-password"
                autoCorrect="off"
                autoCapitalize="none"
                spellcheck={false}
                enterKeyHint="done"
                required
                aria-invalid={err ? 'true' : undefined}
                aria-describedby={err ? 'connect-err' : 'token-help'}
                placeholder="Paste your API_TOKEN"
                value={token}
                onInput={(e) => {
                  setToken((e.target as HTMLInputElement).value)
                  if (err) setErr('')
                }}
              />
              <button
                type="button"
                class="input-eye"
                aria-pressed={showToken}
                aria-label={showToken ? 'Hide token' : 'Show token'}
                onClick={() => setShowToken(!showToken)}
              >
                <Icon name={showToken ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </div>
            <span id="token-help" class="hint">Stored locally on this device; never saved in GitHub.</span>
          </div>

          {DEFAULT_GAS_URL && (
            <div style="margin: -2px 0 14px">
              <button
                type="button"
                class="btn ghost sm"
                aria-expanded={showCustomUrl}
                aria-controls="custom-gas-url-wrap"
                onClick={() => setShowCustomUrl(!showCustomUrl)}
              >
                {showCustomUrl ? 'Hide custom Apps Script URL' : 'Use a different Apps Script URL'}
              </button>
            </div>
          )}

          {showCustomUrl && (
            <div id="custom-gas-url-wrap" class="field">
              <label htmlFor="gas-url">Apps Script Web App URL</label>
              <input
                ref={urlRef}
                id="gas-url"
                name="url"
                class="input"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                spellcheck={false}
                placeholder="https://script.google.com/macros/s/…/exec"
                value={url}
                onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
              />
              <span class="hint">
                {DEFAULT_GAS_URL
                  ? 'Leave blank to use the configured Web App URL.'
                  : 'Paste your deployed Apps Script Web App URL ending in /exec.'}
              </span>
            </div>
          )}

          <button type="submit" class="btn primary block" disabled={busy}>
            {busy ? 'Connecting…' : 'Connect device'}
          </button>
        </form>
      </div>
    </div>
  )
}
