import {defineConfig, type Plugin} from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';
import { youtrackApiGenerator, youtrackRouter, youtrackExtensionProperties, youtrackAppSettings, youtrackAutoUpload, youtrackBackendBundles } from '@jetbrains/youtrack-apps-tools/dx';

/**
 * The router plugin turns `withPermissions(handle, [...])` into a `permissions` field on the
 * endpoint, but leaves the import behind: every scope file still requires `withPermissions.js` and
 * never calls it. This drops that require, and the file itself once nothing references it, so the
 * package ships no dead code. Must run after `youtrackRouter()`, which emits the scope files.
 */
function dropUnusedWithPermissions(): Plugin {
    const requireLine = /^const withPermissions = require\("\.\/withPermissions\.js"\);\n/m;
    return {
        name: 'drop-unused-with-permissions',
        apply: 'build',
        generateBundle(_options, bundle) {
            let stillUsed = false;
            for (const file of Object.values(bundle)) {
                if (file.fileName === 'withPermissions.js') {
                    continue;
                }
                const code = file.type === 'asset' ? String(file.source) : file.code;
                const stripped = code.replace(requireLine, '');
                if (/withPermissions/.test(stripped)) {
                    stillUsed = true;
                } else if (stripped !== code) {
                    if (file.type === 'asset') {
                        file.source = stripped;
                    } else {
                        file.code = stripped;
                    }
                }
            }
            if (!stillUsed) {
                delete bundle['withPermissions.js'];
            }
        }
    };
}


export default defineConfig({
    optimizeDeps: {
        exclude: ['@jetbrains/youtrack-apps-tools']
    },
    ssr: {
        noExternal: [],
        external: ['@jetbrains/youtrack-apps-tools']
    },
    plugins: [
        tsconfigPaths(),
        youtrackApiGenerator(),
        youtrackRouter(),
        dropUnusedWithPermissions(),
        youtrackExtensionProperties(),
        // TypeScript workflow rules: each file in src/workflows becomes dist/<name>.js.
        youtrackBackendBundles([{src: 'src/workflows'}]),
        // The app has no admin settings, but this plugin also declares the global AppSettings type
        // that every handler context references.
        youtrackAppSettings(),
        youtrackAutoUpload({ enabled: process.env.AUTOUPLOAD === 'true', buildName: 'backend' })
    ],
    build: {
        outDir: './dist',
        emptyOutDir: !process.argv.includes('--watch'), // clean dist/ on fresh builds, preserve it in watch mode
        // Backend files should NOT be minified for easier debugging in workflow editor
        minify: false,
        lib: {
            entry: [],
            name: 'router',
            fileName: 'router',
            formats: ['cjs']
        },
        rollupOptions: {
            external: [
                /^@jetbrains\/youtrack-scripting-api\//,
                /^node:/,
                // Externalize Node.js built-ins and Vite plugin dependencies
                'child_process',
                'fs-extra',
                'fast-glob',
                'ts-morph',
                'path',
                'fs',
                'os',
                'stream',
                'util',
                'assert',
                'constants',
                'events',
                'perf_hooks'
            ],
            output: {
                entryFileNames: '[name].js',
                chunkFileNames: '[name].js',
                // Create shared chunks for backend modules to force require() statements
                manualChunks: (id) => {
                    // Handler files (entry points) - don't chunk
                    if (id.includes('/backend/router/')) {
                        return null;
                    }

                    // Any other backend code - create shared chunks by top-level directory
                    const backendMatch = id.match(/\/backend\/([^/]+)\//);
                    if (backendMatch) {
                        return `backend-${backendMatch[1]}`; // e.g., backend-infrastructure, backend-utils, backend-services
                    }

                    return null;
                },
            },
        },
    }
});
