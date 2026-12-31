-- Pairs of exercises done as a superset in this workout, as JSON: [[exercise_id, exercise_id], ...]. NULL means none.
ALTER TABLE workouts ADD COLUMN supersets TEXT;
