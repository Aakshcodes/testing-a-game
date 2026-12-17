import './styles/main.css';
import { Engine } from './core/Engine';

function registerOfflineCache(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base.endsWith('/') ? base : `${base}/`}sw.js`;
  void navigator.serviceWorker.register(swUrl).catch(() => {
    // Service worker registration is optional
  });
}

async function bootstrap(): Promise<void> {
  registerOfflineCache();

  const app = document.getElementById('app');
  if (!app) return;

  try {
    await Engine.create(app);
  } catch (err) {
    console.error('Failed to initialize ALTAVIA:', err);
    app.innerHTML = `
      <div class="modal-backdrop">
        <div class="menu-panel">
          <div class="menu-kicker">INITIALIZATION ERROR</div>
          <h1 class="menu-title">Startup Failed</h1>
          <p class="menu-desc">${err instanceof Error ? err.message : 'Unknown initialization error.'}</p>
          <div class="btn-row">
            <button class="btn primary" onclick="location.reload()">Retry</button>
          </div>
        </div>
      </div>
    `;
  }
}

void bootstrap();
