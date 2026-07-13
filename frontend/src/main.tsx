import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import '@/lib/httpClient'
import App from './App.tsx'
import { VaultKeyProvider } from '@/contexts/VaultKeyContext'
import AppErrorBoundary from '@/components/AppErrorBoundary'
import {
  onSecurityPreferencesUpdated,
} from '@/lib/securityPreferences'
import { initializeTrustedTypesPolicy } from '@/lib/security/trustedTypes'

function applyForcedDarkTheme() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.remove('theme-light')
  root.classList.add('dark')
  root.style.colorScheme = 'dark'
}

applyForcedDarkTheme()
initializeTrustedTypesPolicy()
onSecurityPreferencesUpdated((prefs) => {
  if (prefs.darkMode !== true) {
    // Dark-only mode: ignore light theme values if they exist in stale storage/state.
  }
  applyForcedDarkTheme()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <VaultKeyProvider>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </VaultKeyProvider>
  </StrictMode>,
)
