import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const FASTAPI_HOST = '127.0.0.1';
// Port 8000 is reserved by the AI Studio control plane; default FastAPI to 8001.
const FASTAPI_PORT = Number(process.env.FASTAPI_PORT || 8001);

let backendProcess: ChildProcess | null = null;
let backendReady = false;
let backendStarting = false;

function resolvePythonExecutable(): string {
  const venvPython = path.resolve(process.cwd(), '.venv', 'bin', 'python');
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return 'python3';
}

function hasBackendDependencies(pyExec: string): boolean {
  const check = spawnSync(
    pyExec,
    ['-c', 'import fastapi, uvicorn, sqlalchemy, pydantic, jwt, bcrypt, sklearn, google.genai'],
    { cwd: process.cwd(), stdio: 'ignore', timeout: 15000 },
  );
  return check.status === 0;
}

async function ensurePythonEnvironment(): Promise<string> {
  const venvPython = path.resolve(process.cwd(), '.venv', 'bin', 'python');
  if (fs.existsSync(venvPython) && hasBackendDependencies(venvPython)) {
    return venvPython;
  }

  const sysPy = resolvePythonExecutable();
  if (sysPy !== venvPython && hasBackendDependencies(sysPy)) {
    return sysPy;
  }

  console.log('[server] Bootstrapping Python virtual environment and backend dependencies...');
  if (!fs.existsSync(venvPython)) {
    const venvRes = spawnSync('python3', ['-m', 'venv', '--without-pip', '.venv'], {
      cwd: process.cwd(),
      stdio: 'inherit',
    });
    if (venvRes.status !== 0) {
      throw new Error('Failed to create .venv Python virtual environment');
    }
  }

  const pipCheck = spawnSync(venvPython, ['-m', 'pip', '--version'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  if (pipCheck.status !== 0) {
    const tmpPip = '/tmp/sahayak_get_pip.py';
    const dl = spawnSync(
      venvPython,
      ['-c', `import urllib.request; urllib.request.urlretrieve('https://bootstrap.pypa.io/get-pip.py', '${tmpPip}')`],
      { cwd: process.cwd(), stdio: 'inherit' },
    );
    if (dl.status !== 0) {
      throw new Error('Failed to download get-pip.py for Python backend');
    }
    const instPip = spawnSync(venvPython, [tmpPip], { cwd: process.cwd(), stdio: 'inherit' });
    try {
      fs.unlinkSync(tmpPip);
    } catch {
      // ignore cleanup error
    }
    if (instPip.status !== 0) {
      throw new Error('Failed to install pip into .venv');
    }
  }

  const reqInstall = spawnSync(venvPython, ['-m', 'pip', 'install', '-r', 'backend/requirements.txt'], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  if (reqInstall.status !== 0) {
    throw new Error('Failed to install Python dependencies from backend/requirements.txt');
  }
  return venvPython;
}

function spawnUvicorn(pyExec: string): ChildProcess {
  const child = spawn(
    pyExec,
    ['-m', 'uvicorn', 'backend.main:app', '--host', FASTAPI_HOST, '--port', String(FASTAPI_PORT)],
    {
      cwd: process.cwd(),
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  child.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(`[fastapi] ${chunk.toString()}`);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[fastapi] ${chunk.toString()}`);
  });
  child.on('exit', (code) => {
    backendReady = false;
    if (code !== null && code !== 0) {
      console.error(`[fastapi] exited with code ${code}`);
    }
  });
  return child;
}

async function waitForSahayakBackend(timeoutMs = 30000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const ok = await new Promise<boolean>((resolve) => {
        const req = http.get(
          { hostname: FASTAPI_HOST, port: FASTAPI_PORT, path: '/api/health', timeout: 1200 },
          (res) => {
            let body = '';
            res.on('data', (c) => {
              body += c.toString();
            });
            res.on('end', () => {
              if (res.statusCode === 200) {
                try {
                  const parsed = JSON.parse(body);
                  resolve(parsed?.service === 'SahayakSHG FastAPI Backend');
                  return;
                } catch {
                  resolve(false);
                  return;
                }
              }
              resolve(false);
            });
          },
        );
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });
      });
      if (ok) {
        backendReady = true;
        return true;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function startBackendAsync(): Promise<void> {
  if (backendStarting) return;
  backendStarting = true;
  try {
    const pyExec = await ensurePythonEnvironment();
    backendProcess = spawnUvicorn(pyExec);
    const ready = await waitForSahayakBackend(30000);
    if (ready) {
      console.log(`[server] SahayakSHG FastAPI backend ready on ${FASTAPI_HOST}:${FASTAPI_PORT}`);
    } else {
      console.warn('[server] FastAPI backend warmup exceeded 30s; proxy remains active.');
    }
  } catch (err) {
    console.error('[server] Failed to start FastAPI backend:', err);
  } finally {
    backendStarting = false;
  }
}

function proxyToFastApi(req: express.Request, res: express.Response): void {
  const headers: Record<string, string | string[] | undefined> = { ...req.headers };
  headers['x-forwarded-host'] = req.headers.host;
  headers['x-forwarded-proto'] = req.protocol;

  const proxyReq = http.request(
    {
      hostname: FASTAPI_HOST,
      port: FASTAPI_PORT,
      path: req.originalUrl,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(503).json({
        detail: backendReady
          ? 'Backend API service is temporarily unavailable. Please retry in a moment.'
          : 'Backend API service is starting up. Please retry in a few seconds.',
        error: err.message,
      });
    }
  });

  req.pipe(proxyReq, { end: true });
}

async function bootstrap() {
  const cleanup = () => {
    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }
  };
  const shutdown = () => {
    cleanup();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', cleanup);

  // Start Python FastAPI backend asynchronously so Express opens port 3000 immediately
  void startBackendAsync();

  const app = express();
  app.set('trust proxy', true);

  // Proxy all FastAPI routes, OpenAPI docs, and Swagger UI before Vite middleware
  app.use((req, res, next) => {
    const url = req.originalUrl;
    if (
      url.startsWith('/api/') ||
      url === '/api' ||
      url === '/docs' ||
      url.startsWith('/docs/') ||
      url === '/redoc' ||
      url === '/openapi.json'
    ) {
      proxyToFastApi(req, res);
      return;
    }
    next();
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SahayakSHG server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start SahayakSHG server:', err);
  process.exit(1);
});
