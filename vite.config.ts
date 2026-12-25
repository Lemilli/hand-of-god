import { createHash } from 'node:crypto';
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

const CDN = 'https://cdn.jsdelivr.net';
/** The recognition model never changes, so its address is fixed to one commit of the public repository. */
const MODEL_COMMIT = '91e330b3b104721a9cf8a41f436e6513f97b52d5';
const LIBS = [
  { id: 'three', pack: 'three', files: ['build/three.module.js', 'build/three.core.js'] },
  { id: '@dimforge/rapier3d-compat', pack: '@dimforge/rapier3d-compat', files: ['dist/rapier.mjs'] },
];
const packDir = (pack: string) => join(import.meta.dirname, 'node_modules', pack);
const versionOf = (pack: string) => (JSON.parse(readFileSync(join(packDir(pack), 'package.json'), 'utf8')) as { version: string }).version;

/**
 * GitHub Pages is very slow from some networks. The big ready-made parts, about 95% of the download, come
 * from the jsDelivr CDN: exactly the npm files, checked by hash. If the CDN does not answer, the copies
 * next to the game are used. Only in the build: while developing nothing is loaded from the internet.
 */
function fastParts(): Plugin {
  return {
    name: 'fast-parts',
    apply: 'build',
    config: () => ({ build: { rollupOptions: { external: LIBS.map((l) => l.id) } } }),
    generateBundle() {
      for (const l of LIBS) for (const f of l.files) this.emitFile({ type: 'asset', fileName: `vendor/${l.pack}/${f}`, source: readFileSync(join(packDir(l.pack), f)) });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const main = /<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/.exec(html);
        if (!main) throw new Error('The main script was not found in index.html');
        const libs = LIBS.map((l) => ({
          id: l.id, own: `./vendor/${l.pack}/`, fast: `${CDN}/npm/${l.pack}@${versionOf(l.pack)}/`,
          files: l.files.map((f) => [f, `sha384-${createHash('sha384').update(readFileSync(join(packDir(l.pack), f))).digest('base64')}`]),
        }));
        const recognition = { wasm: `${CDN}/npm/@mediapipe/tasks-vision@${versionOf('@mediapipe/tasks-vision')}/wasm`, model: `${CDN}/gh/Lemilli/hand-of-god@${MODEL_COMMIT}/public/models/hand_landmarker.task` };
        const boot = `<script>
      (async () => {
        const libs = ${JSON.stringify(libs)}, imports = {}, integrity = {};
        let fast = false;
        try { fast = (await fetch(libs[0].fast + 'package.json', { signal: AbortSignal.timeout(3000) })).ok; } catch { /* blocked or offline: use our own copies */ }
        for (const l of libs) {
          const base = new URL(fast ? l.fast : l.own, location.href).href;
          imports[l.id] = base + l.files[0][0];
          for (const [f, hash] of l.files) integrity[base + f] = hash;
        }
        if (fast) window.fastRecognition = ${JSON.stringify(recognition)};
        const add = (o) => document.head.append(Object.assign(document.createElement('script'), o));
        add({ type: 'importmap', textContent: JSON.stringify({ imports, integrity }) });
        add({ type: 'module', src: ${JSON.stringify(main[1])}, onerror: () => {
          // The browser may still hold the page from before an update, and its files are gone. Ask for a new one, once.
          if (!location.search.includes('fresh=')) location.replace('?fresh=' + Date.now());
          else document.querySelector('#card p').textContent = 'The game did not load. Check the connection and reload the page.';
        } });
      })();
    </script>`;
        return html.replace(main[0], () => boot).replace(/\s*<link rel="modulepreload"[^>]*>/g, '').replace('</title>', `</title>\n    <link rel="preconnect" href="${CDN}" crossorigin />`);
      },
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
    plugins: [mediapipeWasm(), fastParts(), recordings(), ...(phone ? [basicSsl({ name: 'hand-of-god' }), phoneQr()] : [])],
    server: { port: phone ? 5174 : 5173, host: phone ? true : 'localhost', open: false },
    worker: { format: 'es' },
    build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
    optimizeDeps: { include: ['three', '@dimforge/rapier3d-compat', '@mediapipe/tasks-vision'] },
  };
});
