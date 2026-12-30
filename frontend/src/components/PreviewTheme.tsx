import { useEffect, useState } from 'react'
import { MoonIcon, SunIcon } from './Icons'

// Discord previews follow Discord's dark theme by default; this switches them
// to its light theme. Remembered per browser.
type Theme = 'dark' | 'light'
const KEY = 'jr-preview-theme'

function stored(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function applyPreviewTheme(theme: Theme = stored()) {
  document.documentElement.dataset.preview = theme
}

export default function PreviewThemeToggle() {
  const [theme, setTheme] = useState<Theme>(stored)

  useEffect(() => {
    applyPreviewTheme(theme)
    try {
      localStorage.setItem(KEY, theme)
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  }, [theme])

  return (
    <div className="preview-theme" role="group" aria-label="Discord preview theme">
      <span className="muted small">Preview</span>
      <div className="seg">
        <button type="button" className={theme === 'dark' ? 'on' : ''} aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
          <MoonIcon size={15} /> Dark
        </button>
        <button type="button" className={theme === 'light' ? 'on' : ''} aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
          <SunIcon size={15} /> Light
        </button>
      </div>
    </div>
  )
}
