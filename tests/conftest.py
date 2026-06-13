import os
import pytest


@pytest.fixture
def store():
    """Yields a connected Store; skips if DATABASE_URL is not set."""
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL not set")
    import db as dbm
    s = dbm.Store(database_url=url)
    yield s
    s.close()
