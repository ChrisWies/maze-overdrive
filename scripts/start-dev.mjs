/**
 * MazeOverdrive — Zero-Effort Dev Launcher
 * Checks dependencies (auto-runs npm install if needed), locates a free local port
 * across IPv4 & IPv6, starts Vite directly via Node, and opens the browser.
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function probePortHost(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err) => {
      // Ignore unsupported IPv6 stack errors; treat occupied/permission errors as unavailable
      if (host === '::' && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) {
        resolve(true);
      } else {
        resolve(false);
      }
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen({ port, host, exclusive: true });
  });
}

/**
 * Find the first free TCP port in [startPort..maxPort] on both 127.0.0.1 and :: (if available).
 */
export async function findFreePort(startPort = 5173, maxPort = 5999) {
  const from = Math.max(1024, Math.min(65535, Math.floor(startPort)));
  const to = Math.max(from, Math.min(65535, Math.floor(maxPort)));

  for (let port = from; port <= to; port++) {
    const ipv4Ok = await probePortHost(port, '127.0.0.1');
    if (!ipv4Ok) continue;
    const ipv6Ok = await probePortHost(port, '::');
    if (!ipv6Ok) continue;
    return port;
  }
  throw new Error(`Kein freier Port im Bereich ${from}-${to} gefunden.`);
}

/**
 * Return true if node_modules, declared packages, vite CLI, or lock freshness checks fail.
 */
export function needsInstall(rootDir = DEFAULT_ROOT) {
  const pkgJsonPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error(`package.json nicht gefunden unter: ${rootDir}`);
  }

  const nodeModulesDir = path.join(rootDir, 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) return true;

  const viteBin = path.join(nodeModulesDir, 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteBin)) return true;

  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const allDeps = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
  };

  for (const depName of Object.keys(allDeps)) {
    const depPkgPath = path.join(nodeModulesDir, depName, 'package.json');
    if (!fs.existsSync(depPkgPath)) {
      return true;
    }
  }

  const lockMarker = path.join(nodeModulesDir, '.package-lock.json');
  if (fs.existsSync(lockMarker)) {
    const pkgMtime = fs.statSync(pkgJsonPath).mtimeMs;
    const lockMtime = fs.statSync(lockMarker).mtimeMs;
    if (pkgMtime > lockMtime) {
      return true;
    }
  }

  return false;
}

export function ensureDependencies(rootDir = DEFAULT_ROOT) {
  if (!needsInstall(rootDir)) {
    return { installed: false };
  }
  console.log('[MazeOverdrive] Fehlende oder veraltete Bibliotheken erkannt — fuehre npm install aus...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npmCmd, ['install', '--no-audit', '--no-fund'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`npm install fehlgeschlagen (Exit-Code ${result.status ?? 1}).`);
  }
  return { installed: true };
}

function parseArgs(argv) {
  let noOpen = false;
  let startPort = 5173;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-open') {
      noOpen = true;
    } else if (arg === '--port' && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
        startPort = parsed;
      }
      i++;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number.parseInt(arg.slice('--port='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
        startPort = parsed;
      }
    }
  }
  return { noOpen, startPort };
}

async function runCli() {
  const { noOpen, startPort } = parseArgs(process.argv.slice(2));
  const rootDir = DEFAULT_ROOT;

  console.log('[MazeOverdrive] Pruefe Bibliotheken...');
  ensureDependencies(rootDir);

  console.log(`[MazeOverdrive] Suche freien Port (ab ${startPort})...`);
  const port = await findFreePort(startPort, 5999);
  if (port !== startPort) {
    console.log(`[MazeOverdrive] Port ${startPort} ist belegt — nutze freien Port: ${port}`);
  } else {
    console.log(`[MazeOverdrive] Freier Port gefunden: ${port}`);
  }

  const url = `http://localhost:${port}`;
  console.log(`[MazeOverdrive] Starte MazeOverdrive auf ${url} ...`);
  console.log('[MazeOverdrive] Zum Beenden dieses Fenster schliessen oder Strg+C druecken.\n');

  const viteEntry = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  const viteArgs = [viteEntry, '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
  if (!noOpen) viteArgs.push('--open');

  const child = spawn(process.execPath, viteArgs, {
    cwd: rootDir,
    stdio: 'inherit',
  });

  const forwardSignal = (sig) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(0);
    }
    process.exit(code ?? 0);
  });
}

// Run only when executed directly as a script
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  runCli().catch((err) => {
    console.error(`[MazeOverdrive] Fehler beim Starten: ${err.message}`);
    process.exit(1);
  });
}
