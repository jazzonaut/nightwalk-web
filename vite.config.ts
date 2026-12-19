import { offline } from './offline.mjs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [offline()],
  server: { host: true, port: 5181, strictPort: true },
  preview: { port: 4181, strictPort: true },
  build: {
    rolldownOptions: {
      input: ['index.html', 'channel.html'],
      output: {
        codeSplitting: {
          groups: [
            { name: 'shaders', test: /\.glsl\?raw$/ },
            { name: 'three-core', test: /three[\\/]build[\\/]three\.core/ },
            { name: 'webgl', test: /three[\\/]build[\\/]three\.module/ },
            { name: 'simulation', test: /src[\\/]core[\\/]/ },
            { name: 'street-models', test: /[\\/](motor-models|night-models)\.ts$/ },
          ],
        },
      },
    },
  },
})
