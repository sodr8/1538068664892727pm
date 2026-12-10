import fs from 'node:fs';
import path from 'node:path';
import { createUpdateBundleFromBuild } from './selfUpdate';

const appDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf-8')) as {
  version?: string;
};

const version = (process.env.APP_VERSION || pkg.version || '1.0.0').replace(/^v/i, '');
const commit = process.env.GIT_SHA || 'local';
const outDir = process.env.UPDATE_OUT_DIR || path.join(appDir, 'dist');

const result = createUpdateBundleFromBuild({
  appDir,
  version,
  commit,
  outDir,
});

console.log(
  `Created update bundle ${path.basename(result.bundlePath)} (${result.sizeBytes} bytes, sha256=${result.sha256})`
);
