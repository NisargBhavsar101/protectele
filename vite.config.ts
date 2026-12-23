import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * Search-engine files that need the site's public address (VITE_SITE_URL in
 * .env, e.g. https://www.example.com). With it set, the build adds canonical
 * and social-preview links to index.html and writes sitemap.xml; robots.txt is
 * always written.
 */
function seo(siteUrl: string): Plugin {
  const base = siteUrl.replace(/\/+$/, '');
  const valid = /^https?:\/\/[^\s"<>]+$/i.test(base);
  return {
    name: 'protect-seo',
    transformIndexHtml(html) {
      if (!valid) return html;
      const tags = [
        `<link rel="canonical" href="${base}/" />`,
        `<meta property="og:url" content="${base}/" />`,
        `<meta property="og:image" content="${base}/og-image.jpg" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta name="twitter:image" content="${base}/og-image.jpg" />`,
      ].join('\n    ');
      return html
        .replace('<meta name="twitter:card" content="summary" />', '<meta name="twitter:card" content="summary_large_image" />')
        .replace('"@type": "LocalBusiness",', `"@type": "LocalBusiness",\n        "url": "${base}/",\n        "image": "${base}/og-image.jpg",\n        "logo": "${base}/apple-touch-icon.png",`)
        .replace('</head>', `    ${tags}\n  </head>`);
    },
    generateBundle() {
      const robots = ['User-agent: *', 'Allow: /', valid ? `Sitemap: ${base}/sitemap.xml` : ''].filter(Boolean).join('\n');
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `${robots}\n` });
      if (valid) {
        const today = new Date().toISOString().slice(0, 10);
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            `  <url><loc>${base}/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>\n` +
            '</urlset>\n',
        });
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), seo(env.VITE_SITE_URL ?? '')],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    build: {
      rollupOptions: {
        output: {
          // Libraries change far less often than the site: separate files stay
          // cached in visitors' browsers across website updates.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
            if (id.includes('@supabase')) return 'supabase';
            if (id.includes('lucide-react')) return 'icons';
            return undefined;
          },
        },
      },
    },
  };
});
