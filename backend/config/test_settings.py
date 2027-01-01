import os

os.environ.setdefault('DATABASE_URL', 'sqlite:///:memory:')
os.environ.setdefault('DB_SSL_REQUIRE', 'False')

from .settings import *  # noqa: F401,F403

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': ':memory:',
    }
}

# core.0007_slotbatch uses PostgreSQL-only DDL (BIGSERIAL/TIMESTAMPTZ) in RunSQL;
# create core tables directly from models for fast local SQLite test runs.
MIGRATION_MODULES = {
    'core': None,
}

# Disable HTTPS redirect only inside test client runs; production config.settings defaults True.
SECURE_SSL_REDIRECT = False

