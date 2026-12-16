// Run in isolation. Compile the real route with an in-memory AI stub, no listening server.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NextRequest } from 'next/server.js'

await mkdir('.local', { recursive: true })
const dir = await mkdtemp('.local/route-budget-')
try {
  const outfile = join(dir, 'fixture.mjs')
  const buildResult = await build({
    stdin: {
      contents: "export {GET,POST} from './route.ts'; export {observed} from '../../../lib/ai'",
      resolveDir: join(process.cwd(), 'src/app/api/chat'),
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    metafile: true,
    plugins: [
      {
        name: 'offline-only',
        setup(b) {
          b.onResolve({ filter: /^next\/server$/ }, () => ({ path: 'next/server.js', external: true }))
          b.onResolve({ filter: /^\.\.\/\.\.\/\.\.\/lib\/ai$/ }, () => ({
            path: 'fixture',
            namespace: 'local-model',
          }))
          b.onLoad({ filter: /.*/, namespace: 'local-model' }, () => ({
            contents: `
          let calls=0
          export const configuredProviders=()=>['eeum']
          export const hasLocal=()=>false
          export const gateway=async ()=>({ok:true,text:String(++calls)})
          export const unexpected=()=>{throw Error('unexpected model')}
          export {unexpected as localAnswer,unexpected as routeWithDsh}
          export const observed=()=>calls
        `,
          }))
        },
      },
    ],
  })
  assert.ok(Object.keys(buildResult.metafile.inputs).includes('local-model:fixture'))
  const { GET, POST, observed } = await import(pathToFileURL(outfile).href)
  const url = 'http://127.0.0.1:3628/api/chat'
  const headers = {
    'x-moa': '1',
    host: '127.0.0.1:3628',
    origin: new URL(url).origin,
    'content-type': 'application/json',
  }
  const body = JSON.stringify({ mode: 'gateway', provider: 'eeum', prompt: 'fixture' })
  const request = (cookie = '') =>
    POST(
      new NextRequest(url, {
        method: 'POST',
        headers: { ...headers, cookie, 'content-length': String(Buffer.byteLength(body)) },
        body,
      }),
    )
  const session = await GET(new NextRequest(url, { headers }))
  assert.equal(session.status, 200)
  const cookie = session.headers.get('set-cookie').split(';')[0]
  // Leave exactly one call in the real, process-wide 200-call UTC allowance.
  for (let n = 1; n < 200; n++) assert.equal((await request(cookie)).status, 200)
  assert.equal(observed(), 199)
  const before = observed()
  assert.equal((await request()).status, 403)
  const unauthenticated_calls = observed() - before
  const prior = observed()
  assert.equal((await request(cookie)).status, 200)
  const allowed_calls = observed() - prior
  const last = observed()
  assert.equal((await request(cookie)).status, 429)
  const over_limit_calls = observed() - last
  console.log(JSON.stringify({ unauthenticated_calls, allowed_calls, over_limit_calls }))
  assert.equal(observed(), 200)
} finally {
  await rm(dir, { recursive: true, force: true })
}
