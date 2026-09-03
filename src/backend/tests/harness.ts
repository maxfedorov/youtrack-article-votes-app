// A test runner small enough not to need a test framework. Each test file registers cases with
// test() and ends with run(); esbuild bundles the file and plain node executes it, so the modules
// under test must stay free of YouTrack runtime imports.

type Case = {name: string; fn: () => void};

const cases: Case[] = [];

export function test(name: string, fn: () => void): void {
  cases.push({name, fn});
}

/** Runs every registered case, reports each one, and exits non-zero if any failed. */
export function run(suite: string): void {
  let failed = 0;
  console.log(`${suite}`);
  cases.forEach(({name, fn}) => {
    try {
      fn();
      console.log(`  ok  ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}`);
      console.log(`      ${(e as Error).message.split('\n').join('\n      ')}`);
    }
  });
  console.log(`\n${cases.length - failed}/${cases.length} passed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}
