import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: { port: 5181, strictPort: true },
  preview: { port: 4181, strictPort: true },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /three[\\/]build[\\/]three\.core/ },
            { name: 'webgl', test: /three[\\/]build[\\/]three\.module/ },
          ],
        },
      },
    },
  },
})
