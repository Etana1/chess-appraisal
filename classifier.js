// Move classification using Win% (expected points) curve + sacrifice / only-move heuristics
window.MoveClassifier = (() => {
  const RATING_META = {
    brilliant: { label: "Brilliant", symbol: "!!", color: "#2dd4bf", chip: "chip-brilliant", order: 0 },
    great:     { label: "Great",     symbol: "!",  color: "#3b82f6", chip: "chip-great",     order: 1 },
    book:      { label: "Book",      symbol: "📖", color: "#d6a56d", chip: "chip-book",      order: 2 },
    best:      { label: "Best",      symbol: "★",  color: "#22c55e", chip: "chip-best",      order: 3 },
    excellent: { label: "Excellent", symbol: "✔",  color: "#86efac", chip: "chip-excellent", order: 4 },
    good:      { label: "Good",      symbol: "○",  color: "#a3e635", chip: "chip-good",      order: 5 },
    ok:        { label: "OK",        symbol: "~",  color: "#94a3b8", chip: "chip-ok",        order: 6 },
    mistake:   { label: "Mistake",   symbol: "?",  color: "#f59e0b", chip: "chip-mistake",   order: 7 },
    blunder:   { label: "Blunder",   symbol: "??", color: "#ef4444", chip: "chip-blunder",   order: 8 }
  };

  const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  // Convert centipawns (from a side's perspective) to Win% [0..100]
  // Logistic formula inspired by Lichess / Chess.com expected points curve
  function cpToWinPercent(cp) {
    if (!Number.isFinite(cp)) return cp > 0 ? 100 : 0;
    const clamped = Math.max(-1500, Math.min(1500, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  }

  // Convert engine evaluation object { type: 'cp'|'mate', value: number } (White POV)
  // into centipawns (White POV)
  function evalToWhiteCp(ev) {
    if (!ev) return 0;
    if (ev.type === "mate") {
      const sign = ev.value > 0 ? 1 : -1;
      const dist = Math.min(20, Math.abs(ev.value));
      return sign * (10000 - dist * 100);
    }
    return ev.value;
  }

  function formatEval(ev) {
    if (!ev) return "0.0";
    if (ev.type === "mate") {
      return ev.value > 0 ? `M${ev.value}` : `-M${Math.abs(ev.value)}`;
    }
    const pawns = ev.value / 100;
    const abs = Math.abs(pawns);
    const sign = pawns > 0 ? "+" : "";
    if (abs >= 10) return `${sign}${Math.round(pawns)}`;
    return `${sign}${pawns.toFixed(1)}`;
  }

  // Compact eval label for the narrow vertical eval bar
  function formatEvalBar(ev) {
    if (!ev) return "0.0";
    if (ev.type === "mate") {
      if (ev.value === 0) return "#";
      return ev.value > 0 ? `M${ev.value}` : `-M${Math.abs(ev.value)}`;
    }
    const pawns = ev.value / 100;
    const abs = Math.abs(pawns);
    const sign = pawns > 0 ? "" : "-";
    if (abs >= 10) return `${sign}${Math.min(99, Math.round(abs))}`;
    return `${sign}${abs.toFixed(1)}`;
  }

  // White's eval bar fill percentage: 100% on White mate, 0% on Black mate
  function evalToBarPercent(ev) {
    if (!ev) return 50;
    if (ev.type === "mate") {
      return ev.value > 0 ? 100 : 0;
    }
    const wp = cpToWinPercent(ev.value);
    return Math.max(4, Math.min(96, wp));
  }

  // Chess.com-style per-move accuracy % from win% loss
  function moveAccuracyFromWinLoss(winLoss) {
    const loss = Math.max(0, winLoss);
    const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
    return Math.max(0, Math.min(100, acc));
  }

  function materialBalanceFor(chess, color) {
    let total = 0;
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        if (!sq) continue;
        const v = PIECE_VALUES[sq.type] || 0;
        total += sq.color === color ? v : -v;
      }
    }
    return total;
  }

  // Detect a piece sacrifice heuristic:
  // - Player moves a minor/major piece (n/b/r/q) onto a square where opponent can capture it
  //   with a lower-value piece or undefended, leaving material roughly equal or down.
  function isSacrificeMove(beforeFen, move) {
    if (!move || !move.piece || move.piece === "p" || move.piece === "k") return false;
    const movedVal = PIECE_VALUES[move.piece] || 0;
    const capVal = move.captured ? (PIECE_VALUES[move.captured] || 0) : 0;
    if (movedVal <= capVal) return false; // Even or winning capture, not a sacrifice

    try {
      const after = new Chess(beforeFen);
      const played = after.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion
      });
      if (!played) return false;

      // Check if the opponent has any legal capture on the destination square
      const oppMoves = after.moves({ verbose: true });
      const attackers = oppMoves.filter((m) => m.to === move.to);
      if (attackers.length === 0) return false;

      const matAfter = materialBalanceFor(after, move.color);
      // Either already sacrificing down material, or offering a clearly higher piece to a lower attacker
      const cheaperAttacker = attackers.some((a) => (PIECE_VALUES[a.piece] || 0) < movedVal);
      return cheaperAttacker || matAfter <= 0;
    } catch {
      return false;
    }
  }

  /**
   * Classify a single played move.
   * @param {Object} params
   * @param {string} params.color - 'w' or 'b'
   * @param {string} params.beforeFen - FEN before the move
   * @param {Object} params.move - chess.js verbose move object
   * @param {Object} params.beforeEval - White-POV eval before move { type, value }
   * @param {Object} params.secondEval - White-POV eval of 2nd-best move (optional)
   * @param {Object} params.afterEval - White-POV eval after move { type, value }
   * @param {string} params.bestMoveUci - Best move UCI string from beforeEval (e.g. "e2e4")
   */
  function classifyMove({ color, beforeFen, move, beforeEval, secondEval, afterEval, bestMoveUci, bookOpening = null }) {
    const sign = color === "w" ? 1 : -1;
    const beforeCpForSide = evalToWhiteCp(beforeEval) * sign;
    const afterCpForSide = evalToWhiteCp(afterEval) * sign;
    const playedUci = `${move.from}${move.to}${move.promotion || ""}`;
    const isBestMove = Boolean(bestMoveUci && playedUci === bestMoveUci);

    const winBefore = cpToWinPercent(beforeCpForSide);
    const winAfter = cpToWinPercent(afterCpForSide);
    const winLoss = Math.max(0, winBefore - winAfter);

    if (bookOpening) {
      return {
        rating: "book",
        meta: RATING_META.book,
        winBefore,
        winAfter,
        winLoss: 0,
        accuracy: 100,
        isBestMove: true,
        bookOpening,
        note: `Book move — ${bookOpening}.`
      };
    }

    const accuracy = isBestMove ? 100 : moveAccuracyFromWinLoss(winLoss);

    let gapToSecond = 0;
    if (secondEval) {
      const secondCpForSide = evalToWhiteCp(secondEval) * sign;
      gapToSecond = Math.max(0, winBefore - cpToWinPercent(secondCpForSide));
    }

    let rating = "ok";
    let note = "";

    const alreadyCrushing = winBefore >= 92; // Don't hand out Brilliant when already up a queen/mate
    const stillStrong = winAfter >= 48;

    if (isBestMove || winLoss <= 0.6) {
      // Check Brilliant: sacrifice that maintains a strong/winning position
      if (isSacrificeMove(beforeFen, move) && stillStrong && !alreadyCrushing && winLoss <= 2.5) {
        rating = "brilliant";
        note = "Brilliant sacrifice! Keeps a strong or winning position.";
      } else if (gapToSecond >= 11 && winAfter >= 42 && !alreadyCrushing) {
        // Great: the only strong move that holds or swings the position
        rating = "great";
        note = "Great move! The only move that maintains the edge here.";
      } else {
        rating = "best";
        note = isBestMove ? "Stockfish's top engine choice." : "Virtually identical to the engine's top choice.";
      }
    } else if (winLoss <= 2.2) {
      rating = "excellent";
      note = "Very strong move, almost equal to the best line.";
    } else if (winLoss <= 5.5) {
      rating = "good";
      note = "Solid move that keeps things playable.";
    } else if (winLoss <= 10.5) {
      rating = "ok";
      note = "Playable, though a slightly stronger option existed.";
    } else if (winLoss <= 21) {
      rating = "mistake";
      note = "Mistake — loses meaningful winning chances.";
    } else {
      rating = "blunder";
      note = "Blunder — gives away a large advantage.";
    }

    // Add forced mate nuance
    if (afterEval && afterEval.type === "mate" && afterEval.value * sign < 0 && rating !== "blunder") {
      if (!(beforeEval && beforeEval.type === "mate" && beforeEval.value * sign < 0)) {
        rating = "blunder";
        note = "Blunder — walks into a forced checkmate.";
      }
    }

    return {
      rating,
      meta: RATING_META[rating],
      winBefore,
      winAfter,
      winLoss,
      accuracy,
      isBestMove,
      note
    };
  }

  return {
    RATING_META,
    cpToWinPercent,
    evalToWhiteCp,
    formatEval,
    formatEvalBar,
    evalToBarPercent,
    classifyMove
  };
})();
