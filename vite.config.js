import {defineConfig} from 'vite';
import {createRoomsPlugin} from './src/server/viteMiddleware.js';

export default defineConfig({
  plugins: [createRoomsPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
