// Single-threaded Stockfish Web Worker controller (loads from CDN)
window.StockfishEngine = (() => {
  const STOCKFISH_CDN = "https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js";

  class Engine {
    constructor() {
      this.worker = null;
      this.ready = false;
      this.listeners = new Set();
      this.currentAbort = null;
    }

    async init() {
      if (this.ready && this.worker) return;

      // Try Blob importScripts worker first (fast, avoids cross-origin Worker error)
      try {
        const blobCode = `importScripts("${STOCKFISH_CDN}");`;
        const blobUrl = URL.createObjectURL(new Blob([blobCode], { type: "application/javascript" }));
        this.worker = new Worker(blobUrl);
        await this._waitForReady();
        return;
      } catch (err) {
        this.terminate();
      }

      // Fallback: fetch the script text and run inside a same-origin Blob worker
      const res = await fetch(STOCKFISH_CDN);
      if (!res.ok) throw new Error(`Failed to download Stockfish (${res.status}).`);
      const source = await res.text();
      const blobUrl = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
      this.worker = new Worker(blobUrl);
      await this._waitForReady();
    }

    _waitForReady() {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Stockfish took too long to initialize. Check your internet connection."));
        }, 20000);

        const onMsg = (e) => {
          const line = String(e.data || "");
          for (const fn of this.listeners) fn(line);
          if (line.includes("uciok")) {
            this.worker.postMessage("setoption name Hash value 32");
            this.worker.postMessage("setoption name MultiPV value 2");
            this.worker.postMessage("isready");
          } else if (line.includes("readyok") && !this.ready) {
            clearTimeout(timer);
            this.ready = true;
            resolve();
          }
        };

        this.worker.onmessage = onMsg;
        this.worker.onerror = (err) => {
          clearTimeout(timer);
          reject(new Error(err.message || "Stockfish worker failed to start."));
        };

        this.worker.postMessage("uci");
      });
    }

    stopCurrent() {
      if (this.worker) {
        this.worker.postMessage("stop");
      }
      if (this.currentAbort) {
        const abort = this.currentAbort;
        this.currentAbort = null;
        abort();
      }
    }

    terminate() {
      this.stopCurrent();
      if (this.worker) {
        this.worker.terminate();
        this.worker = null;
      }
      this.ready = false;
      this.listeners.clear();
    }

    /**
     * Analyze a single FEN position at the given depth using MultiPV 2.
     * Returns evals normalized to WHITE's perspective.
     */
    analyzePosition(fen, depth, maxMoveTimeMs = 1800) {
      if (!this.worker || !this.ready) {
        return Promise.reject(new Error("Stockfish is not initialized."));
      }

      const sideToMove = fen.split(" ")[1] === "b" ? "b" : "w";
      const sign = sideToMove === "w" ? 1 : -1;

      return new Promise((resolve, reject) => {
        const pvData = {};
        let bestMove = null;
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
            bestMove = bmMatch && bmMatch[1] !== "(none)" ? bmMatch[1] : null;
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

  return { Engine };
})();
