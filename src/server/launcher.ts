import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  RESTART_EXIT_CODE,
  rollbackDistBackup,
} from './selfUpdate';

const APP_DIR = path.resolve(process.env.PIZZASCHLEPPA_APP_DIR || process.cwd());
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(APP_DIR, 'data'));
const SERVER_ENTRY = path.join(APP_DIR, 'dist', 'server.mjs');
const ROLLBACK_WINDOW_MS = 8000;

let activeChild: ChildProcess | null = null;
let shuttingDown = false;
let justAppliedUpdateAt = 0;

function startServerChild(): void {
  if (!fs.existsSync(SERVER_ENTRY)) {
    console.error(`[launcher] Missing server bundle at ${SERVER_ENTRY}`);
    process.exit(1);
  }

  const startedAt = Date.now();
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: APP_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      PIZZASCHLEPPA_MANAGED: '1',
      PIZZASCHLEPPA_APP_DIR: APP_DIR,
    },
  });
  activeChild = child;

  child.on('exit', (code, signal) => {
    activeChild = null;
    if (shuttingDown) {
      process.exit(code ?? 0);
      return;
    }

    if (code === RESTART_EXIT_CODE) {
      console.log('[launcher] Graceful restart requested (update or admin restart). Booting server...');
      justAppliedUpdateAt = Date.now();
      setTimeout(startServerChild, 150);
      return;
    }

    const uptimeMs = Date.now() - startedAt;
    if (justAppliedUpdateAt > 0 && uptimeMs < ROLLBACK_WINDOW_MS) {
      try {
        const restored = rollbackDistBackup(
          APP_DIR,
          DATA_DIR,
          `Automatischer Rollback nach Startfehler der aktualisierten Version (Exit-Code ${code ?? signal ?? 'unbekannt'}).`
        );
        console.warn(`[launcher] Rolled back to working version ${restored.version}. Restarting...`);
        justAppliedUpdateAt = 0;
        setTimeout(startServerChild, 250);
        return;
      } catch (err) {
        console.error('[launcher] Auto-rollback failed:', err);
      }
    }

    if (code === 0) {
      process.exit(0);
    } else {
      console.error(`[launcher] Server exited unexpectedly (code=${code}, signal=${signal}).`);
      process.exit(code ?? 1);
    }
  });
}

function forwardShutdown(signal: NodeJS.Signals): void {
  shuttingDown = true;
  if (activeChild) {
    activeChild.kill(signal);
  } else {
    process.exit(0);
  }
}

process.on('SIGTERM', () => forwardShutdown('SIGTERM'));
process.on('SIGINT', () => forwardShutdown('SIGINT'));

startServerChild();
