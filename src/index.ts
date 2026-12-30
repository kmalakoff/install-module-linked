import getSpecifier from './lib/get-specifier.ts';
import resolveOptions from './lib/resolve-options.ts';
import type { GetScopedSpecifiedCallback, InstallCallback, InstallOptions } from './types.ts';
import worker from './workers/async.ts';
import workerSync from './workers/sync.ts';

export { default as clear } from './lib/clear.ts';
export { default as install } from './lib/install.ts';
export { default as parseInstallString } from './lib/parse-install-string.ts';
export type * from './types.ts';

export default function installModule(installString: string, nodeModulesPath: string, callback: InstallCallback): void;
export default function installModule(installString: string, nodeModulesPath: string, options: InstallOptions, callback: InstallCallback): void;
export default function installModule(installString: string, nodeModulesPath: string, options?: InstallOptions): Promise<string>;
export default function installModule(installString: string, nodeModulesPath: string, options?: InstallOptions | InstallCallback, callback?: InstallCallback): void | Promise<string> {
  callback = typeof options === 'function' ? options : callback;
  options = typeof options === 'function' ? {} : ((options || {}) as InstallOptions);

  if (typeof callback === 'function') return worker(installString, nodeModulesPath, options, callback);
  return new Promise((resolve, reject) => worker(installString, nodeModulesPath, options, (err, dest) => (err ? reject(err) : resolve(dest as string))));
}

export function sync(installString: string, nodeModulesPath: string, options?: InstallOptions): string | undefined {
  return workerSync(installString, nodeModulesPath, resolveOptions(options || {}));
}

/** Resolves an install string to `name@<exact version>`; an exact version is returned without a registry lookup. */
export function resolveSpecifier(installString: string, callback: GetScopedSpecifiedCallback): void;
export function resolveSpecifier(installString: string, options: InstallOptions, callback: GetScopedSpecifiedCallback): void;
export function resolveSpecifier(installString: string, options?: InstallOptions): Promise<string>;
export function resolveSpecifier(installString: string, options?: InstallOptions | GetScopedSpecifiedCallback, callback?: GetScopedSpecifiedCallback): void | Promise<string> {
  callback = typeof options === 'function' ? options : callback;
  options = typeof options === 'function' ? {} : ((options || {}) as InstallOptions);
  const { fetchText } = resolveOptions(options);

  if (typeof callback === 'function') return getSpecifier(installString, fetchText, callback);
  return new Promise((resolve, reject) => getSpecifier(installString, fetchText, (err, specifier) => (err ? reject(err) : resolve(specifier as string))));
}
