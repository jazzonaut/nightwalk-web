// Persistent browser actions shared by the title and pause screens.
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>
}

/** Build once so install availability and download status survive menu changes. */
export function appOptions() {
  const row = document.createElement('div')
  row.className = 'app-options'
  const fullscreen = document.createElement('button')
  const install = document.createElement('button')
  const status = document.createElement('small')
  status.setAttribute('role', 'status')
  row.append(fullscreen, install, status)

  fullscreen.hidden = !document.fullscreenEnabled
  function sync() {
    fullscreen.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'
  }
  sync()
  document.addEventListener('fullscreenchange', sync)
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      status.textContent = 'Fullscreen unavailable'
    }
  }

  install.hidden = true
  if (!import.meta.env.PROD) return row

  install.textContent = 'Install app'
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    install.hidden = false
    install.onclick = async () => {
      install.hidden = true
      try {
        await (event as InstallPrompt).prompt()
      } catch {
        status.textContent = 'Use your browser menu to install'
      }
    }
  })
  window.addEventListener('appinstalled', () => {
    install.hidden = true
  })

  if ('serviceWorker' in navigator && isSecureContext) {
    status.textContent = 'Saving for offline play…'
    navigator.serviceWorker
      .register('./sw.js')
      .then((registration) => {
        const worker = registration.installing
        if (worker)
          worker.addEventListener('statechange', () => {
            if (worker.state === 'redundant' && !registration.active) unavailable()
          })
        return navigator.serviceWorker.ready
      })
      .then(() => {
        status.textContent = 'Ready offline'
      })
      .catch(unavailable)
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    if (ios && !matchMedia('(display-mode: standalone)').matches) {
      const tip = document.createElement('small')
      tip.textContent = 'To install, tap Share → Add to Home Screen'
      row.append(tip)
    }
  } else unavailable()
  function unavailable() {
    status.textContent = isSecureContext
      ? 'Offline save unavailable'
      : 'Offline play requires HTTPS'
  }
  return row
}
