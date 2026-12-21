PRAGMA foreign_keys=ON;
BEGIN;
CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), meta TEXT NOT NULL CHECK(json_valid(meta)));
CREATE TABLE IF NOT EXISTS sources (file TEXT PRIMARY KEY, sha256 TEXT NOT NULL, headers TEXT NOT NULL, records INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS source_rows (file TEXT REFERENCES sources(file), line INTEGER, cells TEXT NOT NULL CHECK(json_valid(cells)), PRIMARY KEY(file,line));
CREATE TABLE IF NOT EXISTS Members (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL,
  gender TEXT GENERATED ALWAYS AS (json_extract(payload,'$.gender')) VIRTUAL,
  date TEXT GENERATED ALWAYS AS (json_extract(payload,'$.date')) VIRTUAL,
  snapshotEnd TEXT GENERATED ALWAYS AS (json_extract(payload,'$.snapshotEnd')) VIRTUAL,
  snapshotStatus TEXT GENERATED ALWAYS AS (json_extract(payload,'$.snapshotStatus')) VIRTUAL,
  snapshotBalance NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.snapshotBalance')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Staff (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  role TEXT GENERATED ALWAYS AS (json_extract(payload,'$.role')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Courses (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  days NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.days')) VIRTUAL,
  sessions NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.sessions')) VIRTUAL,
  fees NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.fees')) VIRTUAL,
  status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Users (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  login TEXT GENERATED ALWAYS AS (json_extract(payload,'$.login')) VIRTUAL UNIQUE,
  role TEXT GENERATED ALWAYS AS (json_extract(payload,'$.role')) VIRTUAL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Enquiries (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL,
  course TEXT GENERATED ALWAYS AS (json_extract(payload,'$.course')) VIRTUAL REFERENCES Courses(id),
  mid TEXT GENERATED ALWAYS AS (json_extract(payload,'$.mid')) VIRTUAL REFERENCES Members(id),
  follow TEXT GENERATED ALWAYS AS (json_extract(payload,'$.follow')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Receipts (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  mid TEXT GENERATED ALWAYS AS (json_extract(payload,'$.mid')) VIRTUAL REFERENCES Members(id) NOT NULL,
  course TEXT GENERATED ALWAYS AS (json_extract(payload,'$.course')) VIRTUAL REFERENCES Courses(id),
  teacher TEXT GENERATED ALWAYS AS (json_extract(payload,'$.teacher')) VIRTUAL REFERENCES Staff(id),
  start TEXT GENERATED ALWAYS AS (json_extract(payload,'$.start')) VIRTUAL,
  end TEXT GENERATED ALWAYS AS (json_extract(payload,'$.end')) VIRTUAL,
  sessions NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.sessions')) VIRTUAL,
  total NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.total')) VIRTUAL,
  UNIQUE(id,mid)
);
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
  UNIQUE(mid,date),
  FOREIGN KEY(receipt,mid) REFERENCES Receipts(id,mid)
);
CREATE TABLE IF NOT EXISTS Company (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Sales (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  phone TEXT GENERATED ALWAYS AS (json_extract(payload,'$.phone')) VIRTUAL,
  date TEXT GENERATED ALWAYS AS (json_extract(payload,'$.date')) VIRTUAL,
  total NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.total')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Days (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Timings (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Ratings (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS Services (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  name TEXT GENERATED ALWAYS AS (json_extract(payload,'$.name')) VIRTUAL,
  price NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.price')) VIRTUAL
);
CREATE TABLE IF NOT EXISTS BalanceHistory (
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
  mid TEXT GENERATED ALWAYS AS (json_extract(payload,'$.mid')) VIRTUAL REFERENCES Members(id) NOT NULL,
  sourceReceipt TEXT GENERATED ALWAYS AS (json_extract(payload,'$.sourceReceipt')) VIRTUAL,
  date TEXT GENERATED ALWAYS AS (json_extract(payload,'$.date')) VIRTUAL,
  paid NUMERIC GENERATED ALWAYS AS (json_extract(payload,'$.paid')) VIRTUAL,
  executive TEXT GENERATED ALWAYS AS (json_extract(payload,'$.executive')) VIRTUAL
);
CREATE INDEX IF NOT EXISTS visit_period ON Attendance(date,teacher);
CREATE INDEX IF NOT EXISTS visit_receipt ON Attendance(receipt);
CREATE INDEX IF NOT EXISTS member_phone ON Members(phone);
CREATE INDEX IF NOT EXISTS enrollment_member ON Receipts(mid,end);
CREATE VIEW IF NOT EXISTS payments AS
SELECT r.id AS receipt,r.mid,p.key AS installment,p.value ->> 'date' AS date,
CAST(round((p.value ->> 'paid')*100) AS INTEGER) AS paise,p.value ->> 'mode' AS mode,
p.value ->> 'executive' AS executive, 'enrollment' AS origin, json_extract(r.payload,'$.cancel') AS cancelled
FROM Receipts r,json_each(r.payload,'$.payments') p
UNION ALL SELECT sourceReceipt,mid,NULL,date,CAST(round(paid*100) AS INTEGER),NULL,executive,'balance export',NULL FROM BalanceHistory;
PRAGMA user_version=1;
COMMIT;
