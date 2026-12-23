(() => {
  const SAMPLE_PGN = `[Event "Opera Game"]
[Site "Paris"]
[Date "1858"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

  const STANDARD_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const RATING_ORDER = ["brilliant", "great", "book", "best", "excellent", "good", "ok", "mistake", "miss", "blunder"];
  const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

  // State
  const state = {
    startFen: new Chess().fen(),
    positions: [], // [{ fen, move: verbose|null, san, ply, analysis: null | {...} }]
    posAnalyses: [], // Stockfish raw eval per position index (0..N)
    currentPly: 0,
    prevPly: 0,
    animateMove: null, // [{ from, to }] when stepping 1 move forward/backward
    flipped: false,
    analyzing: false,
    cancelRequested: false,
    headers: { White: "White", Black: "Black" },
    loadedSignature: "",
    engine: new StockfishEngine.Engine(),

    // Click-to-move exploration ("what-if" variation stack)
    selectedSquare: null,
    legalMovesForSelected: [],
    explore: null, // { basePly, steps: [{ fen, move, san, beforeFen, beforeResult, afterResult, analysis, evaluating }], index }
    exploreRequestId: 0,

    // Right-click snapping arrows & highlights (stored by algebraic square)
    userArrows: [], // [{ from, to }]
    userHighlights: new Set(),
    rightDownSquare: null
  };

  // DOM Elements
  const el = {
    body: document.body,
    pgnInput: document.getElementById("pgnInput"),
    fenInput: document.getElementById("fenInput"),
    sampleGameBtn: document.getElementById("sampleGameBtn"),
    loadGameBtn: document.getElementById("loadGameBtn"),
    analyzeBtn: document.getElementById("analyzeBtn"),
    cancelBtn: document.getElementById("cancelBtn"),
    depthSelect: document.getElementById("depthSelect"),
    statusText: document.getElementById("statusText"),
    progressWrap: document.getElementById("progressWrap"),
    progressBar: document.getElementById("progressBar"),
    errorBox: document.getElementById("errorBox"),

    summaryCard: document.getElementById("summaryCard"),
    whiteAccuracy: document.getElementById("whiteAccuracy"),
    blackAccuracy: document.getElementById("blackAccuracy"),
    whiteGameRating: document.getElementById("whiteGameRating"),
    blackGameRating: document.getElementById("blackGameRating"),
    breakdownBody: document.getElementById("breakdownBody"),

    topPlayerDot: document.getElementById("topPlayerDot"),
    topPlayerName: document.getElementById("topPlayerName"),
    topPlayerMeta: document.getElementById("topPlayerMeta"),
    bottomPlayerDot: document.getElementById("bottomPlayerDot"),
    bottomPlayerName: document.getElementById("bottomPlayerName"),
    bottomPlayerMeta: document.getElementById("bottomPlayerMeta"),

    evalFillWhite: document.getElementById("evalFillWhite"),
    evalLabelTop: document.getElementById("evalLabelTop"),
    evalLabelBottom: document.getElementById("evalLabelBottom"),

    board: document.getElementById("board"),
    arrowGroup: document.getElementById("arrowGroup"),
    userArrowGroup: document.getElementById("userArrowGroup"),
    badgeLayer: document.getElementById("badgeLayer"),

    firstBtn: document.getElementById("firstBtn"),
    prevBtn: document.getElementById("prevBtn"),
    nextBtn: document.getElementById("nextBtn"),
    lastBtn: document.getElementById("lastBtn"),
    flipBtn: document.getElementById("flipBtn"),

    moveCounter: document.getElementById("moveCounter"),
    moveCardBadge: document.getElementById("moveCardBadge"),
    moveCardTitle: document.getElementById("moveCardTitle"),
    moveCardEval: document.getElementById("moveCardEval"),
    moveCardDetail: document.getElementById("moveCardDetail"),
    exploreBar: document.getElementById("exploreBar"),
    exploreLabel: document.getElementById("exploreLabel"),
    returnGameBtn: document.getElementById("returnGameBtn"),

    evalGraph: document.getElementById("evalGraph"),
    graphAreaWhite: document.getElementById("graphAreaWhite"),
    graphLine: document.getElementById("graphLine"),
    graphDots: document.getElementById("graphDots"),
    graphCursor: document.getElementById("graphCursor"),

    moveListBody: document.getElementById("moveListBody"),

    soundToggleBtn: document.getElementById("soundToggleBtn"),
    soundIcon: document.getElementById("soundIcon"),
    themeBtns: Array.from(document.querySelectorAll(".theme-btn"))
  };

  // --- Utilities ---
  function showError(msg) {
    if (!msg) {
      el.errorBox.classList.add("hidden");
      el.errorBox.textContent = "";
      return;
    }
    el.errorBox.textContent = msg;
    el.errorBox.classList.remove("hidden");
  }

  function setStatus(html) {
    el.statusText.innerHTML = html;
  }

  function setProgress(pct, visible = true) {
    el.progressWrap.classList.toggle("hidden", !visible);
    el.progressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }

  function extractHeaders(raw) {
    const headers = { White: "White", Black: "Black" };
    const re = /^\[(\w+)\s+"([^"]*)"\]/gm;
    let m;
    while ((m = re.exec(raw)) !== null) {
      headers[m[1]] = m[2];
    }
    return headers;
  }

  function stripPgnNoise(raw) {
    let text = raw.replace(/^\[.*\]\s*$/gm, " ");
    // Strip brace comments
    text = text.replace(/\{[^}]*\}/g, " ");
    // Strip semicolon comments
    text = text.replace(/;[^\n]*/g, " ");
    // Strip nested variations (...)
    let prev;
    do {
      prev = text;
      text = text.replace(/\([^()]*\)/g, " ");
    } while (text !== prev);
    // Strip NAGs ($1, $2...) and glyphs
    text = text.replace(/\$\d+/g, " ");
    // Strip move numbers like "1.", "12...", "1."
    text = text.replace(/\b\d+\.+/g, " ");
    // Strip results
    text = text.replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, " ");
    return text.trim().split(/\s+/).filter(Boolean);
  }

  function parseGameInput(rawText, customFen) {
    const trimmed = (rawText || "").trim();
    if (!trimmed) {
      throw new Error("Please paste a PGN or move list first.");
    }

    const headers = extractHeaders(trimmed);
    const fenToUse = (customFen || "").trim() || headers.FEN || "";

    let chess;
    if (fenToUse) {
      chess = new Chess();
      const valid = chess.validate_fen(fenToUse);
      if (!valid.valid) {
        throw new Error(`Invalid FEN: ${valid.error}`);
      }
      chess.load(fenToUse);
    } else {
      chess = new Chess();
    }

    const startFen = chess.fen();
    const tokens = stripPgnNoise(trimmed);
    if (tokens.length === 0) {
      throw new Error("No moves found. Paste a PGN or moves like: 1. e4 e5 2. Nf3 Nc6");
    }

    const positions = [{
      ply: 0,
      fen: startFen,
      move: null,
      san: null,
      analysis: null
    }];

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i].replace(/[!?]+$/g, ""); // Allow annotated SAN like e4!
      const move = chess.move(token, { sloppy: true });
      if (!move) {
        throw new Error(`Could not parse move #${i + 1} ("${tokens[i]}"). Check the move notation or starting FEN.`);
      }
      positions.push({
        ply: positions.length,
        fen: chess.fen(),
        move,
        san: move.san,
        analysis: null
      });
    }

    return { startFen, positions, headers };
  }

  function uciToSan(fen, uci) {
    if (!uci || uci.length < 4) return null;
    try {
      const c = new Chess(fen);
      const res = c.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length >= 5 ? uci[4] : undefined
      });
      return res ? res.san : uci;
    } catch {
      return uci;
    }
  }

  function squareToCoords(sq) {
    const fileIdx = FILES.indexOf(sq[0]);
    const rankNum = Number(sq[1]);
    if (state.flipped) {
      return { col: 7 - fileIdx, row: rankNum - 1 };
    }
    return { col: fileIdx, row: 8 - rankNum };
  }

  function findKingSquare(chess, color) {
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === "k" && piece.color === color) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }

  // --- Rendering ---
  function renderPlayers() {
    if (state.flipped) {
      el.topPlayerDot.className = "player-dot white";
      el.topPlayerName.textContent = state.headers.White || "White";
      el.bottomPlayerDot.className = "player-dot black";
      el.bottomPlayerName.textContent = state.headers.Black || "Black";
    } else {
      el.topPlayerDot.className = "player-dot black";
      el.topPlayerName.textContent = state.headers.Black || "Black";
      el.bottomPlayerDot.className = "player-dot white";
      el.bottomPlayerName.textContent = state.headers.White || "White";
    }

    const whiteAcc = computeSideAccuracy("w");
    const blackAcc = computeSideAccuracy("b");
    const wText = whiteAcc !== null ? `Accuracy: ${whiteAcc.toFixed(1)}%` : "";
    const bText = blackAcc !== null ? `Accuracy: ${blackAcc.toFixed(1)}%` : "";

    el.topPlayerMeta.textContent = state.flipped ? wText : bText;
    el.bottomPlayerMeta.textContent = state.flipped ? bText : wText;
  }

  function getCurrentExploreStep() {
    if (!state.explore || state.explore.index < 0) return null;
    return state.explore.steps[state.explore.index] || null;
  }

  function getActivePosition() {
    const exStep = getCurrentExploreStep();
    if (exStep) return exStep;
    return state.positions[state.currentPly] || {
      ply: 0,
      fen: state.startFen,
      move: null,
      san: null,
      analysis: null
    };
  }

  function renderBoard() {
    const pos = getActivePosition();
    const chess = new Chess(pos.fen);
    const boardArr = chess.board();
    const lastMove = pos.move;
    const inCheckSq = chess.in_check() ? findKingSquare(chess, chess.turn()) : null;
    const legalTargets = new Map();
    for (const lm of state.legalMovesForSelected) {
      legalTargets.set(lm.to, Boolean(lm.captured) || lm.flags.includes("e"));
    }

    el.board.innerHTML = "";
    const frag = document.createDocumentFragment();

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const fileIdx = state.flipped ? 7 - col : col;
        const rankIdx = state.flipped ? row : 7 - row; // 0 = rank 1, 7 = rank 8
        const boardRow = 7 - rankIdx; // chess.board() index 0 = rank 8
        const sqName = `${FILES[fileIdx]}${rankIdx + 1}`;
        const isLight = (fileIdx + rankIdx) % 2 === 1;

        const sqDiv = document.createElement("div");
        sqDiv.className = `square ${isLight ? "light" : "dark"}`;
        sqDiv.dataset.square = sqName;

        if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) {
          sqDiv.classList.add("last-move");
        }
        if (state.selectedSquare === sqName) {
          sqDiv.classList.add("selected");
        }
        if (state.userHighlights.has(sqName)) {
          sqDiv.classList.add("user-highlight");
        }
        if (inCheckSq === sqName) {
          sqDiv.classList.add("in-check");
        }

        const piece = boardArr[boardRow][fileIdx];
        if (piece) {
          const key = `${piece.color}${piece.type.toUpperCase()}`;
          if (window.CHESS_PIECES[key]) {
            sqDiv.innerHTML = window.CHESS_PIECES[key];
          }
        }

        // Legal destination dots / capture rings
        if (legalTargets.has(sqName)) {
          const marker = document.createElement("span");
          marker.className = legalTargets.get(sqName) ? "legal-ring" : "legal-dot";
          sqDiv.appendChild(marker);
        }

        // Coordinates along left and bottom edges
        if (col === 0) {
          const rCoord = document.createElement("span");
          rCoord.className = "coord coord-rank";
          rCoord.textContent = String(rankIdx + 1);
          sqDiv.appendChild(rCoord);
        }
        if (row === 7) {
          const fCoord = document.createElement("span");
          fCoord.className = "coord coord-file";
          fCoord.textContent = FILES[fileIdx];
          sqDiv.appendChild(fCoord);
        }

        frag.appendChild(sqDiv);
      }
    }

    el.board.appendChild(frag);
    renderArrowAndBadge(pos);

    // Smooth piece glide animation (no teleporting on single-move steps)
    if (state.animateMove && state.animateMove.length > 0) {
      const pairs = state.animateMove;
      state.animateMove = null;
      const sqEls = new Map();
      el.board.querySelectorAll(".square[data-square]").forEach((sq) => {
        sqEls.set(sq.dataset.square, sq);
      });

      const animatedSvgs = [];
      for (const { from, to } of pairs) {
        const fromEl = sqEls.get(from);
        const toEl = sqEls.get(to);
        const pieceEl = toEl ? toEl.querySelector(".piece-svg") : null;
        if (!fromEl || !toEl || !pieceEl) continue;

        const r1 = fromEl.getBoundingClientRect();
        const r2 = toEl.getBoundingClientRect();
        const dx = r1.left - r2.left;
        const dy = r1.top - r2.top;
        if (dx === 0 && dy === 0) continue;

        pieceEl.style.transition = "none";
        pieceEl.style.transform = `translate(${dx}px, ${dy}px)`;
        pieceEl.classList.add("piece-animating");
        animatedSvgs.push(pieceEl);
      }

      if (animatedSvgs.length > 0) {
        // Force reflow so starting transform is committed before animating to (0, 0)
        void el.board.offsetWidth;
        requestAnimationFrame(() => {
          for (const pieceEl of animatedSvgs) {
            pieceEl.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
            pieceEl.style.transform = "translate(0px, 0px)";
          }
        });
      }
    }
  }

  function drawBoardArrow(group, from, to, color, markerId, width = 16) {
    const a = squareToCoords(from);
    const b = squareToCoords(to);
    const x1 = (a.col + 0.5) * 100;
    const y1 = (a.row + 0.5) * 100;
    const x2 = (b.col + 0.5) * 100;
    const y2 = (b.row + 0.5) * 100;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const endX = x2 - (dx / len) * 18;
    const endY = y2 - (dy / len) * 18;

    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", endX);
    line.setAttribute("y2", endY);
    line.setAttribute("stroke", color);
    line.setAttribute("stroke-width", String(width));
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("marker-end", `url(#${markerId})`);
    group.appendChild(line);
  }

  function renderUserArrows() {
    el.userArrowGroup.innerHTML = "";
    for (const arrow of state.userArrows) {
      drawBoardArrow(el.userArrowGroup, arrow.from, arrow.to, "rgba(245, 158, 11, 0.88)", "userArrowHead", 15);
    }
  }

  function renderArrowAndBadge(pos) {
    el.arrowGroup.innerHTML = "";
    el.badgeLayer.innerHTML = "";
    renderUserArrows();

    if (!pos || !pos.move || !pos.analysis) return;

    const { meta, bestMoveUci, isBestMove, rating } = pos.analysis;

    // On-board rating badge on destination square
    if (meta) {
      const { col, row } = squareToCoords(pos.move.to);
      const badge = document.createElement("div");
      badge.className = "board-badge";
      badge.style.background = meta.color;
      badge.style.left = `${(col + 1) * 12.5 - 3.2}%`;
      badge.style.top = `${row * 12.5 + 0.6}%`;
      badge.innerHTML = meta.iconSvg || meta.symbol;
      badge.title = `${meta.label} (${pos.san})`;
      el.badgeLayer.appendChild(badge);
    }

    // Best-move arrow overlay when the played move wasn't Stockfish's #1 choice
    if (bestMoveUci && !isBestMove && rating !== "brilliant" && rating !== "book") {
      drawBoardArrow(
        el.arrowGroup,
        bestMoveUci.slice(0, 2),
        bestMoveUci.slice(2, 4),
        "rgba(52, 211, 153, 0.88)",
        "bestArrowHead",
        16
      );
    }
  }

  function renderEvalBar() {
    const exStep = getCurrentExploreStep();
    const rawEval = exStep
      ? (exStep.afterResult?.eval || exStep.beforeResult?.eval || null)
      : (state.posAnalyses[state.currentPly]?.eval || null);
    const whitePct = MoveClassifier.evalToBarPercent(rawEval);
    const label = rawEval ? MoveClassifier.formatEvalBar(rawEval) : "0.0";
    const whiteAhead = !rawEval || MoveClassifier.evalToWhiteCp(rawEval) >= 0;

    el.evalFillWhite.style.height = `${whitePct}%`;
    el.evalLabelTop.textContent = whiteAhead ? "" : label;
    el.evalLabelBottom.textContent = whiteAhead ? label : "";
  }

  function renderMoveCard() {
    const exStep = getCurrentExploreStep();
    if (exStep) {
      el.exploreBar.classList.remove("hidden");
      const stepHtml = state.explore.steps.map((s, idx) => {
        const cls = idx === state.explore.index
          ? "explore-step current"
          : idx > state.explore.index
            ? "explore-step future"
            : "explore-step";
        return `<span class="${cls}">${s.san}</span>`;
      }).join(" ");
      el.exploreLabel.innerHTML = `Test line: ${stepHtml}`;
      el.moveCardTitle.textContent = exStep.san;
      const rawEval = exStep.afterResult?.eval || null;
      el.moveCardEval.textContent = exStep.evaluating ? "..." : (rawEval ? MoveClassifier.formatEval(rawEval) : "—");

      if (exStep.evaluating) {
        el.moveCardBadge.className = "rating-chip chip-idle";
        el.moveCardBadge.textContent = "Checking";
        el.moveCardDetail.textContent = "Stockfish is appraising your move...";
        return;
      }

      if (!exStep.analysis) {
        el.moveCardBadge.className = "rating-chip chip-idle";
        el.moveCardBadge.textContent = "Unrated";
        el.moveCardDetail.textContent = state.analyzing
          ? "Wait for main game analysis to finish to appraise test moves."
          : "No evaluation available yet for this move.";
        return;
      }

      const { meta, note, bestMoveSan, isBestMove, winLoss } = exStep.analysis;
      el.moveCardBadge.className = `rating-chip ${meta.chip}`;
      el.moveCardBadge.innerHTML = `${meta.iconSvg || ""}<span>${meta.label}</span>`;
      let detail = note;
      if (!isBestMove && bestMoveSan) {
        detail += ` Best was ${bestMoveSan}`;
        if (winLoss >= 1) detail += ` (−${winLoss.toFixed(1)}% win chance).`;
        else detail += ".";
      }
      el.moveCardDetail.textContent = detail;
      return;
    }

    el.exploreBar.classList.add("hidden");
    const pos = state.positions[state.currentPly];
    const total = Math.max(0, state.positions.length - 1);
    el.moveCounter.textContent = `Move ${state.currentPly} / ${total}`;

    const rawEval = state.posAnalyses[state.currentPly]?.eval || null;
    el.moveCardEval.textContent = rawEval ? MoveClassifier.formatEval(rawEval) : "—";

    if (!pos || pos.ply === 0) {
      el.moveCardBadge.className = "rating-chip chip-idle";
      el.moveCardBadge.textContent = "Start";
      el.moveCardTitle.textContent = "Starting Position";
      el.moveCardDetail.textContent = state.positions.length > 1
        ? (state.posAnalyses[0]
            ? "Use the arrows or move list to step through the appraisal."
            : "Click Analyze Game to run Stockfish on all moves.")
        : "Load a game and run Stockfish analysis to see move-by-move ratings.";
      return;
    }

    const moveNum = Math.ceil(pos.ply / 2);
    const prefix = pos.move.color === "w" ? `${moveNum}.` : `${moveNum}...`;
    el.moveCardTitle.textContent = `${prefix} ${pos.san}`;

    if (!pos.analysis) {
      el.moveCardBadge.className = "rating-chip chip-idle";
      el.moveCardBadge.textContent = state.analyzing ? "Pending" : "Unrated";
      el.moveCardDetail.textContent = state.analyzing
        ? "Waiting for Stockfish to finish evaluating this move..."
        : "Click Analyze Game to rate this move.";
      return;
    }

    const { meta, note, bestMoveSan, isBestMove, winLoss } = pos.analysis;
    el.moveCardBadge.className = `rating-chip ${meta.chip}`;
    el.moveCardBadge.innerHTML = `${meta.iconSvg || ""}<span>${meta.label}</span>`;

    let detail = note;
    if (!isBestMove && bestMoveSan) {
      detail += ` Best was ${bestMoveSan}`;
      if (winLoss >= 1) detail += ` (−${winLoss.toFixed(1)}% win chance).`;
      else detail += ".";
    }
    el.moveCardDetail.textContent = detail;
  }

  function renderMoveList() {
    if (state.positions.length <= 1) {
      el.moveListBody.innerHTML = `<tr><td colspan="3" class="empty-moves">No moves loaded yet.</td></tr>`;
      return;
    }

    const frag = document.createDocumentFragment();
    for (let ply = 1; ply < state.positions.length; ply += 2) {
      const tr = document.createElement("tr");
      const moveNum = Math.ceil(ply / 2);

      const tdNum = document.createElement("td");
      tdNum.className = "col-num";
      tdNum.textContent = `${moveNum}.`;
      tr.appendChild(tdNum);

      for (let offset = 0; offset < 2; offset++) {
        const pIdx = ply + offset;
        const td = document.createElement("td");
        td.className = "move-cell";

        if (pIdx < state.positions.length) {
          const pos = state.positions[pIdx];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `move-btn${state.currentPly === pIdx ? " active" : ""}`;
          btn.dataset.ply = String(pIdx);

          const sanSpan = document.createElement("span");
          sanSpan.textContent = pos.san;
          btn.appendChild(sanSpan);

          if (pos.analysis?.meta) {
            const badge = document.createElement("span");
            badge.className = `mini-badge ${pos.analysis.meta.chip}`;
            badge.innerHTML = pos.analysis.meta.iconSvg || pos.analysis.meta.symbol;
            badge.title = pos.analysis.meta.label;
            btn.appendChild(badge);
          }

          btn.addEventListener("click", () => goToPly(pIdx, true));
          td.appendChild(btn);
        }

        tr.appendChild(td);
      }

      frag.appendChild(tr);
    }

    el.moveListBody.innerHTML = "";
    el.moveListBody.appendChild(frag);

    // Keep active move visible INSIDE the move list container only (never scroll the outer page)
    const activeBtn = el.moveListBody.querySelector(".move-btn.active");
    const wrap = el.moveListBody.closest(".movelist-wrap");
    if (activeBtn && wrap) {
      const btnTop = activeBtn.offsetTop;
      const btnBottom = btnTop + activeBtn.offsetHeight;
      if (btnTop < wrap.scrollTop + 28) {
        wrap.scrollTop = Math.max(0, btnTop - 28);
      } else if (btnBottom > wrap.scrollTop + wrap.clientHeight) {
        wrap.scrollTop = btnBottom - wrap.clientHeight + 4;
      }
    }
  }

  function renderEvalGraph() {
    const W = 360;
    const H = 96;
    const maxPly = state.positions.length - 1;
    const analyzedIndices = [];
    for (let i = 0; i <= maxPly; i++) {
      if (state.posAnalyses[i]?.eval) analyzedIndices.push(i);
    }

    if (analyzedIndices.length < 2 || maxPly <= 0) {
      el.graphAreaWhite.setAttribute("d", "");
      el.graphLine.setAttribute("d", "");
      el.graphDots.innerHTML = "";
      el.graphCursor.setAttribute("visibility", "hidden");
      return;
    }

    const pts = analyzedIndices.map((idx) => {
      const x = (idx / maxPly) * W;
      const wp = MoveClassifier.evalToBarPercent(state.posAnalyses[idx].eval);
      const y = H - (wp / 100) * H;
      return { idx, x, y };
    });

    const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${H} L${pts[0].x.toFixed(1)},${H} Z`;
    el.graphLine.setAttribute("d", lineD);
    el.graphAreaWhite.setAttribute("d", areaD);

    // Highlight notable moves (brilliant, great, mistake, blunder) as dots
    el.graphDots.innerHTML = "";
    for (const p of pts) {
      const rating = state.positions[p.idx]?.analysis?.rating;
      if (rating === "brilliant" || rating === "great" || rating === "mistake" || rating === "miss" || rating === "blunder") {
        const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        dot.setAttribute("cx", p.x.toFixed(1));
        dot.setAttribute("cy", p.y.toFixed(1));
        dot.setAttribute("r", "3.2");
        dot.setAttribute("fill", MoveClassifier.RATING_META[rating].color);
        dot.setAttribute("stroke", "#181818");
        dot.setAttribute("stroke-width", "1");
        el.graphDots.appendChild(dot);
      }
    }

    const cursorX = (state.currentPly / maxPly) * W;
    el.graphCursor.setAttribute("x1", cursorX.toFixed(1));
    el.graphCursor.setAttribute("x2", cursorX.toFixed(1));
    el.graphCursor.setAttribute("visibility", "visible");
  }

  function computeSideAccuracy(color) {
    const accs = [];
    for (let i = 1; i < state.positions.length; i++) {
      const p = state.positions[i];
      if (
        p.move?.color === color &&
        p.analysis &&
        p.analysis.rating !== "book" &&
        Number.isFinite(p.analysis.accuracy)
      ) {
        accs.push(p.analysis.accuracy);
      }
    }
    if (accs.length === 0) return null;

    // Blend arithmetic mean & harmonic mean (like Chess.com / Lichess)
    // so blunders and mistakes aren't masked by routine moves.
    const arithMean = accs.reduce((a, b) => a + b, 0) / accs.length;
    const harmonicMean = accs.length / accs.reduce((sum, a) => sum + 1 / Math.max(5, a), 0);
    return 0.6 * arithMean + 0.4 * harmonicMean;
  }

  function getAveragePlayerElo() {
    const wElo = Number(state.headers.WhiteElo);
    const bElo = Number(state.headers.BlackElo);
    const hasW = Number.isFinite(wElo) && wElo > 0;
    const hasB = Number.isFinite(bElo) && bElo > 0;
    if (hasW && hasB) return (wElo + bElo) / 2;
    if (hasW) return wElo;
    if (hasB) return bElo;
    return 1200; // Default baseline when PGN has no Elo headers
  }

  function countRatedMoves(color) {
    let n = 0;
    for (let i = 1; i < state.positions.length; i++) {
      const p = state.positions[i];
      if (p.move?.color === color && p.analysis && p.analysis.rating !== "book") n++;
    }
    return n;
  }

  function renderSummary() {
    const hasAnyAnalysis = state.positions.some((p) => p.analysis);
    el.summaryCard.classList.toggle("hidden", !hasAnyAnalysis);
    if (!hasAnyAnalysis) return;

    const wAcc = computeSideAccuracy("w");
    const bAcc = computeSideAccuracy("b");
    el.whiteAccuracy.textContent = wAcc !== null ? `${wAcc.toFixed(1)}%` : "—";
    el.blackAccuracy.textContent = bAcc !== null ? `${bAcc.toFixed(1)}%` : "—";

    const avgElo = getAveragePlayerElo();
    const wRating = MoveClassifier.estimateGameRating(wAcc, avgElo, countRatedMoves("w"));
    const bRating = MoveClassifier.estimateGameRating(bAcc, avgElo, countRatedMoves("b"));
    if (el.whiteGameRating) el.whiteGameRating.textContent = wRating !== null ? `Est. ${wRating}` : "Est. —";
    if (el.blackGameRating) el.blackGameRating.textContent = bRating !== null ? `Est. ${bRating}` : "Est. —";

    const counts = {};
    for (const r of RATING_ORDER) counts[r] = { w: 0, b: 0 };

    for (let i = 1; i < state.positions.length; i++) {
      const p = state.positions[i];
      if (p.analysis?.rating) {
        counts[p.analysis.rating][p.move.color]++;
      }
    }

    el.breakdownBody.innerHTML = RATING_ORDER.map((r) => {
      const meta = MoveClassifier.RATING_META[r];
      return `<tr>
        <td><span class="rating-dot" style="background:${meta.color}"></span>${meta.label}</td>
        <td class="num">${counts[r].w}</td>
        <td class="num">${counts[r].b}</td>
      </tr>`;
    }).join("");
  }

  function updatePlaybackButtons() {
    const maxPly = Math.max(0, state.positions.length - 1);
    const inExplore = Boolean(state.explore);
    if (inExplore) {
      el.firstBtn.disabled = false;
      el.prevBtn.disabled = false;
      el.nextBtn.disabled = state.explore.index >= state.explore.steps.length - 1;
      el.lastBtn.disabled = state.explore.index >= state.explore.steps.length - 1;
    } else {
      el.firstBtn.disabled = state.currentPly <= 0;
      el.prevBtn.disabled = state.currentPly <= 0;
      el.nextBtn.disabled = state.currentPly >= maxPly;
      el.lastBtn.disabled = state.currentPly >= maxPly;
    }
    if (el.returnGameBtn) {
      el.returnGameBtn.disabled = !inExplore;
    }
  }

  function renderAll() {
    renderPlayers();
    renderBoard();
    renderEvalBar();
    renderMoveCard();
    renderEvalGraph();
    renderMoveList();
    renderSummary();
    updatePlaybackButtons();
  }

  // --- Navigation ---
  function getMoveAnimationPairs(move, reverse = false) {
    if (!move) return [];
    const pairs = [{ from: reverse ? move.to : move.from, to: reverse ? move.from : move.to }];
    // Also slide the rook smoothly on castling
    const flags = move.flags || "";
    if (flags.includes("k") || flags.includes("q")) {
      const rank = move.color === "w" ? "1" : "8";
      const rFrom = flags.includes("k") ? `h${rank}` : `a${rank}`;
      const rTo = flags.includes("k") ? `f${rank}` : `d${rank}`;
      pairs.push({ from: reverse ? rTo : rFrom, to: reverse ? rFrom : rTo });
    }
    return pairs;
  }

  function clearBoardOverlays() {
    state.selectedSquare = null;
    state.legalMovesForSelected = [];
    state.userArrows = [];
    state.userHighlights.clear();
  }

  function exitExploreMode() {
    state.exploreRequestId++;
    state.explore = null;
    clearBoardOverlays();
  }

  async function appraiseExploreMove(exploreObj, reqId) {
    try {
      const depth = Math.min(12, Number(el.depthSelect.value) || 12);
      const maxMoveTimeMs = 1000;
      await state.engine.init(2);
      if (state.exploreRequestId !== reqId) return;

      const evalOne = async (fen) => {
        const c = new Chess(fen);
        if (c.in_checkmate()) {
          const winner = c.turn() === "w" ? "b" : "w";
          return { bestMove: null, eval: { type: "mate", value: winner === "w" ? 1 : -1 }, secondEval: null, pv: [] };
        }
        if (c.in_stalemate() || c.in_draw()) {
          return { bestMove: null, eval: { type: "cp", value: 0 }, secondEval: null, pv: [] };
        }
        return new Promise((resolve, reject) => {
          state.engine.analyzeBatch([{ index: 0, fen }], depth, maxMoveTimeMs, {
            isCancelled: () => state.exploreRequestId !== reqId,
            onResult: (_idx, res) => resolve(res)
          }).then(() => {
            if (state.exploreRequestId !== reqId) reject(new Error("superseded"));
          }).catch(reject);
        });
      };

      const beforeResult = exploreObj.beforeResult || await evalOne(exploreObj.beforeFen);
      if (state.exploreRequestId !== reqId) return;
      exploreObj.beforeResult = beforeResult;

      const afterResult = await evalOne(exploreObj.fen);
      if (state.exploreRequestId !== reqId) return;
      exploreObj.afterResult = afterResult;

      const cls = MoveClassifier.classifyMove({
        color: exploreObj.move.color,
        beforeFen: exploreObj.beforeFen,
        move: exploreObj.move,
        beforeEval: beforeResult.eval,
        secondEval: beforeResult.secondEval,
        afterEval: afterResult.eval,
        bestMoveUci: beforeResult.bestMove
      });

      exploreObj.analysis = {
        ...cls,
        bestMoveUci: beforeResult.bestMove,
        bestMoveSan: uciToSan(exploreObj.beforeFen, beforeResult.bestMove)
      };
      if (state.exploreRequestId !== reqId) return;
      exploreObj.evaluating = false;
      if (cls.rating === "brilliant" && getCurrentExploreStep() === exploreObj) {
        ChessSound.playBrilliant();
      }
      renderAll();
    } catch (err) {
      if (state.exploreRequestId !== reqId) return;
      exploreObj.evaluating = false;
      renderAll();
    }
  }

  function tryPlayExploreMove(from, to) {
    const active = getActivePosition();
    const chess = new Chess(active.fen);
    const move = chess.move({ from, to, promotion: "q" });
    if (!move) return false;

    const currentExStep = getCurrentExploreStep();
    const knownBeforeResult = currentExStep
      ? currentExStep.afterResult
      : (state.posAnalyses[state.currentPly] || null);

    state.selectedSquare = null;
    state.legalMovesForSelected = [];
    state.userArrows = [];
    state.userHighlights.clear();
    state.animateMove = getMoveAnimationPairs(move, false);

    const reqId = ++state.exploreRequestId;
    const newStep = {
      fen: chess.fen(),
      move,
      san: move.san,
      beforeFen: active.fen,
      beforeResult: knownBeforeResult,
      afterResult: null,
      analysis: null,
      evaluating: true
    };

    if (state.explore) {
      // Cancel any in-flight test move eval so workers don't collide
      for (const s of state.explore.steps) {
        if (s.evaluating) s.evaluating = false;
      }
      state.engine.stopCurrent();
      // Truncate any undone future steps and push the new move
      state.explore.steps = state.explore.steps.slice(0, state.explore.index + 1);
      state.explore.steps.push(newStep);
      state.explore.index = state.explore.steps.length - 1;
    } else {
      state.explore = {
        basePly: state.currentPly,
        steps: [newStep],
        index: 0
      };
    }

    ChessSound.playForMove(move);
    renderAll();

    // Only appraise interactively when the main batch analysis isn't actively busy
    if (!state.analyzing) {
      appraiseExploreMove(newStep, reqId);
    } else {
      newStep.evaluating = false;
      renderAll();
    }
    return true;
  }

  function stepExplore(delta, playSound = false) {
    if (!state.explore) return false;
    const { basePly, steps, index } = state.explore;

    if (delta === -1) {
      const currentStep = steps[index];
      state.selectedSquare = null;
      state.legalMovesForSelected = [];
      state.userArrows = [];
      state.userHighlights.clear();
      state.animateMove = getMoveAnimationPairs(currentStep?.move, true);

      if (index === 0) {
        // Returning back past the first test move wipes the test line cleanly
        state.exploreRequestId++;
        state.explore = null;
        state.currentPly = basePly;
      } else {
        state.explore.index = index - 1;
        const targetStep = state.explore.steps[state.explore.index];
        if (targetStep && !targetStep.analysis && !targetStep.evaluating && !state.analyzing) {
          targetStep.evaluating = true;
          const reqId = ++state.exploreRequestId;
          state.engine.stopCurrent();
          appraiseExploreMove(targetStep, reqId);
        }
      }
      renderAll();
      return true;
    }

    if (delta === 1) {
      if (index >= steps.length - 1) return true;
      const nextStep = steps[index + 1];
      state.selectedSquare = null;
      state.legalMovesForSelected = [];
      state.userArrows = [];
      state.userHighlights.clear();
      state.explore.index = index + 1;
      state.animateMove = getMoveAnimationPairs(nextStep?.move, false);

      if (playSound && nextStep?.move) {
        ChessSound.playForMove(nextStep.move);
        if (nextStep.analysis?.rating === "brilliant") {
          ChessSound.playBrilliant();
        }
      }
      if (nextStep && !nextStep.analysis && !nextStep.evaluating && !state.analyzing) {
        nextStep.evaluating = true;
        const reqId = ++state.exploreRequestId;
        state.engine.stopCurrent();
        appraiseExploreMove(nextStep, reqId);
      }
      renderAll();
      return true;
    }

    return false;
  }

  function returnToMainGame() {
    if (!state.explore) return;
    const base = state.explore.basePly;
    exitExploreMode();
    state.currentPly = base;
    renderAll();
  }

  function goToPly(ply, playSound = false) {
    const maxPly = Math.max(0, state.positions.length - 1);
    const nextPly = Math.max(0, Math.min(maxPly, ply));
    const wasExploring = Boolean(state.explore);
    exitExploreMode();

    const diff = nextPly - state.currentPly;
    state.animateMove = null;
    if (!wasExploring) {
      if (diff === 1) {
        state.animateMove = getMoveAnimationPairs(state.positions[nextPly]?.move, false);
      } else if (diff === -1) {
        state.animateMove = getMoveAnimationPairs(state.positions[state.currentPly]?.move, true);
      }
    }

    state.prevPly = state.currentPly;
    state.currentPly = nextPly;

    if (playSound && diff > 0 && state.positions[nextPly]?.move) {
      const targetPos = state.positions[nextPly];
      ChessSound.playForMove(targetPos.move);
      if (targetPos.analysis?.rating === "brilliant") {
        ChessSound.playBrilliant();
      }
    }

    renderAll();
  }

  // --- URL Import (Lichess & Chess.com) ---
  function detectGameUrl(raw) {
    const text = (raw || "").trim();
    if (!text || /\s/.test(text)) return null;

    // Lichess: https://lichess.org/abcdefgh or /abcdefgh1234 or /abcdefgh/black
    const lichessMatch = text.match(/^https?:\/\/(?:www\.)?lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#].*)?$/i);
    if (lichessMatch) {
      return { site: "lichess", id: lichessMatch[1] };
    }

    // Chess.com: https://www.chess.com/game/live/123456 or /game/daily/123456 or /live/game/123456
    const chessComMatch = text.match(/^https?:\/\/(?:www\.)?chess\.com\/(?:game\/(live|daily)|(live|daily)\/game)\/(\d+)/i);
    if (chessComMatch) {
      return { site: "chesscom", mode: (chessComMatch[1] || chessComMatch[2]).toLowerCase(), id: chessComMatch[3] };
    }

    return null;
  }

  async function fetchGamePgnFromUrl(urlInfo) {
    if (urlInfo.site === "lichess") {
      const apiUrl = `https://lichess.org/game/export/${urlInfo.id}?clocks=false&evals=false`;
      const res = await fetch(apiUrl, { headers: { Accept: "application/x-chess-pgn" } });
      if (!res.ok) {
        throw new Error(`Could not load Lichess game (${res.status}). Check that the game is public.`);
      }
      const pgn = await res.text();
      if (!pgn || !pgn.trim()) throw new Error("Lichess returned an empty game.");
      return pgn.trim();
    }

    if (urlInfo.site === "chesscom") {
      const apiUrl = `https://www.chess.com/callback/${urlInfo.mode}/game/${urlInfo.id}`;
      try {
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data?.game?.pgn) return String(data.game.pgn).trim();
        if (data?.game?.moveList) {
          throw new Error("Chess.com returned encoded moves without PGN. On Chess.com, click Share → PGN and paste it here.");
        }
        throw new Error("No PGN found in Chess.com response.");
      } catch (err) {
        throw new Error(
          `Chess.com blocked direct link import in the browser (${err.message || "CORS"}). On Chess.com, click Share → PGN and paste the moves here!`
        );
      }
    }

    throw new Error("Unsupported game link.");
  }

  // --- Actions ---
  async function loadGameFromInput({ autoAnalyze = false } = {}) {
    showError("");
    if (state.analyzing) {
      state.cancelRequested = true;
      state.engine.stopCurrent();
    }

    try {
      const urlInfo = detectGameUrl(el.pgnInput.value);
      if (urlInfo) {
        setStatus(`Fetching game from <strong>${urlInfo.site === "lichess" ? "Lichess" : "Chess.com"}</strong>...`);
        const fetchedPgn = await fetchGamePgnFromUrl(urlInfo);
        el.pgnInput.value = fetchedPgn;
      }

      exitExploreMode();
      const parsed = parseGameInput(el.pgnInput.value, el.fenInput.value);
      state.startFen = parsed.startFen;
      state.positions = parsed.positions;
      state.headers = parsed.headers;
      state.posAnalyses = new Array(parsed.positions.length).fill(null);
      state.currentPly = 0;
      state.loadedSignature = `${el.pgnInput.value.trim()}|${el.fenInput.value.trim()}`;

      setProgress(0, false);
      setStatus(`Loaded <strong>${parsed.positions.length - 1}</strong> moves. Ready for Stockfish appraisal.`);
      renderAll();

      if (autoAnalyze) {
        startAnalysis();
      }
      return true;
    } catch (err) {
      showError(err.message);
      return false;
    }
  }

  async function startAnalysis() {
    showError("");
    // If no game loaded or user changed the input text since loading, load first
    if (state.positions.length <= 1) {
      if (!(await loadGameFromInput({ autoAnalyze: false }))) return;
    }

    const depth = Number(el.depthSelect.value) || 12;
    const maxMoveTimeMs = depth <= 8 ? 500 : depth <= 12 ? 1200 : depth <= 16 ? 3000 : 6000;
    state.analyzing = true;
    state.cancelRequested = false;

    el.analyzeBtn.disabled = true;
    el.loadGameBtn.disabled = true;
    el.depthSelect.disabled = true;
    el.cancelBtn.classList.remove("hidden");
    setProgress(2, true);
    setStatus("Initializing Stockfish engine...");

    // Reset previous analyses so depth changes re-evaluate cleanly
    state.posAnalyses = new Array(state.positions.length).fill(null);
    for (const p of state.positions) p.analysis = null;
    renderAll();

    try {
      const totalPos = state.positions.length;
      const fenToIndices = new Map();
      const tasks = [];
      let completedCount = 0;

      const isStandardStart = state.startFen === STANDARD_START_FEN;
      const getBookOpening = (moveIdx) => {
        if (!isStandardStart || !window.OpeningBook || moveIdx < 1) return null;
        const prefixSans = [];
        for (let j = 1; j <= moveIdx; j++) {
          prefixSans.push(state.positions[j].san);
        }
        return window.OpeningBook.lookup(prefixSans);
      };

      const classifyPair = (moveIdx) => {
        if (moveIdx < 1 || moveIdx >= totalPos) return;
        const prevRes = state.posAnalyses[moveIdx - 1];
        const currRes = state.posAnalyses[moveIdx];
        if (!prevRes || !currRes) return;

        const pos = state.positions[moveIdx];
        const prevFen = state.positions[moveIdx - 1].fen;
        const bookOpening = getBookOpening(moveIdx);
        const cls = MoveClassifier.classifyMove({
          color: pos.move.color,
          beforeFen: prevFen,
          move: pos.move,
          beforeEval: prevRes.eval,
          secondEval: prevRes.secondEval,
          afterEval: currRes.eval,
          bestMoveUci: prevRes.bestMove,
          bookOpening
        });

        pos.analysis = {
          ...cls,
          bestMoveUci: prevRes.bestMove,
          bestMoveSan: uciToSan(prevFen, prevRes.bestMove)
        };
      };

      const applyResultAt = (idx, result) => {
        state.posAnalyses[idx] = result;
        completedCount++;
        classifyPair(idx);
        classifyPair(idx + 1);
      };

      // Handle terminal positions (mate/draw) instantly and group repeated FENs
      for (let i = 0; i < totalPos; i++) {
        const pos = state.positions[i];
        const posChess = new Chess(pos.fen);
        if (posChess.in_checkmate()) {
          const winner = posChess.turn() === "w" ? "b" : "w";
          applyResultAt(i, {
            bestMove: null,
            eval: { type: "mate", value: winner === "w" ? 1 : -1 },
            secondEval: null,
            pv: []
          });
        } else if (posChess.in_stalemate() || posChess.in_draw()) {
          applyResultAt(i, {
            bestMove: null,
            eval: { type: "cp", value: 0 },
            secondEval: null,
            pv: []
          });
        } else if (fenToIndices.has(pos.fen)) {
          fenToIndices.get(pos.fen).push(i);
        } else {
          fenToIndices.set(pos.fen, [i]);
          tasks.push({ index: i, fen: pos.fen });
        }
      }

      const desiredWorkers = Math.min(state.engine.maxPoolSize, Math.max(1, tasks.length));
      setStatus(`Starting <strong>${desiredWorkers}</strong> Stockfish CPU workers...`);
      await state.engine.init(desiredWorkers);
      if (state.cancelRequested) {
        setStatus("Analysis cancelled.");
      } else {
        const activeCount = Math.min(state.engine.poolSize, tasks.length);
        setStatus(`Analyzing <strong>${completedCount} / ${totalPos}</strong> positions (${activeCount} CPU workers)...`);
        setProgress((completedCount / totalPos) * 100, true);
        renderAll();

        await state.engine.analyzeBatch(tasks, depth, maxMoveTimeMs, {
          isCancelled: () => state.cancelRequested,
          onResult: (primaryIdx, result) => {
            const fen = state.positions[primaryIdx].fen;
            const matchingIndices = fenToIndices.get(fen) || [primaryIdx];
            for (const idx of matchingIndices) {
              applyResultAt(idx, result);
            }
            const pct = (completedCount / totalPos) * 100;
            setProgress(pct, true);
            setStatus(`Analyzing <strong>${completedCount} / ${totalPos}</strong> positions (${activeCount} CPU workers)...`);
            renderAll();
          }
        });

        if (state.cancelRequested) {
          setStatus("Analysis cancelled. Showing completed moves so far.");
        } else {
          setStatus(`Appraisal complete! <strong>${totalPos - 1}</strong> moves rated at depth ${depth} (${activeCount} CPU workers).`);
        }
      }
    } catch (err) {
      if (state.cancelRequested || err.message === "Analysis cancelled") {
        setStatus("Analysis cancelled.");
      } else {
        showError(`Stockfish error: ${err.message}`);
        setStatus("Analysis stopped due to an error.");
      }
    } finally {
      state.analyzing = false;
      state.cancelRequested = false;
      el.analyzeBtn.disabled = false;
      el.loadGameBtn.disabled = false;
      el.depthSelect.disabled = false;
      el.cancelBtn.classList.add("hidden");
      renderAll();
    }
  }

  // --- Theme & Sound Persistence ---
  function applyBoardTheme(theme) {
    const valid = ["green", "wood", "blue"].includes(theme) ? theme : "green";
    el.body.dataset.boardTheme = valid;
    el.themeBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === valid);
    });
    try { localStorage.setItem("chess_appraisal_theme", valid); } catch {}
  }

  function applySound(enabled) {
    ChessSound.setEnabled(enabled);
    el.soundToggleBtn.setAttribute("aria-pressed", String(enabled));
    el.soundIcon.textContent = enabled ? "🔊" : "🔇";
    try { localStorage.setItem("chess_appraisal_sound", enabled ? "1" : "0"); } catch {}
  }

  // --- Event Listeners ---
  el.sampleGameBtn.addEventListener("click", () => {
    el.pgnInput.value = SAMPLE_PGN;
    el.fenInput.value = "";
    loadGameFromInput({ autoAnalyze: false });
  });

  el.loadGameBtn.addEventListener("click", () => loadGameFromInput({ autoAnalyze: false }));
  el.analyzeBtn.addEventListener("click", async () => {
    const sig = `${el.pgnInput.value.trim()}|${el.fenInput.value.trim()}`;
    if (state.positions.length <= 1 || sig !== state.loadedSignature) {
      await loadGameFromInput({ autoAnalyze: true });
    } else {
      startAnalysis();
    }
  });

  el.cancelBtn.addEventListener("click", () => {
    state.cancelRequested = true;
    state.engine.stopCurrent();
  });

  el.firstBtn.addEventListener("click", () => {
    if (state.explore) returnToMainGame();
    else goToPly(0);
  });
  el.prevBtn.addEventListener("click", () => {
    if (state.explore) stepExplore(-1);
    else goToPly(state.currentPly - 1);
  });
  el.nextBtn.addEventListener("click", () => {
    if (state.explore) stepExplore(1, true);
    else goToPly(state.currentPly + 1, true);
  });
  el.lastBtn.addEventListener("click", () => {
    if (state.explore) {
      const targetIdx = state.explore.steps.length - 1;
      if (state.explore.index < targetIdx) {
        state.explore.index = targetIdx;
        clearBoardOverlays();
        renderAll();
      }
    } else {
      goToPly(state.positions.length - 1, true);
    }
  });

  el.flipBtn.addEventListener("click", () => {
    state.flipped = !state.flipped;
    renderAll();
  });

  el.returnGameBtn.addEventListener("click", () => {
    returnToMainGame();
  });

  // Board interactions: Left-click to select/move & show legal dots; Right-click drag for snapping arrows
  el.board.addEventListener("contextmenu", (e) => e.preventDefault());

  el.board.addEventListener("mousedown", (e) => {
    const sqEl = e.target.closest(".square[data-square]");
    if (!sqEl) return;
    const sq = sqEl.dataset.square;

    if (e.button === 2) {
      e.preventDefault();
      state.rightDownSquare = sq;
    }
  });

  el.board.addEventListener("mouseup", (e) => {
    const sqEl = e.target.closest(".square[data-square]");
    if (!sqEl) {
      state.rightDownSquare = null;
      return;
    }
    const sq = sqEl.dataset.square;

    if (e.button === 2) {
      e.preventDefault();
      const fromSq = state.rightDownSquare;
      state.rightDownSquare = null;
      if (!fromSq) return;

      if (fromSq === sq) {
        if (state.userHighlights.has(sq)) state.userHighlights.delete(sq);
        else state.userHighlights.add(sq);
      } else {
        const existingIdx = state.userArrows.findIndex((a) => a.from === fromSq && a.to === sq);
        if (existingIdx >= 0) state.userArrows.splice(existingIdx, 1);
        else state.userArrows.push({ from: fromSq, to: sq });
      }
      renderBoard();
      return;
    }

    if (e.button === 0) {
      // Clear user-drawn arrows/highlights on left-click
      if (state.userArrows.length > 0 || state.userHighlights.size > 0) {
        state.userArrows = [];
        state.userHighlights.clear();
      }

      // If clicking a legal target square for the selected piece, play the move!
      if (state.selectedSquare && state.legalMovesForSelected.some((m) => m.to === sq)) {
        tryPlayExploreMove(state.selectedSquare, sq);
        return;
      }

      // Clicking the already selected square deselects it
      if (state.selectedSquare === sq) {
        state.selectedSquare = null;
        state.legalMovesForSelected = [];
        renderBoard();
        return;
      }

      // Otherwise select a piece belonging to the side to move and show all legal destinations
      const active = getActivePosition();
      const chess = new Chess(active.fen);
      const piece = chess.get(sq);
      if (piece && piece.color === chess.turn()) {
        state.selectedSquare = sq;
        state.legalMovesForSelected = chess.moves({ square: sq, verbose: true });
      } else {
        state.selectedSquare = null;
        state.legalMovesForSelected = [];
      }
      renderBoard();
    }
  });

  el.themeBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyBoardTheme(btn.dataset.theme));
  });

  el.soundToggleBtn.addEventListener("click", () => {
    applySound(!ChessSound.isEnabled());
  });

  // Click on Evaluation Graph to jump to that ply
  el.evalGraph.addEventListener("click", (e) => {
    const maxPly = state.positions.length - 1;
    if (maxPly <= 0) return;
    const rect = el.evalGraph.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    goToPly(Math.round(ratio * maxPly));
  });

  // Keyboard shortcuts (ignored when typing in input/textarea/select)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "textarea" || tag === "input" || tag === "select") return;

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (state.explore) stepExplore(-1);
      else goToPly(state.currentPly - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (state.explore) stepExplore(1, true);
      else goToPly(state.currentPly + 1, true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (state.explore) returnToMainGame();
      else goToPly(0);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (state.explore) {
        const targetIdx = state.explore.steps.length - 1;
        if (state.explore.index < targetIdx) {
          state.explore.index = targetIdx;
          clearBoardOverlays();
          renderAll();
        }
      } else {
        goToPly(state.positions.length - 1, true);
      }
    } else if (e.key.toLowerCase() === "f") {
      state.flipped = !state.flipped;
      renderAll();
    }
  });

  // --- Initial Boot ---
  try {
    const savedTheme = localStorage.getItem("chess_appraisal_theme");
    if (savedTheme) applyBoardTheme(savedTheme);
    const savedSound = localStorage.getItem("chess_appraisal_sound");
    if (savedSound !== null) applySound(savedSound === "1");
  } catch {}

  renderAll();
})();
