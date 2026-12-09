"""The database: where it is, and a connection to it."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


# LIREP_DB_PATH lets a deployment keep the database outside the source tree.
DB_PATH = Path(os.getenv("LIREP_DB_PATH") or Path(__file__).resolve().parent.parent.parent / "lirep.db")


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()
