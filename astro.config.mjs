import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'static',
  build: { format: 'directory' },
  redirects: { '/report.html': '/preview/' },
  devToolbar: { enabled: false },
  vite: { plugins: [tailwindcss()] },
});
