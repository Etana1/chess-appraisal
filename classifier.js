// Move classification using Win% (expected points) curve + sacrifice / only-move heuristics
window.MoveClassifier = (() => {
  const RATING_META = {
    brilliant: {
      label: "Brilliant",
      symbol: "!!",
      color: "#26c2a3",
      chip: "chip-brilliant",
      order: 0,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="17.5" text-anchor="middle" fill="#fff" font-size="16" font-weight="900" font-family="system-ui,sans-serif">!!</text></svg>`
    },
    great: {
      label: "Great",
      symbol: "!",
      color: "#6b92b9",
      chip: "chip-great",
      order: 1,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10.1" y="4" width="3.8" height="10.2" rx="1.2" fill="#fff"/><circle cx="12" cy="18.2" r="2.1" fill="#fff"/></svg>`
    },
    book: {
      label: "Book",
      symbol: "B",
      color: "#a88865",
      chip: "chip-book",
      order: 2,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5C5 5.67 5.67 5 6.5 5H11c.55 0 1 .45 1 1v12.2c-.6-.45-1.35-.7-2.15-.7H6.5c-.83 0-1.5-.67-1.5-1.5v-9.5zm14 0c0-.83-.67-1.5-1.5-1.5H13c-.55 0-1 .45-1 1v12.2c.6-.45 1.35-.7 2.15-.7h3.35c.83 0 1.5-.67 1.5-1.5v-9.5z" fill="#fff"/></svg>`
    },
    best: {
      label: "Best",
      symbol: "★",
      color: "#81b64c",
      chip: "chip-best",
      order: 3,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.62 5.31 5.86.85-4.24 4.13 1 5.83L12 16.56l-5.24 2.76 1-5.83-4.24-4.13 5.86-.85L12 3.2z" fill="#fff"/></svg>`
    },
    excellent: {
      label: "Excellent",
      symbol: "👍",
      color: "#81b64c",
      chip: "chip-excellent",
      order: 4,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10.5h3v8.5H5zM9.5 18.8V11l3.6-5.7c.4-.6 1.2-.8 1.8-.4.5.3.7.9.6 1.5L14.7 10H18c1.1 0 1.9 1 1.7 2.1l-1.1 5.4c-.2.9-1 1.5-1.9 1.5H11c-.7 0-1.3-.1-1.5-.2z" fill="#fff"/></svg>`
    },
    good: {
      label: "Good",
      symbol: "✔",
      color: "#96af8b",
      chip: "chip-good",
      order: 5,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2L18.5 8" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    },
    ok: {
      label: "OK",
      symbol: "~",
      color: "#9e9e9e",
      chip: "chip-ok",
      order: 6,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5c1.5-2.5 3.5-2.5 6 0s4.5 2.5 6 0" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>`
    },
    mistake: {
      label: "Mistake",
      symbol: "?",
      color: "#f5a255",
      chip: "chip-mistake",
      order: 7,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.1 8.8c0-1.9 1.3-3.1 3.1-3.1 1.9 0 3.2 1.1 3.2 2.8 0 1.3-.6 2.1-1.7 2.8-.9.5-1.3 1-1.3 2v.6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12.3" cy="17.8" r="1.9" fill="#fff"/></svg>`
    },
    miss: {
      label: "Miss",
      symbol: "×",
      color: "#f06a5c",
      chip: "chip-miss",
      order: 8,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7.5l9 9M16.5 7.5l-9 9" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></svg>`
    },
    blunder: {
      label: "Blunder",
      symbol: "??",
      color: "#e6392e",
      chip: "chip-blunder",
      order: 9,
      iconSvg: `<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="17.5" text-anchor="middle" fill="#fff" font-size="14.5" font-weight="900" font-family="system-ui,sans-serif">??</text></svg>`
    }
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

  // Exact per-move accuracy % formula from win% difference:
  // 103.1668 * exp(-0.04354 * win_diff) - 3.1669
  function moveAccuracyFromWinLoss(winLoss) {
    const loss = Math.max(0, winLoss);
    const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
    return Math.max(0, Math.min(100, acc));
  }

  /**
   * Estimate a player's Game Rating anchored to the average Elo of both players.
   * Uses short-game confidence damping so brief games don't produce inflated ratings.
   */
  function estimateGameRating(accuracy, avgElo, numRatedMoves) {
    if (!Number.isFinite(accuracy) || numRatedMoves <= 0) return null;
    const baseElo = Number.isFinite(avgElo) ? avgElo : 1200;
    // Map accuracy relative to ~75% baseline to an Elo offset
    // e.g. 90% -> +~420, 75% -> 0, 55% -> -~480
    const rawOffset = (accuracy - 75) * 26;
    // Anchor tightly to avgElo on short games (reaches full confidence at ~20 rated moves)
    const confidence = Math.min(1, numRatedMoves / 20);
    const rating = baseElo + rawOffset * confidence;
    return Math.max(100, Math.min(3500, Math.round(rating / 10) * 10));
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
    } else if (winLoss <= 16.5) {
      rating = "mistake";
      note = "Mistake — loses meaningful winning chances.";
    } else if (winLoss <= 24) {
      rating = "miss";
      note = "Miss — missed a strong tactical opportunity or key defense.";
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
    estimateGameRating,
    classifyMove
  };
})();
