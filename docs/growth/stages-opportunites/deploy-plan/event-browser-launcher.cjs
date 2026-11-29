// Disposable CI wrapper only. The event harness itself is not modified.
// It remaps the restricted local port and resolves the harness's historical
// absolute puppeteer-core path to the CI-installed package.
const Module = require('module');
const net = require('net');

const requestedPuppeteer = 'C:/Users/user/.ScreamingFrogSEOSpider/node/5.1/node_modules/puppeteer-core';
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === requestedPuppeteer) {
    return originalLoad(require.resolve('puppeteer-core', { paths: [process.cwd()] }), parent, isMain);
  }
  return originalLoad(request, parent, isMain);
};

const originalListen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (args[0] === 63534) args[0] = Number(process.env.EVENT_E2E_PORT || 49152);
  return originalListen.apply(this, args);
};

const puppeteer = require('puppeteer-core');
const originalLaunch = puppeteer.launch.bind(puppeteer);
puppeteer.launch = (options = {}) => originalLaunch({
  ...options,
  executablePath: process.env.BROWSER_EXECUTABLE || options.executablePath
});

const harness = process.argv[2];
if (!harness) throw new Error('Usage: node event-browser-launcher.cjs <unchanged-event-harness>');
require(require('path').resolve(harness));
