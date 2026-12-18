import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { storefrontRouter } from './src/routes/storefront.ts';
import { accountRouter } from './src/routes/account.ts';
import { adminRouter } from './src/routes/admin.ts';
import { securityHeaders } from './src/lib/security.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = 3000;
  const isProd = process.env['NODE_ENV'] === 'production';

  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(
    express.urlencoded({
      extended: false,
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  // SEO robots.txt & dynamic sitemap.xml
  app.get('/robots.txt', (_req, res) => {
    const appUrl = process.env['APP_URL'] || 'http://localhost:3000';
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: ${appUrl}/sitemap.xml\n`,
    );
  });

  app.get('/sitemap.xml', async (_req, res) => {
    const appUrl = process.env['APP_URL'] || 'http://localhost:3000';
    const staticPaths = ['/', '/catalog', '/quiz', '/track'];
    try {
      const [{ getCatalogProducts }, { db }, { cmsPages }] = await Promise.all([
        import('./src/db/catalog.ts'),
        import('./src/db/index.ts'),
        import('./src/db/schema.ts'),
      ]);
      const [catalog, pages] = await Promise.all([
        getCatalogProducts(false),
        db.select({ slug: cmsPages.slug }).from(cmsPages),
      ]);
      const urls = [
        ...staticPaths,
        ...catalog.map((p) => `/product/${p.slug}`),
        ...pages.map((p) => `/pages/${p.slug}`),
      ];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map((u) => `  <url><loc>${appUrl}${u}</loc></url>`)
        .join('\n')}\n</urlset>`;
      res.type('application/xml').send(xml);
    } catch {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${staticPaths
        .map((u) => `  <url><loc>${appUrl}${u}</loc></url>`)
        .join('\n')}\n</urlset>`;
      res.type('application/xml').send(xml);
    }
  });

  // API routes
  app.use('/api', storefrontRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/admin', adminRouter);

  // Centralized API error fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Luxury Parfumerie server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
