import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const title = 'MaxiNego | Tu tienda digital en Bolivia';
const description = 'Creá tu tienda digital, publicá tu catálogo de productos y servicios y recibí pedidos por WhatsApp. Para comercios locales en Bolivia.';
const image = 'https://www.maxinego.app/assets/share/maxinego-portada-v1.jpg';
const alt = 'MaxiNego: tu tienda digital con pedidos por WhatsApp. Una comerciante sostiene su celular en su negocio.';

// Keep the app shell for tenant pages and use the same runtime entrypoints
// on the new social version of the homepage.
export function renderHomeShareHtml(shell) {
  const socialBlock = /    <!-- Open Graph \/ Redes Sociales [\s\S]*?(?=    <!-- Datos estructurados)/;
  const topMetadata = /<title>[^<]+<\/title>\s*<meta\s+name="description"[\s\S]*?\/>/;
  if (!socialBlock.test(shell) || !topMetadata.test(shell)) {
    throw new Error('No se encontraron los metadatos de la portada en el HTML compilado.');
  }
  const metadata = [
    '<title>' + title + '</title>',
    '<meta name="description" content="' + description + '" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:locale" content="es_BO" />',
    '<meta property="og:site_name" content="MAXINEGO" />',
    '<meta property="og:url" content="https://www.maxinego.app/" />',
    '<meta property="og:title" content="' + title + '" />',
    '<meta property="og:description" content="' + description + '" />',
    '<meta property="og:image" content="' + image + '" />',
    '<meta property="og:image:type" content="image/jpeg" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="' + alt + '" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    '<meta name="twitter:url" content="https://www.maxinego.app/" />',
    '<meta name="twitter:title" content="' + title + '" />',
    '<meta name="twitter:description" content="' + description + '" />',
    '<meta name="twitter:image" content="' + image + '" />',
    '<meta name="twitter:image:alt" content="' + alt + '" />',
  ];
  return shell.replace(socialBlock, '').replace(topMetadata, metadata.join('\n    '));
}

/** @returns {import('vite').Plugin} */
export function homeSharePlugin() {
  return {
    name: 'maxinego-home-share',
    apply: 'build',
    async writeBundle(options) {
      const out = resolve(options.dir ?? 'dist');
      const dir = resolve(out, 'assets/share');
      const shell = await readFile(resolve(out, 'index.html'), 'utf8');
      await mkdir(dir, { recursive: true });
      await writeFile(resolve(dir, 'app.html'), shell, 'utf8');
      await writeFile(resolve(out, 'index.html'), renderHomeShareHtml(shell), 'utf8');
    },
  };
}
