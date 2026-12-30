# Stage 2.19 — Backup and controlled recovery

- Added owner-only backup inventory and API endpoints under `/api/backups`.
- Added PostgreSQL custom-format dumps through `pg_dump`, with arguments passed without a shell, private backup directory permissions, restrictive file permissions, temporary-file atomic rename, and non-empty-file validation.
- Added backup listing, download, structural verification through `pg_restore --list`, and configurable retention (`BACKUP_RETENTION`, default 14).
- Added CLI backup command (`npm run backup`) for OS scheduler integration.
- Added offline restore command (`npm run backup:restore -- <filename>`). Restore requires the app to be stopped and an exact `NOBATINO_RESTORE_CONFIRM="RESTORE <database>"` confirmation; it uses `--exit-on-error` and does not expose database credentials in logs.
- Added `system_backups` metadata table and audit events for owner actions.

## Operational notes

Run `npm run db:init` to create the metadata table. Install PostgreSQL client utilities (`pg_dump`, `pg_restore`) on the server. Schedule `npm run backup` with Windows Task Scheduler or cron; for multi-instance deployments, schedule it on one designated host only. Keep an additional encrypted/off-site copy: retention on the same server is not disaster recovery.

Restore is deliberately an offline CLI operation, not a web-panel button. Stop the Nobatino service and prevent application connections before restoring. Test restoration on a separate staging database before production use.

## Verification boundary

Automated unit tests cover filename/path validation and connection-string parsing. PostgreSQL dump, restore, permissions on the target operating system, and scheduler execution require environment-specific integration testing and are not represented as tested here.
