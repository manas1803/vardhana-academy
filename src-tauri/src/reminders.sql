WITH periods AS (
 SELECT r.id,r.mid,r.end,m.payload,m.phone,CAST(julianday(r.end)-julianday(date('now','+330 minutes')) AS INTEGER) AS d
 FROM Receipts r JOIN Members m ON m.id=r.mid
 WHERE r.start<=date('now','+330 minutes') AND NOT coalesce(json_extract(r.payload,'$.cancel'),0)
 AND NOT coalesce(json_extract(m.payload,'$.inactive'),0)
 AND NOT EXISTS(SELECT 1 FROM Receipts n WHERE n.mid=r.mid AND n.course=r.course AND n.end>r.end AND NOT coalesce(json_extract(n.payload,'$.cancel'),0))
)
INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
SELECT 'reminder','SMS',id,phone,end||':'||date('now','+330 minutes') FROM periods
 WHERE d>=0 AND phone=json_extract(payload,'$.smsConsent')
 AND strftime('%H','now','+330 minutes')>=?;
