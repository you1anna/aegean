import { after, before } from 'node:test';

/** Isolate ambient Git config in a serial test-file process, including children. */
export function isolateGitConfig(): void {
  const overrides = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  // A Git hook or a wrapper can export these; they would point fixture commands at another repository or index.
  const cleared = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT'];
  const previous = new Map<string, string | undefined>();
  before(() => {
    for (const [key, value] of Object.entries(overrides)) {
      previous.set(key, process.env[key]);
      process.env[key] = value;
    }
    for (const key of cleared) {
      previous.set(key, process.env[key]);
      delete process.env[key];
    }
  });
  after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}
