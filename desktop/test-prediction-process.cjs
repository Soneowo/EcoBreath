const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {PassThrough} = require('node:stream');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {PredictionProcess, validateRequest} = require('./prediction-process.cjs');

// These children exercise the actual process controller, including event order,
// UTF-8 byte boundaries, termination and its stdin/stdout protocol. No model
// weights or Electron/browser session are needed to test this boundary.
class Child extends EventEmitter {
  constructor({closeOnKill = true, throwOnKill = false} = {}) {
    super();
    this.stdin = new PassThrough();
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.input = '';
    this.kills = 0;
    this.stdin.on('data', chunk => { this.input += chunk.toString('utf8'); });
    this.closeOnKill = closeOnKill;
    this.throwOnKill = throwOnKill;
  }
  kill() {
    this.kills += 1;
    if (this.throwOnKill) throw new Error('fixture kill failure');
    if (this.closeOnKill) queueMicrotask(() => this.emit('close', null, 'SIGTERM'));
    return this.closeOnKill;
  }
  result(value, code = 0) {
    this.stdout.write(JSON.stringify(value));
    this.emit('close', code, null);
  }
}

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ecobreath-process-test-'));
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify({python_path: process.execPath}), 'utf8');
  const children = [];
  const calls = [];
  const waiters = [];
  const runner = new PredictionProcess(root, {
    timeoutMs: options.timeoutMs || 500,
    ...options.controller,
    spawnProcess: (...args) => {
      const child = new Child(options.child);
      children.push(child);
      calls.push(args);
      for (const notify of waiters.splice(0)) notify(child);
      return child;
    },
  });
  t.after(async () => {
    for (const child of children) child.emit('close', null, 'SIGTERM');
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(root).startsWith('ecobreath-process-test-'));
    await fs.rm(root, {recursive: true, force: true});
  });
  return {
    root, runner, children, calls,
    spawned: () => children.length ? Promise.resolve(children.at(-1)) : new Promise(resolve => waiters.push(resolve)),
    nextSpawned: () => new Promise(resolve => waiters.push(resolve)),
  };
}

const bounded = (promise, ms = 250) => Promise.race([
  promise.then(value => ({kind: 'resolved', value}), error => ({kind: 'rejected', error})),
  new Promise(resolve => setTimeout(() => resolve({kind: 'pending'}), ms)),
]);

test('only the two prediction modes and bounded UTF-8 history are accepted', () => {
  for (const input of [null, [], {}, {mode: 'run'}, {mode: 'historical_replay', origin: '../predictor.py'}, {mode: 'uploaded_history', history_csv: 4}]) {
    assert.throws(() => validateRequest(input));
  }
  assert.throws(() => validateRequest({mode: 'uploaded_history', history_csv: '中'.repeat(700000)}));
  assert.deepEqual(validateRequest({mode: 'historical_replay', python_path: 'evil.exe', output_path: '../outside', args: ['--exec']}), {mode: 'historical_replay'});
  assert.deepEqual(validateRequest({mode: 'uploaded_history', origin: '2026-01-01T00:00:00+08:00', history_csv: 'station_id,PM2.5\nS01,18'}), {
    mode: 'uploaded_history', origin: '2026-01-01T00:00:00+08:00', history_csv: 'station_id,PM2.5\nS01,18',
  });
});

test('spawns a fixed script without a shell; sends only validated JSON on stdin', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('predict', {mode: 'uploaded_history', history_csv: 'a,b\n1,2', path: '../injection'});
  const child = await f.spawned();
  const [executable, args, options] = f.calls[0];
  assert.equal(executable, process.execPath);
  assert.deepEqual(args, ['-B', path.join(f.root, 'predictor.py'), '--predict']);
  assert.equal(options.shell, false);
  assert.equal(options.windowsHide, true);
  assert.equal(options.cwd, f.root);
  assert.equal(options.env.PYTHONUTF8, '1');
  assert.equal(options.env.PYTHONIOENCODING, 'utf-8');
  assert.deepEqual(JSON.parse(child.input), {mode: 'uploaded_history', history_csv: 'a,b\n1,2'});
  child.result({ok: true});
  assert.deepEqual(await task, {ok: true});
});

test('status uses the fixed status operation and does not forward renderer input', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('status', {path: 'ignored'});
  const child = await f.spawned();
  assert.equal(f.calls[0][1].at(-1), '--status');
  assert.equal(child.input, '');
  child.result({ready: true});
  assert.deepEqual(await task, {ready: true});
  await assert.rejects(f.runner.execute('arbitrary-command'), /操作无效/);
  assert.equal(f.children.length, 1);
});

test('concurrent starts are rejected while the first request is still preparing', async t => {
  const f = await fixture(t);
  const first = f.runner.execute('predict', {mode: 'historical_replay'});
  const second = f.runner.execute('status');
  const observed = second.then(() => ({resolved: true}), error => ({error}));
  await f.spawned();
  // Give the second configuration read a chance to finish before checking.
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(f.children.length, 1, 'only one Python child may be created');
  f.children[0].result({ok: true});
  assert.deepEqual(await first, {ok: true});
  const result = await observed;
  assert.match(result.error?.message || '', /正在运行|当前任务|忙/);
});

test('valid Chinese JSON survives a UTF-8 character split across stdout chunks', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('status');
  const child = await f.spawned();
  const payload = {message: '长沙天心区预测完成', pollutant: 'PM2.5', unit: 'µg/m³'};
  const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
  for (let i = 0; i < bytes.length; i += 2) child.stdout.write(bytes.subarray(i, i + 2));
  child.emit('close', 0, null);
  assert.deepEqual(await task, payload);
});

test('null, arrays and primitive JSON responses reject without trapping the controller', async t => {
  for (const value of [null, [], [1], false, 42, 'forecast']) {
    const f = await fixture(t);
    const task = f.runner.execute('status');
    const observed = task.catch(error => error);
    const child = await f.spawned();
    assert.doesNotThrow(() => child.result(value), `response ${JSON.stringify(value)} must not throw from close`);
    assert.match((await observed).message, /有效.*对象|对象.*结果/);
    assert.equal(f.runner.cancel(), false, 'invalid response must release the active task');
    const waitingChild = f.nextSpawned();
    const retry = f.runner.execute('status');
    const spawnResult = await bounded(waitingChild);
    assert.equal(spawnResult.kind, 'resolved', 'controller must accept a retry after invalid JSON');
    spawnResult.value.result({ready: true});
    assert.deepEqual(await retry, {ready: true});
  }
});

test('cancellation before configuration finishes prevents Python spawn and allows retry', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('predict', {mode: 'historical_replay'});
  const observed = task.catch(error => error);
  assert.equal(f.children.length, 0, 'the request is still preparing before its first await resumes');
  assert.equal(f.runner.cancel(), true);
  assert.match((await observed).message, /取消/);
  assert.equal(f.children.length, 0, 'a cancelled preparing request must never create a child');
  assert.equal(f.runner.cancel(), false);
  const retry = f.runner.execute('status');
  const child = await f.spawned();
  child.result({ready: true});
  assert.deepEqual(await retry, {ready: true});
  assert.equal(f.children.length, 1);
});

test('cancel rejects a task even if a success result races with process close', async t => {
  const f = await fixture(t, {child: {closeOnKill: false}});
  const task = f.runner.execute('predict', {mode: 'historical_replay'});
  const observed = task.then(() => ({resolved: true}), error => ({error}));
  const child = await f.spawned();
  assert.equal(f.runner.cancel(), true);
  assert.equal(child.kills, 1);
  child.result({forecast: [1, 2, 3]});
  const result = await observed;
  assert.match(result.error?.message || '', /取消/);
  assert.equal(f.runner.cancel(), false);
});

test('a timed out child rejects and releases the task; later status may run', async t => {
  const f = await fixture(t, {timeoutMs: 20});
  const task = f.runner.execute('predict', {mode: 'historical_replay'});
  const observed = task.catch(error => error);
  const child = await f.spawned();
  const error = await observed;
  assert.match(error.message, /超时/);
  assert.equal(child.kills, 1);
  const next = f.runner.execute('status');
  await new Promise(resolve => setTimeout(resolve, 10));
  f.children.at(-1).result({ready: true});
  assert.deepEqual(await next, {ready: true});
});

test('a failed kill cannot leave a timeout request pending indefinitely', async t => {
  const f = await fixture(t, {timeoutMs: 20, child: {closeOnKill: false}, controller: {killGraceMs: 20}});
  const task = f.runner.execute('status');
  const child = await f.spawned();
  const result = await bounded(task);
  assert.equal(result.kind, 'rejected', 'timeout must settle even if child emits no close');
  assert.match(result.error.message, /超时/);
  assert.ok(child.kills >= 1);
});

test('cancel still rejects cleanly when the process kill method throws', async t => {
  const f = await fixture(t, {child: {throwOnKill: true}});
  const task = f.runner.execute('predict', {mode: 'historical_replay'});
  const observed = task.catch(error => error);
  const child = await f.spawned();
  assert.doesNotThrow(() => assert.equal(f.runner.cancel(), true));
  assert.match((await observed).message, /取消/);
  assert.equal(child.kills, 1);
  assert.equal(f.runner.cancel(), false);
});

test('oversized stdout is stopped instead of parsing an unbounded result', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('status');
  const observed = task.catch(error => error);
  const child = await f.spawned();
  child.stdout.write(Buffer.alloc(8 * 1024 * 1024 + 1, 120));
  assert.match((await observed).message, /大小限制|过大|超出/);
  assert.equal(child.kills, 1);
});

test('spawn errors are contextual; invalid protocol does not leak stderr into the UI', async t => {
  const f = await fixture(t);
  const task = f.runner.execute('status');
  const observed = task.catch(error => error);
  const child = await f.spawned();
  child.emit('error', new Error('spawn C:\\Users\\PRIVATE_FIXTURE\\private-python.exe ENOENT'));
  const error = await observed;
  // A configured Python path is local user configuration; it may be included
  // in a launch error. Process stderr can contain CSV data and tracebacks and
  // must never be copied into a generic protocol failure.
  assert.match(error.message, /无法运行本地 Python/);

  const retry = f.runner.execute('status');
  const retryObserved = retry.catch(failure => failure);
  await new Promise(resolve => setTimeout(resolve, 10));
  const second = f.children.at(-1);
  second.stderr.write('Traceback (most recent call last):\n File "C:\\Users\\PRIVATE_FIXTURE\\predictor.py", line 100\nsecret diagnostic');
  second.stdout.write('not JSON');
  second.emit('close', 1, null);
  assert.doesNotMatch((await retryObserved).message, /PRIVATE_FIXTURE|Traceback|secret diagnostic/);
});
