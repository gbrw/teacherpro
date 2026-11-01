-- 0054 changed plan values with plain UPDATEs, but subscription_plans and plan_features FORCE row-level security and the
-- migrating owner has no policy on them, so on the hosted database those UPDATEs matched no rows (the function changes
-- did apply). This repeats the value changes through a policy that exists only inside this migration's transaction.
CREATE POLICY migration_0055 ON subscription_plans TO CURRENT_USER USING(true) WITH CHECK(true);
CREATE POLICY migration_0055 ON plan_features TO CURRENT_USER USING(true) WITH CHECK(true);

UPDATE plan_features f SET enabled=true,limit_value=NULL
 FROM subscription_plans p
 WHERE p.id=f.plan_id AND p.code IN('exams_1m','exams_12m') AND f.feature_key IN('grades','advanced_reports','advanced_analytics');

UPDATE subscription_plans SET max_sections=CASE
  WHEN code='free' THEN 10
  WHEN code ~ '^(grades|basic|subscription)_' THEN 15
  WHEN code ~ '^(exams|plus)_' OR code='trial' THEN 20
  WHEN code ~ '^pro_' THEN 30 END
 WHERE max_sections IS NULL;
UPDATE plan_features f SET limit_value=p.max_sections
 FROM subscription_plans p
 WHERE p.id=f.plan_id AND f.feature_key='max_classes' AND p.max_sections IS NOT NULL AND f.limit_value<p.max_sections;

DROP POLICY migration_0055 ON subscription_plans;
DROP POLICY migration_0055 ON plan_features;
