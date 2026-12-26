import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import webExtension from 'vite-plugin-web-extension';
import * as fs from 'fs';
import * as path from 'path';

export default defineConfig(({ mode }) => {
  const targetBrowser = process.env.TARGET_BROWSER || (mode === 'firefox' ? 'firefox' : 'chrome');

  return {
    plugins: [
      react(),
      webExtension({
        manifest: () => {
          const manifestStr = fs.readFileSync(path.resolve(__dirname, 'src/manifest.json'), 'utf-8');
          const manifest = JSON.parse(manifestStr);
          
          const hostPerms = new Set<string>(
            Array.isArray(manifest.host_permissions) ? manifest.host_permissions : []
          );

          if (targetBrowser === 'firefox') {
            delete manifest.key;
            const perms = new Set<string>(Array.isArray(manifest.permissions) ? manifest.permissions : []);
            perms.add('downloads');
            perms.add('downloads.open');
            manifest.permissions = Array.from(perms);
            hostPerms.add('https://addons.mozilla.org/*');
            manifest.host_permissions = Array.from(hostPerms);
            manifest.browser_specific_settings = {
              gecko: {
                id: 'noodle@tau',
                strict_min_version: '113.0',
                data_collection_permissions: {
                  required: ['none']
                }
              }
            };
            manifest.options_ui = {
              page: manifest.options_page || 'options.html',
              open_in_tab: true,
            };
            delete manifest.options_page;
            if (manifest.background && manifest.background.service_worker) {
               manifest.background.scripts = [manifest.background.service_worker];
               delete manifest.background.service_worker;
            }
          } else {
            delete manifest.browser_specific_settings;
            hostPerms.add('https://chromewebstore.google.com/*');
            hostPerms.add('https://clients2.google.com/*');
            manifest.host_permissions = Array.from(hostPerms);
          }
          return manifest;
        },
        browser: targetBrowser,
        webExtConfig: {
          target: targetBrowser === 'firefox' ? 'firefox-desktop' : 'chromium',
          keepProfileChanges: true,
          firefoxProfile: path.resolve(__dirname, '.dev-profile'),
          chromiumProfile: path.resolve(__dirname, '.dev-profile'),
          profileCreateIfMissing: true,
        } as any,
      }),
    ],
    build: {
      outDir: targetBrowser === 'firefox' ? 'dist-firefox' : 'dist',
      modulePreload: false,
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        '@tautracker/moodle-client': path.resolve(__dirname, '../../packages/moodle-client/src/index.ts'),
      },
    },
  };
});
