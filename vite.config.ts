import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
// @ts-expect-error no type declarations are published for this package
import qrcode from 'qrcode-terminal';
import { defineConfig, type Plugin } from 'vite';

const WASM_DIR = join(import.meta.dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
const WASM_FILES = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm',
  'vision_wasm_internal.js', 'vision_wasm_internal.wasm'];

/** Serves the MediaPipe WASM runtime from node_modules, so nothing is loaded from a CDN. */
function mediapipeWasm(): Plugin {
  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        const name = path.startsWith('/mediapipe/') ? path.slice('/mediapipe/'.length) : '';
        if (!WASM_FILES.includes(name)) return next();
        const file = join(WASM_DIR, name);
        if (!existsSync(file)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.setHeader('Content-Length', statSync(file).size);
        res.setHeader('Cache-Control', 'max-age=3600');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const name of WASM_FILES) {
        this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(join(WASM_DIR, name)) });
      }
    },
  };
}

const MAX_RECORDING = 30e6;

/** Lets the Playground save hand points into ./recordings. Only from the game's own page, only this format. */
function recordings(): Plugin {
  return {
    name: 'recordings',
    configureServer(server) {
      server.middlewares.use('/__recordings', (req, res) => {
        const answer = (code: number, body: object) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
        const origin = req.headers.origin;
        if (req.method !== 'POST' || !origin || new URL(origin).host !== req.headers.host) return answer(403, { error: 'not allowed' });
        const parts: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_RECORDING) req.destroy(); else parts.push(c); });
        req.on('end', () => {
          try {
            const rec = JSON.parse(Buffer.concat(parts).toString('utf8')) as { id?: unknown; version?: number; takes?: unknown };
            // The name comes from the page, so only digits and dashes are allowed in it.
            if (rec.version !== 1 || !Array.isArray(rec.takes) || typeof rec.id !== 'string' || !/^[\d-]{19}$/.test(rec.id)) return answer(400, { error: 'not a recording' });
            const dir = join(import.meta.dirname, 'recordings'), file = `${rec.id}.json`;
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, file), JSON.stringify(rec));
            answer(200, { file: `recordings/${file}` });
          } catch { answer(400, { error: 'bad data' }); }
        });
      });
    },
  };
}

/** Prints a QR code with the HTTPS address, so a phone on the same Wi-Fi can open the game. */
function phoneQr(): Plugin {
  return {
    name: 'phone-qr',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address();
        const port = address && typeof address === 'object' ? address.port : 5174;
        const ip = Object.values(networkInterfaces()).flat()
          .find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
        if (!ip) return console.log('\n  No Wi-Fi address found. Is the computer online?\n');
        const url = `https://${ip}:${port}/`;
        qrcode.generate(url, { small: true }, (code: string) => {
          console.log(`\n  Open on your phone (same Wi-Fi): ${url}`);
          console.log('  The browser will warn about the certificate: it is local and self-signed.\n');
          console.log(code);
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const phone = mode === 'phone';
  return {
    base: './',
    // Separate caches, so `dev` and `phone` can run at the same time.
    cacheDir: phone ? 'node_modules/.vite-phone' : 'node_modules/.vite',
    plugins: [mediapipeWasm(), recordings(), ...(phone ? [basicSsl({ name: 'hand-of-god' }), phoneQr()] : [])],
    server: { port: phone ? 5174 : 5173, host: phone ? true : 'localhost', open: false },
    worker: { format: 'es' },
    build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
    optimizeDeps: { include: ['three', '@dimforge/rapier3d-compat', '@mediapipe/tasks-vision'] },
  };
});
