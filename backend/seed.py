"""Standalone CLI script to initialize the database and optionally seed demo data."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.core.database import SessionLocal, init_db
from backend.app.services.seed_service import seed_demo_dataset


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        res = seed_demo_dataset(db)
        print(res)
    finally:
        db.close()


if __name__ == "__main__":
    main()
