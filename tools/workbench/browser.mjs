import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

// Serve only the installed WASM entry and synthetic public fixtures.
// The first fetch deliberately fails. The next init must recover.
export async function safari(root, exchange, endpointInputs) {
  const prefix = '/' + randomUUID() + '/';
  const files = new Map(
    ['client.mjs', 'fixture.mjs'].map((file) => [
      file,
      'tools/workbench/' + file,
    ]),
  );
  for (const name of [
    'loader.mjs',
    'adapter.mjs',
    'backend.mjs',
    'entry.mjs',
    'index.mjs',
    'backend_bg.wasm',
  ])
    files.set(name, join(root, 'wasm', name));
  const result = Promise.withResolvers();
  let attempts = 0;
  const server = createServer(async (req, res) => {
    try {
      const path = req.url.startsWith(prefix)
        ? req.url.slice(prefix.length)
        : null;
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'GET' && path === '') {
        res.setHeader('Content-Type', 'text/html');
        return res.end(`<!doctype html><title>Workbench proof</title><body>Running Workbench checks<script type="module">
          const post=async(path,data)=>(await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})).json();
          try{
            const api=await import('./index.mjs');
            const {exercise}=await import('./client.mjs');
            try { api.runtime(); throw Error('early call'); } catch(e){if(!/await init/.test(e.message))throw e}
            try {await api.init();throw Error('fetch succeeded');} catch(e){if(!/503/.test(e.message))throw e}
            await Promise.all([api.init(),api.init()]);
            const traces=[];
            for(const method of ['conceptual','logical'])
              traces.push(...await exercise(api,method,(method,message)=>post('submit',{method,message})));
            const inputs=await (await fetch('endpoints')).json();
            const endpoints=inputs.map(({context,session,request})=>api.execute(context,session,request));
            await post('done',{traces,endpoints,agent:navigator.userAgent,runtime:api.runtime()});
            document.body.textContent='Workbench scenarios complete. See terminal for parity results.';
          } catch(e){await post('done',{error:e.message+' '+e.stack});document.body.textContent=e.message}
        </script>`);
      }
      if (req.method === 'GET' && path === 'endpoints') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify(endpointInputs));
      }
      if (req.method === 'GET' && files.has(path)) {
        const wasm = path.endsWith('.wasm');
        if (wasm && ++attempts === 1) return res.writeHead(503).end();
        res.setHeader(
          'Content-Type',
          wasm ? 'application/wasm' : 'text/javascript',
        );
        return res.end(readFileSync(files.get(path)));
      }
      if (
        req.method === 'POST' &&
        ['submit', 'done'].includes(path) &&
        req.headers['content-type'] === 'application/json'
      ) {
        let body = '';
        req.setEncoding('utf8');
        for await (const part of req) {
          body += part;
          if (body.length > 4_000_000) throw Error('oversize request');
        }
        const data = JSON.parse(body);
        const response =
          path === 'submit' ? exchange(data.method, data.message) : {};
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(response));
        if (path === 'done') result.resolve(data);
        return;
      }
      res.writeHead(404).end();
    } catch (error) {
      res.writeHead(500).end();
      result.reject(error);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const timeout = setTimeout(
    () => result.reject(Error('Safari timed out')),
    90000,
  );
  try {
    execFileSync('open', [
      '-b',
      'com.apple.Safari',
      'http://127.0.0.1:' + server.address().port + prefix,
    ]);
    const report = await result.promise;
    if (report.error) throw Error(report.error);
    if (attempts !== 2) throw Error('Unexpected WASM requests: ' + attempts);
    return report;
  } finally {
    clearTimeout(timeout);
    server.close();
    server.closeAllConnections();
  }
}
