-- Run inside the workspace transaction. Keep the same staff number across roles.
PRAGMA defer_foreign_keys=ON;
CREATE TEMP TABLE staff_ids(old_id TEXT PRIMARY KEY, new_id TEXT NOT NULL UNIQUE);
INSERT INTO staff_ids
SELECT id, 'ST' || (
  (SELECT max(99,coalesce(max(CAST(substr(id,3) AS INTEGER)),0)) FROM Staff WHERE id LIKE 'ST%')
  + row_number() OVER (ORDER BY CAST(id AS INTEGER),id)
) || upper(substr(role,1,2))
FROM Staff WHERE id <> '' AND id NOT GLOB '*[^0-9]*';

UPDATE Staff SET payload=json_set(payload,'$.id',
  (SELECT new_id FROM staff_ids WHERE old_id=Staff.id))
WHERE id IN (SELECT old_id FROM staff_ids);
UPDATE Receipts SET payload=json_set(payload,'$.teacher',
  (SELECT new_id FROM staff_ids WHERE old_id=Receipts.teacher))
WHERE teacher IN (SELECT old_id FROM staff_ids);
UPDATE Attendance SET payload=json_set(payload,'$.teacher',
  (SELECT new_id FROM staff_ids WHERE old_id=Attendance.teacher))
WHERE teacher IN (SELECT old_id FROM staff_ids);
UPDATE workspace SET meta=json_set(meta,'$.version',json_extract(meta,'$.version')+1)
WHERE EXISTS(SELECT 1 FROM staff_ids);
DROP TABLE staff_ids;
