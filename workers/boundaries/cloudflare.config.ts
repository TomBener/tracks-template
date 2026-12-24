import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'tracks-boundaries',
    compatibilityDate: '2026-11-26',
    entrypoint: 'src/index.ts',
    // your own domain on Cloudflare, as in scripts/boundaries/publish.sh
    domains: ['boundaries.example.com'],
    env: {
      BUCKET: bindings.r2({
        name: 'tracks-boundaries',
      }),
    },
  },
});
