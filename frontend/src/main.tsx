import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import '@/styles/design-tokens.css'
import '@/lib/httpClient'
import App from './App.tsx'
import ActionFeedback from '@/components/ui/ActionFeedback'
import '@/styles/feedback-surfaces.css'
import '@/styles/workspace-heading-controls.css'
import '@/styles/readability.css'
import { VaultKeyProvider } from '@/contexts/VaultKeyContext'
import AppErrorBoundary from '@/components/AppErrorBoundary'
import {
  onSecurityPreferencesUpdated,
} from '@/lib/securityPreferences'
import { initializeTrustedTypesPolicy } from '@/lib/security/trustedTypes'

function applyLightTheme() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.remove('dark')
  root.classList.add('theme-light')
  root.style.colorScheme = 'light'
}

applyLightTheme()
initializeTrustedTypesPolicy()
onSecurityPreferencesUpdated(applyLightTheme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <VaultKeyProvider>
      <AppErrorBoundary>
        <ActionFeedback />
        <App />
      </AppErrorBoundary>
    </VaultKeyProvider>
  </StrictMode>,
)
