#!/usr/bin/env python3
"""Builds the Browse page's openings (frontend/public/openings/) from the
PGN files in openings/.

Each openings/<slug>.pgn is one opening: its standard moves, the main line
with the usual variations in parentheses, and these tags:

  Opening      its name ("Caro-Kann Defence"; "Sicilian Defence: Najdorf
               Variation" for a variation, as Lirep splits names at ":")
  Side         the side the repertoire is for, "white" or "black"
  ECO          its ECO codes ("B10-B19")
  Start        the moves that define it, from the initial position: the
               study's starting point
  Description  a sentence or two for its card

The moves are checked: legal, starting with Start, and one move for the
repertoire's side in each position (as a Lirep study requires). Each
becomes a Lirep study file, frontend/public/openings/<slug>.lirep.json
(what Import reads), and frontend/public/openings/index.json lists them, in
the order of OPENINGS_ORDER, for the page.

Their stats, frontend/public/openings/stats.json, come from
tools/browse_stats.mjs, each with its study file's SHA-256: an opening whose
file changes here loses its stats, until that script is run again.

The openings are also written for the backend, as studies ready to be
stored, to backend/app/data/browse-openings.json: their trees, the
Explorer settings their stats were calculated with, and their stats as the
Stats page saved them (stats.json's "saved"), when they are up to date.
The Browse page's Import creates a study from there (POST
/api/browse/<slug>/import), and so does a new account's first sign-in, for
its example openings (backend/app/store/browse.py). tools/browse_stats.mjs writes
that file again (--backend) when it has calculated stats.

  tools/build_browse_openings.py
  tools/build_browse_openings.py --backend   only browse-openings.json
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import chess
import chess.pgn

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "openings"
OUT = ROOT / "frontend" / "public" / "openings"
BACKEND_OUT = ROOT / "backend" / "app" / "data" / "browse-openings.json"

# The cards' order within a side: by White's first move, then as listed.
OPENINGS_ORDER = [
    "italian", "ruy-lopez", "scotch", "queens-gambit", "london", "english",
    "najdorf", "french", "caro-kann", "petroff", "scandinavian",
    "qgd", "kings-indian", "nimzo-indian",
]

# The Explorer settings in the study files (an import takes the stats'
# settings over them, when there are stats).
EXPLORER_SETTINGS = {"source": "lichess", "database": "lichess", "minRating": None, "speeds": ["blitz", "rapid", "classical"]}


class Invalid(Exception):
    pass


def line(node: chess.pgn.GameNode, side: chess.Color, where: str) -> list[dict]:
    """The moves from `node` on, as a study file's line: each position's
    first move, with the others as its variations."""
    moves: list[dict] = []
    while node.variations:
        board = node.board()
        if board.turn == side and len(node.variations) > 1:
            names = ", ".join(board.san(v.move) for v in node.variations)
            raise Invalid(f"{where}: two moves for the repertoire's side after {board.fen()} ({names})")
        main, *others = node.variations
        move: dict = {"san": board.san(main.move)}
        if others:
            move["variations"] = [[{"san": board.san(v.move)}, *line(v, side, where)] for v in others]
        if main.comment.strip():
            move["comment"] = main.comment.strip()
        moves.append(move)
        node = main
    return moves


def count(node: chess.pgn.GameNode, side: chess.Color) -> tuple[int, int]:
    """The repertoire side's moves, and the lines (the tree's ends)."""
    if not node.variations:
        return 0, 1
    own = int(node.board().turn == side) * len(node.variations)
    lines = 0
    for v in node.variations:
        o, l = count(v, side)
        own += o
        lines += l
    return own, lines


def build(path: Path) -> tuple[dict, dict]:
    with path.open() as f:
        game = chess.pgn.read_game(f)
    if game is None or game.errors:
        raise Invalid(f"{path.name}: unreadable PGN ({game.errors if game else 'empty'})")
    tags = game.headers
    for tag in ("Opening", "Side", "ECO", "Start", "Description"):
        if not tags.get(tag):
            raise Invalid(f"{path.name}: no {tag} tag")
    if tags["Side"] not in ("white", "black"):
        raise Invalid(f'{path.name}: Side must be "white" or "black"')
    side = chess.WHITE if tags["Side"] == "white" else chess.BLACK

    # The start: a prefix of the main line.
    start = tags["Start"].split()
    node = game
    for san in start:
        if not node.variations or node.board().san(node.variations[0].move) != san:
            raise Invalid(f"{path.name}: the main line doesn't begin with Start ({tags['Start']})")
        node = node.variations[0]
    if node.board().turn == side and not node.variations:
        raise Invalid(f"{path.name}: no move for the repertoire's side after Start")
    main_line = []
    rest = node
    while rest.variations:
        main_line.append(rest.board().san(rest.variations[0].move))
        rest = rest.variations[0]
    moves, lines = count(node, side)

    slug = path.stem
    study = {
        "format": "lirep-study",
        "version": 1,
        "name": tags["Opening"],
        "side": tags["Side"],
        "start": start,
        "explorerSettings": EXPLORER_SETTINGS,
        "moves": line(game, side, path.name),
    }
    entry = {
        "slug": slug,
        "file": f"{slug}.lirep.json",
        "name": tags["Opening"],
        "side": tags["Side"],
        "eco": tags["ECO"],
        "group": f"1.{start[0]}",
        "start": start,
        "mainLine": main_line,
        "moves": moves,
        "lines": lines,
        "description": tags["Description"],
    }
    return study, entry


def main() -> None:
    if sys.argv[1:] == ["--backend"]:
        return write_backend()
    sources = {p.stem: p for p in sorted(SOURCE.glob("*.pgn"))}
    unknown = set(sources) - set(OPENINGS_ORDER)
    missing = set(OPENINGS_ORDER) - set(sources)
    if unknown or missing:
        sys.exit(f"OPENINGS_ORDER and openings/*.pgn differ: not listed {sorted(unknown)}, no file {sorted(missing)}")
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.lirep.json"):
        old.unlink()
    entries = []
    try:
        for slug in OPENINGS_ORDER:
            study, entry = build(sources[slug])
            (OUT / entry["file"]).write_text(json.dumps(study, indent=2, ensure_ascii=False) + "\n")
            entries.append(entry)
    except Invalid as err:
        sys.exit(str(err))
    (OUT / "index.json").write_text(json.dumps({"version": 1, "openings": entries}, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {len(entries)} openings to {OUT.relative_to(ROOT)}/")
    prune_stats({entry["slug"]: OUT / entry["file"] for entry in entries})
    write_backend()


def prune_stats(files: dict[str, Path]) -> None:
    """Drops the stats of openings gone, or whose study file changed."""
    path = OUT / "stats.json"
    if not path.exists():
        return
    stats = json.loads(path.read_text())
    kept = {
        slug: entry
        for slug, entry in stats["openings"].items()
        if slug in files and hashlib.sha256(files[slug].read_bytes()).hexdigest() == entry.get("file")
    }
    dropped = sorted(set(stats["openings"]) - set(kept))
    if dropped:
        stats["openings"] = kept
        path.write_text(json.dumps(stats, indent=2) + "\n")
        print(f"Stats out of date, dropped (run tools/browse_stats.mjs): {', '.join(dropped)}")


def study_tree(study: dict) -> tuple[dict, int | None]:
    """A study file's moves as a study's tree, and its starting point's
    node, as the browser's Import builds them (studyFromFile in
    frontend/src/studyFile.ts): the root is 0, the others are numbered in
    the file's order, and a move's variations come after it among its
    parent's children."""
    nodes: dict[str, dict] = {"0": {"id": 0, "san": None, "parentId": None, "children": []}}

    def add_line(moves: list[dict], parent: int) -> None:
        for move in moves:
            ident = len(nodes)
            node = {"id": ident, "san": move["san"], "parentId": parent, "children": []}
            if move.get("comment"):
                node["comment"] = move["comment"]
            nodes[str(ident)] = node
            nodes[str(parent)]["children"].append(ident)
            for variation in move.get("variations", []):
                add_line(variation, parent)
            parent = ident

    add_line(study["moves"], 0)
    start = 0
    for san in study.get("start", []):
        start = next(c for c in nodes[str(start)]["children"] if nodes[str(c)]["san"] == san)
    return {"nodes": nodes, "rootId": 0, "nextId": len(nodes)}, start or None


def write_backend() -> None:
    """Every opening in index.json, as the backend creates a study from it:
    with the Explorer settings of its stats (stats.json's, over the study
    file's, which an import would otherwise have) and its saved stats, if
    those are of the study file as it is. One opening a line."""
    path = OUT / "stats.json"
    stats = json.loads(path.read_text()) if path.exists() else {"settings": {}, "openings": {}}
    lines = []
    for item in json.loads((OUT / "index.json").read_text())["openings"]:
        slug = item["slug"]
        file = OUT / item["file"]
        study = json.loads(file.read_text())
        tree, start_node_id = study_tree(study)
        entry = stats["openings"].get(slug, {})
        saved = entry.get("saved") if entry.get("file") == hashlib.sha256(file.read_bytes()).hexdigest() else None
        if saved is None:
            print(f"No stats for {slug} (run tools/browse_stats.mjs {slug})")
        opening = {
            "name": study["name"],
            "side": study["side"],
            "tree": tree,
            "startNodeId": start_node_id,
            "explorerSettings": {**study["explorerSettings"], **stats["settings"]},
            "stats": saved,
        }
        lines.append(f"{json.dumps(slug)}: {json.dumps(opening, ensure_ascii=False, separators=(',', ':'))}")
    BACKEND_OUT.write_text('{"version": 1, "openings": {\n' + ",\n".join(lines) + "\n}}\n")
    print(f"Wrote {len(lines)} openings for the backend to {BACKEND_OUT.relative_to(ROOT)}")

if __name__ == "__main__":
    main()
