# Vardhana Academy • Local database

## On this computer

Open Vardhana and sign in with the existing account. Overview → Imported snapshot shows the historical balances. Attendance and Instructor report default to today. Select dates between 18 February and 20 December 2026 to see the supplied history. The original spreadsheets are unchanged.

The live file is `%LOCALAPPDATA%\com.vardhana.academy\academy.sqlite3`. Desktop builds share this file under the same Windows account. Only open one copy at a time. The web preview is isolated. The database is unencrypted and includes contact details and historical source values. Limit access and transfer using encrypted storage. Keep a separate backup before upgrades.

## Install on a new Windows x64 computer

For a first installation from the supplied exports, extract Vardhana-data.zip. Run Prepare-database.cmd once, then run the separate Windows installer and create the first administrator. This utility copies the snapshot without replacing an existing database. For a live transfer or manual installation, follow the steps below.

1. Choose **one** source. The enclosed `Vardhana.sqlite3` is a snapshot of the four exports, without logins. To move the live workspace with its current logins and later changes, close Vardhana and copy the live file instead.
2. Before opening Vardhana on the destination, open File Explorer and type `%LOCALAPPDATA%`. Create the folder `com.vardhana.academy` if missing. Copy the chosen file there with the exact name `academy.sqlite3`. Enable file extensions to check the name. If a database already exists, stop and back it up. Do not overwrite it or combine files manually.
3. Run the new Vardhana Windows installer. SQLite is bundled. No server, Python, or Excel installation is needed.
4. Open Vardhana. For the snapshot, create the first administrator with ID AD100. For a live copy, sign in with the existing account. Confirm Members shows 1,797 records for the supplied snapshot. For a completely empty academy, skip copying the database before first launch.

Copying a database is a point-in-time transfer. Different computers do not synchronize. If the app was interrupted during a save, reopen it and close normally before taking a backup. Do not copy a live file with a pending journal.

## Source coverage and interpretation

| Workbook | Data rows | Handling |
| --- | ---: | --- |
| ActiveDeactiveMember.xlsx | 179 | All marked active in the report. One phone value of zero treated as missing. One balance of ₹4,000 retained separately. |
| EnrollmentDetails.xlsx | 2 | Receipts 2840 and 2841, 14 sessions each with 13 left. Payment total ₹9,000. |
| BalancePayment.xlsx | 7 | ₹15,500 paid. Original enrollment receipts absent. No inferred outstanding amounts. |
| AttendenceDetails.xlsx | 18,169 | All visits retained including check-in times and 782 available check-out times. |

There are 1,797 distinct member IDs, 183 usable contact numbers, 8 instructors, and 1 documented course. The next MID is 2188 and next receipt is 2842. Members are matched by ID. The member report takes priority over enrollment and payment names, followed by the latest attendance spelling. The stored source values remain available for review. Phone numbers use +91. Image paths are source references, not transferred images.

The attendance column marked Course ID contains 1,888 values. Only two records match the supplied enrollment receipt, member, period, instructor and session count. The remaining 18,167 visits have a null receipt and retain their source reference. They do not reduce future session allowances. Obtain the complete historical enrollment export to reconcile remaining sessions, active memberships and balances. One source reference appears against more than one member. Do not join on that field alone.

## Technical notes

[View the relationship diagram](relationships.svg) and [SQLite DDL](schema.sql). Application tables retain the original app record as JSON with indexed, generated relational columns. Foreign keys and unique constraints check relationships and daily attendance. The payments view expands receipt installments and combines them with historical payments in integer paise. For reporting, check origin and cancellation. The workspace row tracks counters and revision. Desktop saves use transactions and reject stale revisions. The source archive includes file hashes, headers and nonempty cell values by original Excel row number.

The import script targets these four specific Sheet1 layouts and checks expected coverage. It is not a generic Excel importer. From the project root with Python 3.12, use `python database/import_academy.py <workbook-folder> <new-output.sqlite3>` to reconstruct a separate snapshot. The script refuses existing outputs. The snapshot contains no administrator credentials. Never commit personal databases to version control.

## FewTablesForDbDesign supplement

The refreshed snapshot includes ten staff and ten sales services. The two staff screenshots were matched by row order. Blank dates and unavailable emails are left unset. Prices and names follow the screenshots.

| Reference table | Rows | Purpose |
|---|---:|---|
| LegacyProfiles | 10 | Old usernames, names, roles and phones for review. No login access or passwords. |
| LegacyPackages | 22 | Complete visible package rows with original duration labels, fees and discounts. Session counts need verification before enrollment. |
| PendingServices | 1 | Truncated service name with its visible price. |

For a newly rebuilt spreadsheet snapshot, run `python database/import_reference.py database/Vardhana.sqlite3` from the project root with the private transcription beside the script. This creates a backup and skips an already imported supplement. The prepared snapshot already includes the supplement.

## Backup and recovery

Open Administration > Backup & Restore as an administrator on Windows. With an admin account set up, the first launch creates a verified backup. The next runs on the first launch at least seven calendar days later. Files include the local date and time, for example `Vardhana_2026-12-29_09-30-00.000_weekly.sqlite3`. The default folder belongs to the current Windows account at %LOCALAPPDATA%\com.vardhana.academy\Backups. The default folder retains 30 weekly copies plus older daily, manual and pre-restore files. The Overview warns administrators when a weekly backup fails. Custom folders must already exist and are not pruned. Changing the destination creates a copy in it and leaves existing backups where they were. Use the default folder by saving a blank folder path. Protect these files as carefully as the live database and keep a separate off-device copy.

To make an immediate snapshot, enter the current administrator password and click Create backup. To recover, close other instances, choose Restore on the required row, enter the current administrator password and confirm. This replaces the entire workspace, including user accounts, from the selected file. A verified before-restore file is written to the default local folder first. Use the credentials from the restored copy to sign in again. Automatic WhatsApp delivery pauses and pending jobs are skipped to avoid sending stale messages. Check credentials and settings before enabling delivery again.

Only restore trusted, app-generated backups. To use a copy from a different folder, place it in the configured backup folder with its original Vardhana_*.sqlite3 name and refresh the list. If the app cannot open the live database, follow the closed-app transfer steps above with a verified copy and preserve the damaged database separately. The backup folder preference belongs to this Windows installation.

## Desktop performance and verification

On opening an existing workspace, SQLite creates missing indexes automatically. Member check-in validates the MID, card, date and eligible receipts inside a transaction. Only matching receipts are counted against attendance. A successful scan inserts one visit, advances the workspace counters and runs the existing message trigger atomically. A stale workspace or failed insert rolls back the transaction.

The desktop loads attendance summaries instead of visit history at startup. Members and Attendance request pages of eight rows. Excel export requests all matching rows. Slot overview requests a day and prior usage counts. Instructor report requests the selected date range. Sales report requests daily collections grouped by source and executive, with separate transaction counts.

Member profiles without image data and enrollment details remain in memory for lookups and forms. Photos are requested for visible profiles and cards. New portrait uploads use JPEG at up to 640 pixels on the longest side. Existing photos are preserved. Smaller tables including staff attendance still use the in-memory list workflow. Browser previews use IndexedDB.

From the repository root, run `cargo test --offline --manifest-path src-tauri/Cargo.toml --lib visits::tests -- --nocapture` for the synthetic SQLite test. Its timing is for a transaction on an open in-memory connection. It excludes disk, scanner, IPC and UI latency. With the preview running at QA_URL or localhost port 5188, `node .qa/compact.cjs` tests paging, export and repeated scans against a simulated desktop bridge.
