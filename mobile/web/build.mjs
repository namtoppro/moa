import { build } from 'esbuild'
import { mkdir, copyFile, writeFile, readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const root = fileURLToPath(new URL('../../', import.meta.url))
process.chdir(root)
const out = join(root, 'dist/phone')
await mkdir(out, { recursive: true })
const browserModules = {
  name: 'phone-runtime',
  setup(b) {
    // WebKit formats native constructors differently from V8. Only same-realm
    // plain data can enter the mobile tool, so use strict constructor identity.
    let checked = false
    b.onLoad({ filter: /\/@deepseek-ai\/dsh-tools\/lib\/shared-[^/]+\.js$/ }, async (args) => {
      const source = await readFile(args.path, 'utf8')
      const signature =
        'Function.prototype.toString.call(constructor) === `function ${name}() { [native code] }`'
      if (!source.includes(signature)) return
      checked = true
      return {
        contents: source.replace(
          signature,
          "((name === 'Object' && constructor === Object) || (name === 'Array' && constructor === Array))",
        ),
        loader: 'js',
      }
    })
    b.onEnd(() => {
      if (!checked) throw new Error('Review DSH constructor compatibility for this release')
    })
    b.onResolve({ filter: /^node:crypto$/ }, (args) => {
      if (!args.importer.endsWith('/integrations/dsh/runtime.ts')) return
      return b.resolve('@deepseek-ai/dsh-util-crypto', { kind: 'import-statement', resolveDir: root })
    })
    b.onResolve({ filter: /^@deepseek-ai\/dsh-llm$/ }, (args) =>
      args.importer.includes('/@deepseek-ai/dsh-tools/')
        ? { path: 'llm-values', namespace: 'phone-runtime' }
        : undefined,
    )
    b.onLoad({ filter: /.*/, namespace: 'phone-runtime' }, () => ({
      contents:
        "export { HarnessError } from '@deepseek-ai/dsh-error'; export { createToolResultMessage } from '@deepseek-ai/dsh-llm/message'",
      resolveDir: root,
    }))
    b.onResolve({ filter: /^next\/image$/ }, () => ({ path: 'local-image', namespace: 'image' }))
    b.onLoad({ filter: /.*/, namespace: 'image' }, async () => {
      // The brand mark is rendered again on each turn. Keep it available offline.
      const logo = (await readFile('public/moa.svg')).toString('base64')
      return {
        contents: `import { createElement } from 'react'
          export default function Image({ src, unoptimized, ...props }) {
            if (src !== '/moa.svg') throw new Error('Unknown mobile asset')
            return createElement('img', { ...props, src: 'data:image/svg+xml;base64,${logo}' })
          }`,
        resolveDir: root,
      }
    })
  },
}
const css = 'src/app/globals.css'
const compiled = await postcss([tailwind({ optimize: true })]).process(
  (await readFile(css, 'utf8')).replace(
    '@import "tailwindcss";',
    '@import "tailwindcss" source(none); @source "./page.tsx";',
  ),
  { from: join(root, css) },
)
await writeFile(
  join(out, 'style.css'),
  compiled.css +
    '\n@font-face{font-family:Pretendard;src:url(./font.woff2) format("woff2");font-weight:100 900;font-display:swap}html{--pretendard:Pretendard}html,body,#app{height:100%}',
)
for (const [from, to] of [
  ['public/moa.svg', 'moa.svg'],
  ['mobile/web/index.html', 'index.html'],
  ['node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2', 'font.woff2'],
  ['node_modules/@wllama/wllama/esm/wasm/wllama.wasm', 'wllama.wasm'],
])
  await copyFile(from, join(out, to))
const buildInfo = await build({
  metafile: true,
  entryPoints: ['mobile/web/entry.tsx'],
  outfile: join(out, 'script.js'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['chrome110', 'safari17'],
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [browserModules],
  minify: true,
  legalComments: 'external',
  logLevel: 'info',
})

// Keep all notices beside the bundled JavaScript in the two signed containers.
const packages = new Set(
  Object.keys(buildInfo.metafile.inputs)
    .map((name) => name.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
)
const notices = [await readFile(join(out, 'script.js.LEGAL.txt'), 'utf8')]
for (const folder of [...packages].sort()) {
  const license = (await readdir(folder)).find((n) => /^licen[sc]e(\.txt|\.md)?$/i.test(n))
  if (!license) throw new Error('Missing notice: ' + folder)
  notices.push(folder + '\n' + (await readFile(join(folder, license), 'utf8')))
}
notices.push(
  'Qwen3-0.6B (Android only) · Qwen Team · Apache-2.0 · Unsloth Q4_K_M quantization\nhttps://huggingface.co/unsloth/Qwen3-0.6B-GGUF/tree/50968a4468ef4233ed78cd7c3de230dd1d61a56b',
)
for (const name of ['Apache-2.0', 'llama.cpp', 'Pretendard'])
  notices.push(name + '\n' + (await readFile('mobile/notices/' + name + '.txt', 'utf8')))
await writeFile(join(out, 'script.js.LEGAL.txt'), notices.join('\n\n'))
