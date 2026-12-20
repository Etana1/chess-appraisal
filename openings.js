// Curated opening book database (matched by UCI/SAN prefix sequences)
// Covers major ECO openings up to ~12 moves so standard theory is rated as "Book".
window.OpeningBook = (() => {
  const RAW_LINES = [
    // Open Games (1. e4 e5)
    ["e4", "King's Pawn Opening"],
    ["e4 e5", "Open Game"],
    ["e4 e5 Nf3", "King's Knight Opening"],
    ["e4 e5 Nf3 Nc6", "King's Knight Opening"],
    ["e4 e5 Nf3 Nc6 Bc4", "Italian Game"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5", "Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3", "Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6", "Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+", "Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3", "Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6", "Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 O-O d6", "Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4", "Evans Gambit"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4", "Evans Gambit"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6", "Two Knights Defense"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5", "Knight Attack"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5", "Two Knights Defense"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 d3", "Two Knights Defense"],
    ["e4 e5 Nf3 Nc6 Bb5", "Ruy Lopez"],
    ["e4 e5 Nf3 Nc6 Bb5 a6", "Ruy Lopez: Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4", "Ruy Lopez: Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6", "Ruy Lopez: Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O", "Ruy Lopez: Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7", "Ruy Lopez: Closed"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O", "Ruy Lopez: Closed"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4", "Ruy Lopez: Open"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Bxc6", "Ruy Lopez: Exchange"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6", "Ruy Lopez: Exchange"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6", "Ruy Lopez: Berlin Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4", "Ruy Lopez: Berlin Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 f5", "Ruy Lopez: Schliemann Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 Bc5", "Ruy Lopez: Classical"],
    ["e4 e5 Nf3 Nc6 d4", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 Nc3", "Three Knights Opening"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6", "Four Knights Game"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5", "Four Knights Game: Spanish"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 d4", "Four Knights Game: Scotch"],
    ["e4 e5 Nf3 Nc6 c3", "Ponziani Opening"],
    ["e4 e5 Nf3 Nf6", "Petrov's Defense"],
    ["e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4", "Petrov's Defense"],
    ["e4 e5 Nf3 d6", "Philidor Defense"],
    ["e4 e5 Nf3 d6 d4", "Philidor Defense"],
    ["e4 e5 Nf3 d6 d4 exd4 Nxd4", "Philidor Defense"],
    ["e4 e5 Nf3 d6 d4 Bg4", "Philidor Defense"],
    ["e4 e5 Nf3 f5", "Latvian Gambit"],
    ["e4 e5 Nc3", "Vienna Game"],
    ["e4 e5 Nc3 Nf6", "Vienna Game"],
    ["e4 e5 Nc3 Nc6", "Vienna Game"],
    ["e4 e5 Nc3 Nf6 f4", "Vienna Gambit"],
    ["e4 e5 Bc4", "Bishop's Opening"],
    ["e4 e5 Bc4 Nf6", "Bishop's Opening"],
    ["e4 e5 f4", "King's Gambit"],
    ["e4 e5 f4 exf4", "King's Gambit Accepted"],
    ["e4 e5 f4 exf4 Nf3", "King's Gambit Accepted"],
    ["e4 e5 f4 d5", "Falkbeer Countergambit"],
    ["e4 e5 d4", "Center Game"],

    // Sicilian Defense (1. e4 c5)
    ["e4 c5", "Sicilian Defense"],
    ["e4 c5 Nf3", "Sicilian Defense"],
    ["e4 c5 Nf3 d6", "Sicilian Defense"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3", "Open Sicilian"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", "Sicilian Defense: Najdorf"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6", "Sicilian Defense: Dragon"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6", "Sicilian Defense: Scheveningen"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6", "Sicilian Defense: Classical"],
    ["e4 c5 Nf3 Nc6", "Sicilian Defense"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4", "Open Sicilian"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5", "Sicilian Defense: Sveshnikov"],
    ["e4 c5 Nf3 Nc6 Bb5", "Sicilian Defense: Rossolimo"],
    ["e4 c5 Nf3 e6", "Sicilian Defense"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4", "Open Sicilian"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6", "Sicilian Defense: Kan"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6", "Sicilian Defense: Taimanov"],
    ["e4 c5 c3", "Sicilian Defense: Alapin"],
    ["e4 c5 c3 d5", "Sicilian Defense: Alapin"],
    ["e4 c5 c3 Nf6", "Sicilian Defense: Alapin"],
    ["e4 c5 Nc3", "Closed Sicilian"],
    ["e4 c5 Nc3 Nc6", "Closed Sicilian"],
    ["e4 c5 f4", "Grand Prix Attack"],
    ["e4 c5 d4 cxd4 c3", "Smith-Morra Gambit"],

    // French Defense (1. e4 e6)
    ["e4 e6", "French Defense"],
    ["e4 e6 d4 d5", "French Defense"],
    ["e4 e6 d4 d5 Nc3", "French Defense: Classical"],
    ["e4 e6 d4 d5 Nc3 Bb4", "French Defense: Winawer"],
    ["e4 e6 d4 d5 Nc3 Nf6", "French Defense: Classical"],
    ["e4 e6 d4 d5 Nd2", "French Defense: Tarrasch"],
    ["e4 e6 d4 d5 e5", "French Defense: Advance"],
    ["e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3", "French Defense: Advance"],
    ["e4 e6 d4 d5 exd5 exd5", "French Defense: Exchange"],

    // Caro-Kann Defense (1. e4 c6)
    ["e4 c6", "Caro-Kann Defense"],
    ["e4 c6 d4 d5", "Caro-Kann Defense"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4", "Caro-Kann Defense: Classical"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5", "Caro-Kann Defense: Classical"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6", "Caro-Kann Defense: Tartakower"],
    ["e4 c6 d4 d5 e5", "Caro-Kann Defense: Advance"],
    ["e4 c6 d4 d5 e5 Bf5", "Caro-Kann Defense: Advance"],
    ["e4 c6 d4 d5 exd5 cxd5", "Caro-Kann Defense: Exchange"],
    ["e4 c6 d4 d5 f3", "Caro-Kann Defense: Fantasy"],

    // Other 1. e4 Defenses
    ["e4 d5", "Scandinavian Defense"],
    ["e4 d5 exd5 Qxd5 Nc3", "Scandinavian Defense"],
    ["e4 d5 exd5 Qxd5 Nc3 Qa5", "Scandinavian Defense"],
    ["e4 d5 exd5 Nf6", "Scandinavian Defense: Modern"],
    ["e4 d6", "Pirc Defense"],
    ["e4 d6 d4 Nf6 Nc3 g6", "Pirc Defense"],
    ["e4 g6", "Modern Defense"],
    ["e4 g6 d4 Bg7", "Modern Defense"],
    ["e4 Nf6", "Alekhine's Defense"],
    ["e4 Nf6 e5 Nd5 d4 d6", "Alekhine's Defense"],
    ["e4 Nc6", "Nimzowitsch Defense"],
    ["e4 b6", "Owen's Defense"],

    // Queen's Pawn Games (1. d4)
    ["d4", "Queen's Pawn Opening"],
    ["d4 d5", "Closed Game"],
    ["d4 d5 c4", "Queen's Gambit"],
    ["d4 d5 c4 e6", "Queen's Gambit Declined"],
    ["d4 d5 c4 e6 Nc3 Nf6", "Queen's Gambit Declined"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7", "Queen's Gambit Declined"],
    ["d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5", "QGD: Exchange Variation"],
    ["d4 d5 c4 e6 Nf3 Nf6 Nc3", "Queen's Gambit Declined"],
    ["d4 d5 c4 dxc4", "Queen's Gambit Accepted"],
    ["d4 d5 c4 dxc4 Nf3 Nf6", "Queen's Gambit Accepted"],
    ["d4 d5 c4 dxc4 e3", "Queen's Gambit Accepted"],
    ["d4 d5 c4 c6", "Slav Defense"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4", "Slav Defense"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6", "Semi-Slav Defense"],
    ["d4 d5 c4 e5", "Albin Countergambit"],
    ["d4 d5 Bf4", "London System"],
    ["d4 d5 Nf3 Nf6 Bf4", "London System"],
    ["d4 d5 Nf3 Nf6 Bf4 e6 e3 c5 c3", "London System"],
    ["d4 d5 Nf3 Nf6 e3", "Colle System"],
    ["d4 d5 Nc3", "Richter-Veresov Attack"],

    // Indian Defenses (1. d4 Nf6)
    ["d4 Nf6", "Indian Defense"],
    ["d4 Nf6 c4", "Indian Defense"],
    ["d4 Nf6 c4 e6", "Indian Defense"],
    ["d4 Nf6 c4 e6 Nc3 Bb4", "Nimzo-Indian Defense"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 e3", "Nimzo-Indian Defense"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Qc2", "Nimzo-Indian Defense"],
    ["d4 Nf6 c4 e6 Nf3 b6", "Queen's Indian Defense"],
    ["d4 Nf6 c4 e6 Nf3 Bb4+", "Bogo-Indian Defense"],
    ["d4 Nf6 c4 e6 g3", "Catalan Opening"],
    ["d4 Nf6 c4 e6 g3 d5 Bg2", "Catalan Opening"],
    ["d4 Nf6 c4 g6", "King's Indian Defense"],
    ["d4 Nf6 c4 g6 Nc3 Bg7", "King's Indian Defense"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6", "King's Indian Defense"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O", "King's Indian Defense"],
    ["d4 Nf6 c4 g6 Nc3 d5", "Grünfeld Defense"],
    ["d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7", "Grünfeld Defense"],
    ["d4 Nf6 c4 c5", "Benoni Defense"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6", "Modern Benoni"],
    ["d4 Nf6 c4 c5 d5 b5", "Benko Gambit"],
    ["d4 Nf6 c4 e5", "Budapest Gambit"],
    ["d4 Nf6 Bg5", "Trompowsky Attack"],
    ["d4 Nf6 Nf3", "Indian Defense"],
    ["d4 Nf6 Nf3 d5 Bf4", "London System"],
    ["d4 Nf6 Nf3 g6", "King's Indian Defense"],
    ["d4 Nf6 Nf3 e6", "Indian Defense"],
    ["d4 f5", "Dutch Defense"],
    ["d4 f5 c4 Nf6", "Dutch Defense"],
    ["d4 f5 g3 Nf6 Bg2", "Dutch Defense"],
    ["d4 e6", "Horwitz Defense"],
    ["d4 c5", "Old Benoni"],

    // Flank Openings
    ["c4", "English Opening"],
    ["c4 e5", "English Opening"],
    ["c4 e5 Nc3 Nf6", "English Opening"],
    ["c4 c5", "English Opening: Symmetrical"],
    ["c4 Nf6", "English Opening"],
    ["c4 e6", "English Opening"],
    ["Nf3", "Réti Opening"],
    ["Nf3 d5", "Réti Opening"],
    ["Nf3 d5 c4", "Réti Opening"],
    ["Nf3 Nf6", "Réti Opening"],
    ["Nf3 Nf6 c4", "Réti Opening"],
    ["Nf3 d5 g3", "King's Indian Attack"],
    ["f4", "Bird's Opening"],
    ["b3", "Nimzowitsch-Larsen Attack"],
    ["g3", "Hungarian Opening"],
    ["b4", "Polish Opening"]
  ];

  // Build exact-prefix lookup map: "e4 e5 Nf3 ..." -> Opening Name
  const BOOK_MAP = new Map();
  for (const [movesStr, name] of RAW_LINES) {
    const moves = movesStr.trim().split(/\s+/);
    let prefix = "";
    for (let i = 0; i < moves.length; i++) {
      prefix = prefix ? `${prefix} ${moves[i]}` : moves[i];
      // Keep the most specific name if already set by a shorter line
      if (!BOOK_MAP.has(prefix) || i === moves.length - 1) {
        BOOK_MAP.set(prefix, name);
      }
    }
  }

  /**
   * Look up an array of SAN moves from the standard starting position.
   * Returns the opening name string if in book, otherwise null.
   */
  function lookup(sanMoves) {
    if (!sanMoves || sanMoves.length === 0 || sanMoves.length > 24) return null;
    const cleaned = sanMoves.map((m) => String(m).replace(/[!?+#]+$/g, ""));
    const key = cleaned.join(" ");
    return BOOK_MAP.get(key) || null;
  }

  return { lookup };
})();
