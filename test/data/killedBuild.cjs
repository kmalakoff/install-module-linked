// Starts an install whose npm step writes the package and then kills this process, as Ctrl-C or a crash would.
const fs = require('fs');
const path = require('path');
const installModule = require('install-module-linked');

function killedSpawn(_command, _args, options) {
  const dir = path.join(options.cwd, 'node_modules', 'fake-pkg');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"fake-pkg","version":"1.0.0"}');
  process.kill(process.pid, 'SIGKILL');
}

installModule('fake-pkg@1.0.0', process.argv[3], { cachePath: process.argv[2], spawn: killedSpawn }, () => {});
