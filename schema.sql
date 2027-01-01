-- Run once in the Cloudflare D1 console for the PLANNER_DB binding.
CREATE TABLE IF NOT EXISTS crawler_requests (
  day TEXT NOT NULL, agent TEXT NOT NULL, path TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (day, agent, path)
);
CREATE TABLE IF NOT EXISTS guestbook (
  id INTEGER PRIMARY KEY,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  agent TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS guestbook_date ON guestbook(created);
CREATE TABLE IF NOT EXISTS intake_limits (
  bucket TEXT PRIMARY KEY, day TEXT NOT NULL, hits INTEGER NOT NULL
);
CREATE VIEW IF NOT EXISTS recent_crawlers AS
  SELECT day, agent, SUM(requests) AS requests,
         SUM(CASE WHEN path = '/' THEN requests ELSE 0 END) AS homepage_requests
    FROM crawler_requests WHERE day >= date('now', '-29 days')
   GROUP BY day, agent ORDER BY day DESC, requests DESC;
