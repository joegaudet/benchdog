"""The Django project of the runtime tests.

The runtime tests need a PostgreSQL database: BENCHDOG_TEST_POSTGRES_URL. They run the files
that the compiler wrote (spec/vectors/migrate/compile), so they test the compiler output too.
"""

import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

import django
from django.conf import settings

TESTS = Path(__file__).resolve().parent
PROJECT = TESTS / "project"
GOLDEN = TESTS.parents[2] / "spec" / "vectors" / "migrate" / "compile"
URL = os.environ.get("BENCHDOG_TEST_POSTGRES_URL", "")
# The tables are in a schema of their own. The tests do not change the other tables.
SCHEMA = "benchdog_migrate_pyspec"
MIGRATIONS = "benchdog_golden_migrations"

# The migrations of each app: the ones of the test project, then the ones of the compiler.
SOURCES = {
    "shop": [
        PROJECT / "shop" / "migrations",
        GOLDEN / "django_split_customer_name" / "expected" / "shop" / "migrations",
    ],
    "accounts": [
        PROJECT / "apps" / "accounts" / "migrations",
        GOLDEN / "django_normalize_email" / "expected" / "apps" / "accounts" / "migrations",
    ],
}


def golden_migrations() -> Path:
    """Makes a package with the migration files, out of the repository. It gives its parent."""
    root = Path(tempfile.mkdtemp(prefix="benchdog-migrate-"))
    atexit.register(shutil.rmtree, root, ignore_errors=True)
    package = root / MIGRATIONS
    package.mkdir()
    (package / "__init__.py").write_text("")
    for app, directories in SOURCES.items():
        (package / app).mkdir()
        for directory in directories:
            for path in sorted(directory.glob("*.py")):
                shutil.copyfile(path, package / app / path.name)
    return root


def database() -> dict[str, Any]:
    if not URL:
        return {}
    url = urlsplit(URL)
    return {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(url.path.lstrip("/")),
            "USER": unquote(url.username or ""),
            "PASSWORD": unquote(url.password or ""),
            "HOST": url.hostname or "",
            "PORT": str(url.port or ""),
            "OPTIONS": {"options": f"-c search_path={SCHEMA}"},
        }
    }


sys.path[:0] = [str(PROJECT), str(golden_migrations())]

settings.configure(
    BASE_DIR=PROJECT,
    INSTALLED_APPS=["shop", "apps.accounts", "benchdog_migrate.django"],
    DATABASES=database(),
    DEFAULT_AUTO_FIELD="django.db.models.BigAutoField",
    MIGRATION_MODULES={app: f"{MIGRATIONS}.{app}" for app in SOURCES},
    USE_TZ=True,
    TIME_ZONE="UTC",
    BENCHDOG_MIGRATE={"HEARTBEAT": False},
)
django.setup()
