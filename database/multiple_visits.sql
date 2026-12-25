DROP VIEW IF EXISTS message_context;
ALTER TABLE Attendance RENAME TO old_attendance;
CREATE TABLE IF NOT EXISTS Attendance (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  mid TEXT GENERATED ALWAYS AS (json_extract(payload,'$.mid')) VIRTUAL REFERENCES Members(id) NOT NULL,
  receipt TEXT GENERATED ALWAYS AS (json_extract(payload,'$.receipt')) VIRTUAL,
  teacher TEXT GENERATED ALWAYS AS (json_extract(payload,'$.teacher')) VIRTUAL REFERENCES Staff(id),
  date TEXT GENERATED ALWAYS AS (json_extract(payload,'$.date')) VIRTUAL,
  inTime TEXT GENERATED ALWAYS AS (json_extract(payload,'$.inTime')) VIRTUAL,
  outTime TEXT GENERATED ALWAYS AS (json_extract(payload,'$.outTime')) VIRTUAL,
  sourceCourse TEXT GENERATED ALWAYS AS (json_extract(payload,'$.sourceCourse')) VIRTUAL,
  remaining NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.remaining')) VIRTUAL,
  FOREIGN KEY(receipt,mid) REFERENCES Receipts(id,mid)
);
INSERT INTO Attendance(payload) SELECT payload FROM old_attendance;
DROP TABLE old_attendance;
CREATE INDEX visit_period ON Attendance(date,teacher);
CREATE INDEX visit_receipt ON Attendance(receipt);
PRAGMA user_version=2;
