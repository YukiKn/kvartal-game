# Rollback readiness backport

Base 1890fcffdec0c7f42c235f94b01ff4b6675f0ab3 plus the health routes and bounded storage checks.

The previous release returns 404 on /health/ready. This backport exposes /health/live and /health/ready, using the same checks as RC1. Do not deploy this branch automatically. The base predates the RC1 security and persistence fixes. A successful startup and unchanged lobby do not establish compatibility for all active matches, sessions or security controls.

Local evidence: PostgreSQL 18.7 with TLS 1.3, candidate then backport then candidate on the same disposable database. Readiness returned 200 JSON on the backport and the synthetic lobby remained unchanged. Locked storage returned 503 on RC1 and recovered after release. No production data was accessed.

From a clean RC1 checkout run node tests/postgres/release.mjs PATH_TO_BUILT_BACKPORT with PG_BIN and OpenSSL available. Before any production rollback, verify active matches, permissions, session revocation, schema compatibility and the full staging transition. Keep a current backup and one active game process. Prefer a forward fix if the backport fails these checks.
