const {spawn} = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

function validateRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('预测任务格式无效。');
  if (!['historical_replay', 'uploaded_history'].includes(input.mode)) throw new Error('请选择历史回测或上传历史数据。');
  const output = {mode: input.mode};
  if (input.origin !== undefined && input.origin !== '') {
    if (typeof input.origin !== 'string' || input.origin.length > 64 || !Number.isFinite(Date.parse(input.origin))) throw new Error('起报时间格式无效。');
    output.origin = input.origin;
  }
  if (input.mode === 'uploaded_history') {
    if (typeof input.history_csv !== 'string' || Buffer.byteLength(input.history_csv, 'utf8') > 2 * 1024 * 1024) throw new Error('历史 CSV 文件应小于 2 MB。');
    output.history_csv = input.history_csv;
  }
  return output;
}

class PredictionProcess {
  constructor(root, {spawnProcess = spawn, timeoutMs = 120000} = {}) {
    this.root = root; this.spawnProcess = spawnProcess; this.timeoutMs = timeoutMs; this.child = null; this.busy = false; this.cancelActive = null; this.cancelRequested = false;
  }
  async execute(operation, input) {
    if (this.busy) throw new Error('模型正在运行，请等待当前任务结束。');
    if (!['status', 'predict'].includes(operation)) throw new Error('模型操作无效。');
    const request = operation === 'predict' ? validateRequest(input) : null;
    this.busy = true; this.cancelRequested = false;
    try { return await this.run(operation, request); } finally {this.busy = false;}
  }
  async run(operation, request) {
    let config;
    try { config = JSON.parse(await fs.readFile(path.join(this.root, 'config.json'), 'utf8')); }
    catch { throw new Error('无法读取 model_runtime/config.json，请检查配置文件是否完整。'); }
    const executable = config.python_path;
    if (typeof executable !== 'string' || !path.isAbsolute(executable)) throw new Error('请在 model_runtime/config.json 中配置本机 Python 完整路径。');
    try { await fs.access(executable); } catch { throw new Error('找不到配置的 Python。请修改 model_runtime/config.json 的 python_path。'); }
    if(this.cancelRequested)throw new Error('预测已取消。');
    return new Promise((resolve, reject) => {
      let output = '', diagnostic = '', settled = false, failure = null;
      const child = this.spawnProcess(executable, ['-B', path.join(this.root, 'predictor.py'), `--${operation}`], {
        cwd: this.root, shell: false, windowsHide: true,
        env: {...process.env, PYTHONDONTWRITEBYTECODE:'1', PYTHONIOENCODING:'utf-8', PYTHONUTF8:'1'},
        stdio:['pipe','pipe','pipe'],
      });
      this.child = child;
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      const complete = (error, result) => {
        if (settled) return; settled = true; clearTimeout(timer);
        if (this.child === child) { this.child = null; this.cancelActive = null; }
        error ? reject(error) : resolve(result);
      };
      const stop = message => {failure = new Error(message); try {child.kill();} catch {} complete(failure); };
      this.cancelActive = () => stop('预测已取消。');
      const timer = setTimeout(() => stop('本地推理超时，请检查环境与输入后重试。'), this.timeoutMs);
      child.on('error', error => complete(new Error(`无法运行本地 Python：${error.message}`)));
      child.stdout.on('data', chunk => {
        output += chunk.toString('utf8');
        if (Buffer.byteLength(output) > 8 * 1024 * 1024) stop('模型输出超出大小限制。');
      });
      child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk.toString('utf8')).slice(-16000); });
      child.on('close', code => {
        if (failure) return complete(failure);
        let result;
        try { result = JSON.parse(output); } catch { return complete(new Error(code === null ? '预测已取消。' : '模型没有返回有效结果，请检查 Python 环境和模型配置。')); }
        if(!result || typeof result !== 'object' || Array.isArray(result))return complete(new Error('模型没有返回有效的对象结果。'));
        if (code !== 0 || result.error) return complete(new Error(typeof result.error === 'string' ? result.error : result.error?.message || '模型运行失败，请检查配置和输入。'));
        complete(null, result);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(request ? JSON.stringify(request) : '');
    });
  }
  cancel() { if (!this.busy) return false; this.cancelRequested=true; this.cancelActive?.(); return true; }
}
module.exports = {PredictionProcess, validateRequest};
