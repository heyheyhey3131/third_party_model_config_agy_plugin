"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.install = install;
/** Custom-model integration installed alongside the current vendor desktop runtime. */
const electron_1 = require("electron");
const logModule = require("electron-log");
const customIpc_1 = require("./customIpc");
const proxy_1 = require("./proxy");
const modelIcons_1 = require("./modelIcons");
let installed = false;
function install(getLanguageServerPort) {
    if (installed)
        return;
    installed = true;
    // GUI launchers can leave a broken pipe. Keep file logging and real terminals.
    const consoleTransport = (logModule.default || logModule).transports?.console;
    if (consoleTransport && (!process.stdout?.isTTY || !process.stderr?.isTTY))
        consoleTransport.level = false;
    for (const stream of [process.stdout, process.stderr]) {
        stream?.on('error', (error) => {
            if (error.code === 'EPIPE') {
                if (consoleTransport)
                    consoleTransport.level = false;
            }
            else if (stream.listenerCount('error') === 1) {
                throw error;
            }
        });
    }
    (0, proxy_1.setLanguageServerPortResolver)(getLanguageServerPort);
    (0, customIpc_1.registerCustomModelHandlers)();
    // Registered before the vendor's ready callback, without replacing its startup,
    // updater, WSL integration, certificate policy, or window configuration.
    void electron_1.app.whenReady().then(() => {
        electron_1.session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
            const proxyPort = (0, proxy_1.getProxyPort)();
            const lsPort = getLanguageServerPort();
            if (!proxyPort || !lsPort)
                return callback({});
            const url = new URL(details.url);
            if (!['http:', 'https:'].includes(url.protocol) ||
                !['127.0.0.1', 'localhost'].includes(url.hostname) ||
                Number(url.port) !== lsPort) {
                return callback({});
            }
            if (/(?:\/|\.)LanguageServerService\/SetCloudCodeURL$/.test(url.pathname)) {
                callback({ cancel: true });
            }
            else if (/(?:\/|\.)LanguageServerService\/GetAvailableModels$/.test(url.pathname)) {
                callback({
                    redirectURL: `http://127.0.0.1:${proxyPort}/GetAvailableModels?ls=${encodeURIComponent(details.url)}`,
                });
            }
            else
                callback({});
        });
    });
    // The Hub UI (model selector included) renders inside a WebContentsView
    // (`hubWcv`), not the top-level BrowserWindow. Install the icon decoration as
    // a stylesheet in every loopback page that finishes loading, so React keeps
    // sole ownership of the selector's children. Injecting <img> nodes into those
    // React-managed rows is a known way to break reconciliation (removeChild /
    // NotFoundError), which blanks the Hub; `insertCSS` adds no DOM nodes at all.
    // The stylesheet is scoped to the current document, so a navigation simply
    // gets a fresh copy. Selectors only match Antigravity's model-selector test
    // ids, so unrelated loopback pages are unaffected.
    electron_1.app.on('child-process-gone', (_event, details) => {
        // GPU/utility crashes black out the whole window without a renderer crash.
        console.error('[Model Patch] Child process gone:', details?.type, details?.reason, details?.exitCode, details?.name);
    });
    electron_1.app.on('web-contents-created', (_event, contents) => {
        const describe = () => {
            try {
                return `${contents.getType()} ${contents.getURL()}`;
            }
            catch {
                return '(destroyed)';
            }
        };
        contents.on('render-process-gone', (_event, details) => {
            console.error('[Model Patch] Renderer gone:', describe(), details?.reason, details?.exitCode);
        });
        contents.on('unresponsive', () => {
            console.error('[Model Patch] Renderer unresponsive:', describe());
        });
        contents.on('responsive', () => {
            console.info('[Model Patch] Renderer responsive again:', describe());
        });
        contents.on('did-finish-load', () => {
            if (contents.isDestroyed())
                return;
            let url;
            try {
                url = new URL(contents.getURL());
            }
            catch {
                return;
            }
            if (!['http:', 'https:'].includes(url.protocol) ||
                !['127.0.0.1', 'localhost'].includes(url.hostname))
                return;
            let css;
            try {
                const models = (0, proxy_1.loadCustomModels)();
                css = (0, modelIcons_1.iconStylesheet)((0, modelIcons_1.iconMap)(models), (0, modelIcons_1.iconBaseMap)(models));
            }
            catch (error) {
                console.error('[Model Patch] Could not build model icon stylesheet:', error);
                return;
            }
            if (!css)
                return;
            try {
                void contents.insertCSS(css).catch((error) => {
                    console.error('[Model Patch] Could not install model icons:', error);
                });
            }
            catch (error) {
                console.error('[Model Patch] Could not install model icons:', error);
            }
        });
    });
    electron_1.app.on('browser-window-created', (_event, win) => {
        win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
            if (!isMainFrame || code === -3 || win.isDestroyed())
                return;
            console.error('[Model Patch] Desktop page failed to load:', code, description);
            electron_1.dialog.showErrorBox('Antigravity could not load', `${description} (${code})\n\nCheck the Electron and language-server logs. ` +
                'If this began after an update, reinstall a clean vendor build and run the patch preflight again.');
        });
        win.webContents.on('preload-error', (_event, _preload, error) => {
            console.error('[Model Patch] Preload failed:', error);
        });
    });
    electron_1.app.on('will-quit', () => {
        void (0, proxy_1.stopProxy)();
    });
}
//# sourceMappingURL=desktop.js.map