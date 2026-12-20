// Parallel multi-core Stockfish Web Worker Pool (loads single-threaded stockfish.js from CDN once)
window.StockfishEngine = (() => {
  const STOCKFISH_CDN = "https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js";

  class SingleWorker {
    constructor(blobUrl) {
      this.worker = new Worker(blobUrl);
      this.ready = false;
      this.listeners = new Set();
      this.currentAbort = null;
      this._initPromise = this._waitForReady();
    }

    _waitForReady() {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Stockfish worker took too long to initialize."));
        }, 25000);

        this.worker.onmessage = (e) => {
          const line = String(e.data || "");
          for (const fn of this.listeners) fn(line);
          if (line.includes("uciok")) {
            this.worker.postMessage("setoption name Hash value 16");
            this.worker.postMessage("setoption name MultiPV value 2");
            this.worker.postMessage("isready");
          } else if (line.includes("readyok") && !this.ready) {
            clearTimeout(timer);
            this.ready = true;
            resolve();
          }
        };

        this.worker.onerror = (err) => {
          clearTimeout(timer);
          reject(new Error(err.message || "Stockfish worker failed to start."));
        };

        this.worker.postMessage("uci");
      });
    }

    whenReady() {
      return this._initPromise;
    }

    stopCurrent() {
      this.worker.postMessage("stop");
      if (this.currentAbort) {
        const abort = this.currentAbort;
        this.currentAbort = null;
        abort();
      }
    }

    terminate() {
      this.stopCurrent();
      this.worker.terminate();
      this.ready = false;
      this.listeners.clear();
    }

    analyzePosition(fen, depth, maxMoveTimeMs = 1200) {
      const sideToMove = fen.split(" ")[1] === "b" ? "b" : "w";
      const sign = sideToMove === "w" ? 1 : -1;

      return new Promise((resolve, reject) => {
        const pvData = {};
        let settled = false;

        const cleanup = () => {
          this.listeners.delete(onLine);
          if (this.currentAbort === abortFn) this.currentAbort = null;
        };

        const abortFn = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error("Analysis cancelled"));
        };

        this.currentAbort = abortFn;

        const onLine = (line) => {
          if (settled) return;

          if (line.startsWith("info ") && line.includes(" score ")) {
            const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
            const mpv = mpvMatch ? Number(mpvMatch[1]) : 1;

            const depthMatch = line.match(/\bdepth\s+(\d+)/);
            const lineDepth = depthMatch ? Number(depthMatch[1]) : 0;

            const mateMatch = line.match(/\bscore mate\s+(-?\d+)/);
            const cpMatch = line.match(/\bscore cp\s+(-?\d+)/);
            const pvMatch = line.match(/\bpv\s+(.+)$/);

            let evalWhite = null;
            if (mateMatch) {
              evalWhite = { type: "mate", value: Number(mateMatch[1]) * sign };
            } else if (cpMatch) {
              evalWhite = { type: "cp", value: Number(cpMatch[1]) * sign };
            }

            if (evalWhite) {
              const prev = pvData[mpv];
              if (!prev || lineDepth >= prev.depth) {
                pvData[mpv] = {
                  depth: lineDepth,
                  eval: evalWhite,
                  pv: pvMatch ? pvMatch[1].trim().split(/\s+/) : []
                };
              }
            }
          } else if (line.startsWith("bestmove ")) {
            settled = true;
            const bmMatch = line.match(/^bestmove\s+(\S+)/);
            const bestMove = bmMatch && bmMatch[1] !== "(none)" ? bmMatch[1] : null;
            cleanup();

            const pv1 = pvData[1] ? pvData[1].eval : { type: "cp", value: 0 };
            const pv2 = pvData[2] ? pvData[2].eval : null;

            resolve({
              bestMove: bestMove || (pvData[1]?.pv?.[0] || null),
              eval: pv1,
              secondEval: pv2,
              pv: pvData[1]?.pv || []
            });
          }
        };

        this.listeners.add(onLine);
        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go depth ${depth} movetime ${maxMoveTimeMs}`);
      });
    }
  }

  class EnginePool {
    constructor() {
      this.blobUrl = null;
      this.workers = [];
      this.ready = false;
      const cores = navigator.hardwareConcurrency || 4;
      this.maxPoolSize = Math.max(1, Math.min(cores, 8));
    }

    get poolSize() {
      return this.workers.length || this.maxPoolSize;
    }

    async _ensureBlobUrl() {
      if (this.blobUrl) return this.blobUrl;

      // Download once and cache in memory as a same-origin Blob URL for all workers
      try {
        const res = await fetch(STOCKFISH_CDN);
        if (res.ok) {
          const source = await res.text();
          this.blobUrl = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
          return this.blobUrl;
        }
      } catch {
        // Fallback to importScripts blob wrapper below
      }

      const blobCode = `importScripts("${STOCKFISH_CDN}");`;
      this.blobUrl = URL.createObjectURL(new Blob([blobCode], { type: "application/javascript" }));
      return this.blobUrl;
    }

    async init(desiredWorkers) {
      const target = Math.max(1, Math.min(desiredWorkers || this.maxPoolSize, this.maxPoolSize));
      if (this.ready && this.workers.length >= target) return;

      const blobUrl = await this._ensureBlobUrl();
      while (this.workers.length < target) {
        this.workers.push(new SingleWorker(blobUrl));
      }
      await Promise.all(this.workers.map((w) => w.whenReady()));
      this.ready = true;
    }

    stopCurrent() {
      for (const w of this.workers) {
        w.stopCurrent();
      }
    }

    terminate() {
      for (const w of this.workers) {
        w.terminate();
      }
      this.workers = [];
      this.ready = false;
    }

    /**
     * Analyze a list of tasks [{ index, fen }] in parallel across all workers.
     * Calls onResult(index, result) as soon as each position finishes.
     */
    async analyzeBatch(tasks, depth, maxMoveTimeMs, { onResult, isCancelled } = {}) {
      if (tasks.length === 0) return;

      const activeWorkers = this.workers.slice(0, Math.min(this.workers.length, tasks.length));
      let nextIdx = 0;

      const runWorker = async (worker) => {
        while (nextIdx < tasks.length) {
          if (isCancelled && isCancelled()) break;
          const task = tasks[nextIdx++];
          try {
            const result = await worker.analyzePosition(task.fen, depth, maxMoveTimeMs);
            if (isCancelled && isCancelled()) break;
            if (onResult) onResult(task.index, result);
          } catch (err) {
            if (isCancelled && isCancelled()) break;
            if (err.message === "Analysis cancelled") break;
            throw err;
          }
        }
      };

      await Promise.all(activeWorkers.map((w) => runWorker(w)));
    }
  }

  return { Engine: EnginePool };
})();
