CREATE TABLE IF NOT EXISTS messaging_settings(id INTEGER PRIMARY KEY CHECK(id=1), config BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, channel TEXT NOT NULL, receipt TEXT NOT NULL,
 phone TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
 state TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt INTEGER NOT NULL DEFAULT 0, result TEXT,
 UNIQUE(kind,receipt,event)
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(state,next_attempt);
CREATE TRIGGER IF NOT EXISTS member_deactivated AFTER UPDATE ON Members
WHEN json_extract(NEW.payload,'$.inactive')
BEGIN
 UPDATE outbox SET state='skipped',result='Member deactivated'
 WHERE state IN ('queued','retry','failed','unknown') AND receipt IN (SELECT id FROM Receipts WHERE mid=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS inactive_enrollment BEFORE INSERT ON Receipts
WHEN NOT EXISTS(SELECT 1 FROM Receipts WHERE id=NEW.id)
 AND EXISTS(SELECT 1 FROM Members WHERE id=NEW.mid AND json_extract(payload,'$.inactive'))
BEGIN SELECT RAISE(ABORT,'Member deactivated'); END;
CREATE TRIGGER IF NOT EXISTS inactive_visit BEFORE INSERT ON Attendance
WHEN NOT EXISTS(SELECT 1 FROM Attendance WHERE id=NEW.id)
 AND EXISTS(SELECT 1 FROM Members WHERE id=NEW.mid AND json_extract(payload,'$.inactive'))
BEGIN SELECT RAISE(ABORT,'Member deactivated'); END;
-- A fresh installation has no enabled channels. Manual events never become paid jobs.
CREATE TABLE IF NOT EXISTS automatic_channels(channel TEXT PRIMARY KEY CHECK(channel IN ('WhatsApp','SMS')));
CREATE TRIGGER IF NOT EXISTS only_automatic_messages BEFORE INSERT ON outbox
WHEN NOT EXISTS (SELECT 1 FROM automatic_channels WHERE channel=NEW.channel)
BEGIN
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS welcome_message AFTER INSERT ON Receipts
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 SELECT CASE WHEN EXISTS(SELECT 1 FROM Receipts r WHERE r.mid=NEW.mid AND r.course=NEW.course
   AND r.id<>NEW.id AND NOT coalesce(json_extract(r.payload,'$.cancel'),0)) THEN 'renewal' ELSE 'welcome' END,
 'WhatsApp',NEW.id,m.phone,NEW.id FROM Members m
 WHERE m.id=NEW.mid AND length(m.phone)=13 AND m.phone GLOB '+91*' AND substr(m.phone,4) NOT GLOB '*[^0-9]*'
 AND NEW.end>=date('now','+330 minutes');
END;
CREATE TRIGGER IF NOT EXISTS attendance_message AFTER INSERT ON Attendance
WHEN NEW.receipt IS NOT NULL AND json_extract(NEW.payload,'$.smsRemaining') IS NOT NULL
 AND json_extract(NEW.payload,'$.sourceCourse') IS NULL
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 SELECT 'attendance','SMS',NEW.receipt,m.phone,NEW.id FROM Members m
 WHERE m.id=NEW.mid AND length(m.phone)=13 AND m.phone GLOB '+91*'
 AND substr(m.phone,4) NOT GLOB '*[^0-9]*';
END;
CREATE TRIGGER IF NOT EXISTS withdraw_permission AFTER UPDATE ON Members
BEGIN
 UPDATE outbox SET state='skipped',result='Contact or permission changed'
 WHERE state IN ('queued','retry','failed') AND receipt IN (SELECT id FROM Receipts WHERE mid=NEW.id)
 AND (phone IS NOT NEW.phone OR (kind='reminder' AND phone IS NOT json_extract(NEW.payload,'$.smsConsent')));
END;
CREATE VIEW IF NOT EXISTS message_context AS
 SELECT o.id,o.channel,o.kind,o.phone,o.event,o.attempts,o.receipt,r.mid,m.name,c.name AS course,
 r.start,r.end,json_extract(r.payload,'$.slot') AS slot,r.sessions,
 coalesce((SELECT json_extract(a.payload,'$.smsRemaining') FROM Attendance a
           WHERE o.kind='attendance' AND a.id=o.event AND a.receipt=r.id),
          r.sessions-(SELECT count(*) FROM Attendance a WHERE a.receipt=r.id)) AS remaining,
 CAST(julianday(r.end)-julianday(date('now','+330 minutes')) AS INTEGER) AS days,
 CASE WHEN o.kind='expired' OR (o.kind='reminder' AND o.channel<>'SMS') THEN 'WhatsApp reminders disabled'
 WHEN m.phone IS NOT o.phone OR (o.kind='reminder' AND o.phone IS NOT json_extract(m.payload,'$.smsConsent'))
 THEN 'Contact or permission changed'
 WHEN json_extract(r.payload,'$.cancel') THEN 'Cancelled enrollment'
 WHEN o.kind='attendance' AND NOT EXISTS(SELECT 1 FROM Attendance a WHERE a.id=o.event AND a.receipt=o.receipt) THEN 'Removed attendance'
 WHEN o.kind IN ('welcome','renewal') AND r.end<date('now','+330 minutes') THEN 'Enrollment ended'
 WHEN o.kind IN ('reminder','expired') AND (o.event<>r.end||':'||date('now','+330 minutes') OR EXISTS(
 SELECT 1 FROM Receipts n WHERE n.mid=r.mid AND n.course=r.course AND n.end>r.end AND NOT coalesce(json_extract(n.payload,'$.cancel'),0)))
 THEN 'Reminder outdated' END AS skip
 FROM outbox o JOIN Receipts r ON r.id=o.receipt JOIN Members m ON m.id=r.mid JOIN Courses c ON c.id=r.course;
