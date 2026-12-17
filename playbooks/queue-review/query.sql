-- 客服周会表。单量单位为工单，百分数使用 0 至 100，分母为零时留空。
-- 原创演示数据，采用北京时间。周一零点起，下周一零点止，左闭右开。
-- PostgreSQL 和 SQLite 通用。时间列须为统一格式的本地时间文本。
WITH
period_info(week_start, cutoff) AS (
    VALUES ('2026-12-07 00:00:00', '2026-12-14 00:00:00')
),
tickets(ticket_id, business_line, opened_at, first_due_at, first_replied_at, closed_at) AS (
    -- BEGIN SAMPLE
    VALUES
    ('R001','售后退换','2026-12-04 09:00:00','2026-12-04 10:00:00',NULL,NULL),
    ('R002','售后退换','2026-12-06 18:00:00','2026-12-06 19:00:00','2026-12-14 00:10:00','2026-12-14 00:45:00'),
    ('R003','售后退换','2026-12-06 10:00:00','2026-12-06 11:00:00','2026-12-06 10:50:00','2026-12-07 00:00:00'),
    ('R004','售后退换','2026-12-07 00:00:00','2026-12-07 01:00:00','2026-12-07 01:00:00','2026-12-08 10:00:00'),
    ('R005','售后退换','2026-12-10 12:00:00','2026-12-10 13:00:00','2026-12-10 12:15:00','2026-12-13 11:00:00'),
    ('R006','售后退换','2026-12-13 23:10:00','2026-12-14 00:10:00',NULL,NULL),
    ('D001','订阅计费','2026-12-06 12:00:00','2026-12-06 13:00:00','2026-12-06 12:10:00','2026-12-08 11:00:00'),
    ('D002','订阅计费','2026-12-08 11:00:00','2026-12-08 12:00:00','2026-12-08 11:15:00','2026-12-09 09:00:00'),
    ('D003','订阅计费','2026-12-10 12:00:00','2026-12-10 13:00:00','2026-12-10 13:04:00','2026-12-11 09:00:00'),
    ('D004','订阅计费','2026-12-11 12:00:00','2026-12-11 13:00:00','2026-12-11 12:20:00',NULL),
    ('D005','订阅计费','2026-12-13 12:00:00','2026-12-13 13:00:00',NULL,NULL),
    ('S001','门店咨询','2026-12-13 23:00:00','2026-12-14 00:00:00','2026-12-13 23:11:00','2026-12-13 23:48:00'),
    ('S002','门店咨询','2026-12-13 23:30:00','2026-12-14 00:30:00',NULL,NULL)
    -- END SAMPLE
),
-- 期初之前已经结案、截止后才创建的工单与本次复盘无关。
snapshot AS (
    SELECT t.ticket_id, COALESCE(NULLIF(TRIM(t.business_line), ''), '未分配') AS team,
           p.week_start, p.cutoff, t.opened_at, t.first_due_at,
           CASE WHEN t.first_replied_at < p.cutoff THEN t.first_replied_at END AS reply_seen,
           CASE WHEN t.closed_at < p.cutoff THEN t.closed_at END AS close_seen
    FROM tickets AS t CROSS JOIN period_info AS p
    WHERE t.opened_at < p.cutoff
      AND (t.closed_at IS NULL OR t.closed_at >= p.week_start)
),
flags AS (
    SELECT s.*,
           CASE WHEN opened_at >= week_start THEN 1 ELSE 0 END AS new_ticket,
           CASE WHEN close_seen IS NULL THEN 1 ELSE 0 END AS still_open,
           CASE WHEN close_seen IS NULL AND reply_seen IS NULL AND first_due_at < cutoff
                THEN 1 ELSE 0 END AS waiting_overdue,
           CASE WHEN opened_at >= week_start AND first_due_at < cutoff
                THEN 1 ELSE 0 END AS eligible,
           CASE WHEN opened_at >= week_start AND first_due_at < cutoff
                     AND reply_seen <= first_due_at
                THEN 1 ELSE 0 END AS on_time
    FROM snapshot AS s
)
SELECT team AS "业务线",
       SUM(waiting_overdue) AS "超时未首响_单",
       SUM(still_open) AS "期末未结案_单",
       ROUND(100.0 * SUM(on_time) / NULLIF(SUM(eligible), 0), 1) AS "新单首响达标率_pct",
       SUM(on_time) AS "新单首响达标_单",
       SUM(eligible) AS "新单已到期_单",
       SUM(new_ticket) AS "本周新收_单",
       SUM(1 - still_open) AS "本周结案_单",
       SUM(1 - new_ticket) AS "期初未结案_单",
       SUM(CASE WHEN new_ticket = 1 AND first_due_at >= cutoff THEN 1 ELSE 0 END) AS "新单未到期_单",
       SUM(CASE WHEN new_ticket = 1 AND first_due_at IS NULL THEN 1 ELSE 0 END) AS "新单缺时限_单",
       week_start AS "北京周起_含", cutoff AS "北京截止_不含"
FROM flags
GROUP BY team, week_start, cutoff
ORDER BY SUM(waiting_overdue) DESC, SUM(still_open) DESC, team;
