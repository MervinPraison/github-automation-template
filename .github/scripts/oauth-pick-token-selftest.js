/**
 * Tests oauth-pick-token.sh against a fake `claude` command.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, 'oauth-pick-token.sh');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-token-'));
fs.writeFileSync(path.join(dir, 'claude'), `#!/usr/bin/env bash
case "$CLAUDE_CODE_OAUTH_TOKEN" in
  good*) echo OK ;;
  limited*) echo "You've hit your limit · resets 1:21pm (UTC)"; exit 1 ;;
  quiet*) echo "You've hit your limit · resets 1:21pm (UTC)" ;;
  revoked*) echo "Failed to authenticate. API Error: 401 OAuth token has been revoked."; exit 1 ;;
  *) echo "API Error: 529 Overloaded."; exit 1 ;;
esac
`, { mode: 0o755 });

function pick(primary, secondary, active = 'primary') {
  const output = path.join(dir, 'output');
  fs.writeFileSync(output, '');
  const run = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}${path.delimiter}${process.env.PATH}`,
      GITHUB_OUTPUT: output,
      CLAUDE_CODE_OAUTH_TOKEN: primary,
      CLAUDE_CODE_OAUTH_TOKEN_B: secondary,
      CLAUDE_OAUTH_ACTIVE: active,
    },
  });
  for (const token of [primary, secondary].filter(Boolean)) {
    assert(!`${run.stdout}${run.stderr}`.includes(token), 'a token must not reach the log');
  }
  if (run.status !== 0) return `exit ${run.status}`;
  const lines = fs.readFileSync(output, 'utf8').split('\n');
  return `${lines[1]} ${lines[3]}`;
}

try {
  assert.strictEqual(pick('good-a', 'good-b'), 'good-a slot=primary');
  assert.strictEqual(pick('good-a', 'good-b', 'secondary'), 'good-b slot=secondary');
  for (const state of ['limited', 'quiet', 'revoked', 'busy']) {
    assert.strictEqual(pick(`${state}-a`, 'good-b'), 'good-b slot=secondary');
  }
  assert.strictEqual(pick('limited-a', 'limited-b'), 'limited-a slot=primary-unprobed');
  assert.strictEqual(pick('revoked-a', 'limited-b'), 'limited-b slot=secondary-unprobed');
  assert.strictEqual(pick('limited-a', 'busy-b'), 'busy-b slot=secondary-unprobed');
  assert.strictEqual(pick('revoked-a', 'revoked-b'), 'revoked-a slot=primary-unprobed');
  assert.strictEqual(pick('', ''), 'exit 1');
  console.log('ok: oauth-pick-token');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
