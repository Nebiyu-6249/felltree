import { defineConfig } from 'tsdown'

const shared = { platform: 'node', target: 'node18', minify: { compress: true, mangle: false }, clean: false } as const

const config: ReturnType<typeof defineConfig> = defineConfig([
  { ...shared, entry: { index: 'src/index.ts' }, format: 'esm', dts: true, clean: true },
  { ...shared, entry: { index: 'src/index.cjs.ts' }, format: 'cjs', dts: false, outputOptions: { exports: 'default' } },
])
export default config
