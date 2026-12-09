import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import './index.css'
import App from './App.jsx'
import './apiInterceptor.js'

// Bloquear pinch-to-zoom en iOS Safari / PWA para mantener escala fija estilo app nativa
if (typeof document !== 'undefined') {
  const preventZoom = (e) => e.preventDefault()
  document.addEventListener('gesturestart', preventZoom, { passive: false })
  document.addEventListener('gesturechange', preventZoom, { passive: false })
  document.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault()
    }
  }, { passive: false })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <Toaster theme="dark" position="bottom-center" richColors />
  </StrictMode>,
)
