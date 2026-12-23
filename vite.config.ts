import { defineConfig, type Plugin } from 'vite';

/** Puts the script and styles inside index.html, so the built game is one file that opens with a double click. */
function oneFile(): Plugin {
  return {
    name: 'one-file',
    enforce: 'post',
    apply: 'build',
    generateBundle(_, bundle) {
      const page = Object.values(bundle).find((f) => f.fileName === 'index.html');
      if (!page || page.type !== 'asset') return;
      let html = String(page.source);
      for (const f of Object.values(bundle)) {
        if (f.type === 'chunk') {
          const tag = new RegExp('<script[^>]*src="[^"]*' + f.fileName.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + '"[^>]*></script>');
          // Scripts in the head run before the page exists unless they are modules, which wait on their own.
          html = html.replace(tag, () => '<script type="module">' + f.code.replace(/<\/script/g, '<\\/script') + '</script>');
          delete bundle[f.fileName];
        } else if (f.fileName.endsWith('.css')) {
          const tag = new RegExp('<link[^>]*href="[^"]*' + f.fileName.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + '"[^>]*>');
          html = html.replace(tag, () => '<style>' + String(f.source) + '</style>');
          delete bundle[f.fileName];
        }
      }
      page.source = html;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [oneFile()],
  build: { target: 'es2022', modulePreload: false, chunkSizeWarningLimit: 2000 },
});
