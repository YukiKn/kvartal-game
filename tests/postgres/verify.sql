SELECT state::jsonb->>'status' AS status, count(*) FROM kvartal_game_rooms GROUP BY 1;
SELECT count(*) AS missing_history FROM kvartal_auth_stat_events e
LEFT JOIN kvartal_match_history h USING(event_id,user_id)
WHERE h.event_id IS NULL OR h.game<>e.game OR h.won<>e.won;
WITH actual AS (
  SELECT user_id,game,count(*) AS played,count(*) FILTER (WHERE won) AS wins
  FROM kvartal_auth_stat_events GROUP BY user_id,game
)
SELECT count(*) AS inconsistent FROM actual a
FULL JOIN kvartal_auth_game_stats s USING(user_id,game)
WHERE (a.played,a.wins) IS DISTINCT FROM (s.played,s.wins);
