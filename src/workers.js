// Small worker pool. Worker source is inlined at build time.
export function createPool(source, count) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const workers = [], pending = new Map(); let nextId = 1, onProgress = () => {};
  const queue = [];
  function make() {
    const w = new Worker(url); w.busy = 0;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') return onProgress(m.text, m.p);
      if (m.type === 'world') { w.worldDone(m.world); return; }
      const job = pending.get(m.id); pending.delete(m.id); w.busy--;
      if (job) { if (m.type === 'error') { console.error(m.message); job.reject(new Error(m.message)); } else job.resolve(m.r); }
      else if (m.type === 'error') console.error(m.message);
      pump();
    };
    w.onerror = (e) => console.error('Worker error: ' + e.message);
    return w;
  }
  for (let i = 0; i < count; i++) workers.push(make());
  function pump() {
    while (queue.length) {
      const w = workers.reduce((a, b) => a.busy <= b.busy ? a : b);
      if (w.busy >= 2) return;
      queue.sort((a, b) => a.pri - b.pri);
      const job = queue.shift();
      if (job.cancelled && job.cancelled()) { job.resolve(null); continue; }
      const id = nextId++; pending.set(id, job); w.busy++; w.postMessage({ ...job.msg, id });
    }
  }
  return {
    generate(seed, progress) { onProgress = progress; return new Promise((res, rej) => { workers[0].worldDone = res; workers[0].addEventListener('error', rej); workers[0].postMessage({ type: 'generate', seed }); }); },
    share(world) { for (let i = 1; i < workers.length; i++) workers[i].postMessage({ type: 'init', world }); },
    run(msg, pri = 0, cancelled) { return new Promise((resolve, reject) => { queue.push({ msg, pri, cancelled, resolve, reject }); pump(); }); },
    get backlog() { return queue.length + pending.size; },
    dispose() { for (const w of workers) w.terminate(); queue.length = 0; pending.clear(); },
  };
}
