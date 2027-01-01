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

CREATE TABLE IF NOT EXISTS StaffAttendance (
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS automatic_channels(channel TEXT PRIMARY KEY CHECK(channel='WhatsApp'));
CREATE TRIGGER IF NOT EXISTS member_welcome AFTER INSERT ON Members
WHEN NEW.payload->>'welcomeOnRegistration'=1 AND length(NEW.phone)=13
 AND NEW.phone GLOB '+91*' AND substr(NEW.phone,4) NOT GLOB '*[^0-9]*'
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 VALUES('welcome','WhatsApp','MB:'||NEW.id,NEW.phone,NEW.id);
END;

CREATE VIEW IF NOT EXISTS package_alerts AS
 SELECT r.id AS receipt,r.mid,m.name,m.phone,c.name AS course,r.end AS event,
 CAST(julianday(r.end)-julianday(date('now','localtime')) AS INTEGER) AS remaining,
 CASE WHEN r.end=date('now','localtime') THEN 'last_day' ELSE 'expiring' END AS kind
 FROM Receipts r JOIN Members m ON m.id=r.mid JOIN Courses c ON c.id=r.course
 WHERE r.end BETWEEN date('now','localtime') AND date('now','localtime','+4 days')
 AND r.start<=date('now','localtime') AND NOT coalesce(r.payload->>'cancel',0)
 AND NOT coalesce(m.payload->>'inactive',0) AND length(m.phone)=13
 AND m.phone GLOB '+91*' AND substr(m.phone,4) NOT GLOB '*[^0-9]*'
 AND r.sessions>(SELECT count(*) FROM Attendance a WHERE a.receipt=r.id);
CREATE TRIGGER IF NOT EXISTS only_automatic_messages BEFORE INSERT ON outbox
WHEN NOT EXISTS (SELECT 1 FROM automatic_channels WHERE channel=NEW.channel)
BEGIN SELECT RAISE(IGNORE); END;

-- Staff IDs can change suffix on a designation change. The numeric portion is permanent.
CREATE TRIGGER IF NOT EXISTS staff_card AFTER INSERT ON Staff
WHEN NEW.id GLOB 'ST[0-9]*' AND length(NEW.phone)=13 AND NEW.phone GLOB '+91*'
 AND substr(NEW.phone,4) NOT GLOB '*[^0-9]*' AND json_extract(NEW.payload,'$.newCard')=1
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 VALUES('staff','WhatsApp','ST:'||substr(NEW.id,3,length(NEW.id)-4),NEW.phone,'staff');
END;
CREATE TRIGGER IF NOT EXISTS enquiry_ack AFTER INSERT ON Enquiries
WHEN length(NEW.phone)=13 AND NEW.phone GLOB '+91*' AND substr(NEW.phone,4) NOT GLOB '*[^0-9]*'
 AND json_extract(NEW.payload,'$.acknowledge')=1
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 VALUES('enquiry','WhatsApp','EN:'||NEW.id,NEW.phone,NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS session_milestone AFTER INSERT ON Attendance
WHEN NEW.receipt IS NOT NULL AND json_extract(NEW.payload,'$.sessionsLeft') BETWEEN 0 AND 4
 AND json_extract(NEW.payload,'$.sourceCourse') IS NULL
BEGIN
 INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
 SELECT CASE WHEN json_extract(NEW.payload,'$.sessionsLeft')=0 THEN 'finished' ELSE 'low' END,
 'WhatsApp',NEW.receipt,m.phone,'milestone' FROM Members m JOIN Receipts r ON r.mid=m.id
 WHERE m.id=NEW.mid AND r.id=NEW.receipt AND length(m.phone)=13 AND m.phone GLOB '+91*'
 AND substr(m.phone,4) NOT GLOB '*[^0-9]*'
 AND (json_extract(NEW.payload,'$.sessionsLeft') IN (0,4)
      OR json_extract(NEW.payload,'$.sessionsLeft')=r.sessions-1);
END;
-- A separate trigger installs on existing databases too. It only updates a
-- previously invalidated row, so trigger execution order does not matter.
CREATE TRIGGER IF NOT EXISTS restore_session_reminder AFTER INSERT ON Attendance
WHEN NEW.receipt IS NOT NULL AND json_extract(NEW.payload,'$.sourceCourse') IS NULL
 AND json_extract(NEW.payload,'$.sessionsLeft') BETWEEN 0 AND 4
BEGIN
 UPDATE outbox SET state='queued',attempts=0,next_attempt=0,result=NULL,created=unixepoch()
 WHERE receipt=NEW.receipt AND event='milestone' AND channel='WhatsApp'
 AND kind=CASE WHEN json_extract(NEW.payload,'$.sessionsLeft')=0 THEN 'finished' ELSE 'low' END
 AND state='skipped'
 AND (result='No longer applicable' -- older queue workers used this generic reason
      OR (kind='low' AND result='Low session alert outdated')
      OR (kind='finished' AND result='Sessions restored'))
 AND EXISTS(SELECT 1 FROM automatic_channels WHERE channel='WhatsApp')
 AND EXISTS(
   SELECT 1 FROM Members m JOIN Receipts r ON r.mid=m.id
   WHERE m.id=NEW.mid AND r.id=NEW.receipt AND m.phone=outbox.phone
   AND NOT coalesce(json_extract(m.payload,'$.inactive'),0)
   AND NOT coalesce(json_extract(r.payload,'$.cancel'),0)
   AND (json_extract(NEW.payload,'$.sessionsLeft') IN (0,4)
        OR json_extract(NEW.payload,'$.sessionsLeft')=r.sessions-1)
   AND r.sessions-(SELECT count(*) FROM Attendance WHERE receipt=r.id)
       =json_extract(NEW.payload,'$.sessionsLeft')
 );
END;
CREATE TRIGGER IF NOT EXISTS withdraw_permission AFTER UPDATE ON Members
BEGIN
 UPDATE outbox SET state='skipped',result='Contact changed'
 WHERE state IN ('queued','retry','failed') AND receipt IN (SELECT id FROM Receipts WHERE mid=NEW.id)
 AND phone IS NOT NEW.phone;
END;
CREATE VIEW IF NOT EXISTS message_context AS
 WITH jobs AS (
 SELECT o.id,o.kind,o.phone,o.attempts,o.receipt,r.mid,m.name,c.name AS course,r.sessions AS package_sessions,
 r.sessions-(SELECT count(*) FROM Attendance a WHERE a.receipt=r.id) AS remaining,
 CASE WHEN m.phone IS NOT o.phone OR json_extract(m.payload,'$.inactive') THEN 'Member or contact changed'
 WHEN json_extract(r.payload,'$.cancel') THEN 'Cancelled enrollment' END AS invalid
 FROM outbox o JOIN Receipts r ON r.id=o.receipt JOIN Members m ON m.id=r.mid
 JOIN Courses c ON c.id=r.course WHERE o.kind IN ('low','finished') AND o.state IN ('queued','sending','retry'))
 SELECT id,kind,phone,attempts,receipt,mid,name,course,remaining,
 CASE WHEN invalid IS NOT NULL THEN invalid
 WHEN kind='low' AND (remaining NOT BETWEEN 1 AND 4 OR remaining=package_sessions) THEN 'Low session alert outdated'
 WHEN kind='finished' AND remaining<>0 THEN 'Sessions restored' END AS skip
 FROM jobs
 UNION ALL
 SELECT o.id,o.kind,o.phone,o.attempts,o.receipt,s.id,s.name,NULL,NULL,
 CASE WHEN s.phone IS NOT o.phone THEN 'Staff contact changed' END
 FROM outbox o JOIN Staff s ON o.receipt='ST:'||substr(s.id,3,length(s.id)-4) WHERE o.kind='staff'
 UNION ALL
 SELECT o.id,o.kind,o.phone,o.attempts,o.receipt,NULL,e.name,NULL,NULL,
 CASE WHEN e.phone IS NOT o.phone THEN 'Enquiry contact changed' END
 FROM outbox o JOIN Enquiries e ON e.id=o.event WHERE o.kind='enquiry';

CREATE VIEW IF NOT EXISTS delivery_context AS
 SELECT * FROM message_context
 UNION ALL
 SELECT o.id,o.kind,o.phone,o.attempts,o.receipt,m.id,m.name,NULL,NULL,
 CASE WHEN m.phone IS NOT o.phone OR m.payload->>'inactive' THEN 'Member or contact changed' END
 FROM outbox o JOIN Members m ON m.id=o.event WHERE o.kind='welcome'
 UNION ALL
 SELECT o.id,o.kind,o.phone,o.attempts,o.receipt,p.mid,p.name,p.course,p.remaining,
 CASE WHEN p.receipt IS NULL THEN 'Package reminder outdated' END
 FROM outbox o LEFT JOIN package_alerts p ON p.receipt=o.receipt AND p.event=o.event
 AND p.kind=o.kind AND p.phone=o.phone WHERE o.kind IN ('expiring','last_day');

-- Registration PDFs are encrypted for the current Windows account.
CREATE TABLE IF NOT EXISTS registration_files(
 job INTEGER PRIMARY KEY REFERENCES outbox(id) ON DELETE CASCADE,
 enrollment TEXT NOT NULL UNIQUE, docs BLOB NOT NULL, sent INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER IF NOT EXISTS release_registration_files AFTER UPDATE OF state ON outbox
WHEN NEW.state IN ('accepted','skipped') AND NEW.kind='welcome'
BEGIN DELETE FROM registration_files WHERE job=NEW.id; END;

-- Reset the delay if a scan was removed and the threshold is reached again.
CREATE TRIGGER IF NOT EXISTS reset_milestone_clock AFTER INSERT ON Attendance
WHEN NEW.receipt IS NOT NULL AND NEW.payload->>'sourceCourse' IS NULL
 AND NEW.payload->>'sessionsLeft' BETWEEN 0 AND 4
BEGIN
 UPDATE outbox SET created=unixepoch()
 WHERE receipt=NEW.receipt AND event='milestone' AND state IN ('queued','retry')
 AND kind=CASE WHEN NEW.payload->>'sessionsLeft'=0 THEN 'finished' ELSE 'low' END
 AND (NEW.payload->>'sessionsLeft' IN (0,4) OR NEW.payload->>'sessionsLeft'=(SELECT sessions-1 FROM Receipts WHERE id=NEW.receipt));
END;
