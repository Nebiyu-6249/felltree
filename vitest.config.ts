import { defineConfig } from 'vitest/config'

const config: ReturnType<typeof defineConfig> = defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 30_000, fileParallelism: false },
})
export default config
