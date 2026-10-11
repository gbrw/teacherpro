-- Three plans with their own features and limits, each sold for 1, 3, 6 or 12 months (basic_1m … pro_12m).
-- The earlier single-feature-set offers (subscription_*) are retired when no workspace uses them.
-- Prices, features and limits can be changed later from the central admin panel; existing rows are not overwritten.
-- Membership lets a non-superuser owner pass the bootstrap RLS policies on the plan tables.
GRANT teacherpro_bootstrap TO CURRENT_USER;
DO $$
DECLARE t record;m integer;price integer;BEGIN
 FOR t IN SELECT * FROM (VALUES
  ('basic','الباقة الأساسية',ARRAY[5000,12000,22000,40000],
   jsonb_build_object('export_pdf',true,'export_excel',true,'advanced_reports',false,'academic_rollover',false,'offline_mode',true,'backup_export',true,'advanced_analytics',false),
   jsonb_build_object('max_students',150,'max_classes',5,'max_academic_years',2)),
  ('plus','الباقة المتقدمة',ARRAY[8000,20000,38000,70000],
   jsonb_build_object('export_pdf',true,'export_excel',true,'advanced_reports',true,'academic_rollover',true,'offline_mode',true,'backup_export',true,'advanced_analytics',false),
   jsonb_build_object('max_students',400,'max_classes',15,'max_academic_years',5)),
  ('pro','الباقة الاحترافية',ARRAY[12000,30000,56000,100000],
   jsonb_build_object('export_pdf',true,'export_excel',true,'advanced_reports',true,'academic_rollover',true,'offline_mode',true,'backup_export',true,'advanced_analytics',true),
   jsonb_build_object('max_students',1500,'max_classes',40,'max_academic_years',10))
 ) v(code,name,prices,features,limits) LOOP
  FOR i IN 1..4 LOOP
   m:=(ARRAY[1,3,6,12])[i];price:=t.prices[i];
   IF NOT EXISTS(SELECT 1 FROM subscription_plans WHERE code=t.code||'_'||m||'m') THEN
    PERFORM private.configure_plan(jsonb_build_object('code',t.code||'_'||m||'m','name',t.name||' · '||(ARRAY['شهر','3 أشهر','6 أشهر','سنة'])[i],
     'priceIqd',price,'periodMonths',m,'published',true,'features',t.features,'limits',t.limits));
   END IF;
  END LOOP;
 END LOOP;
 UPDATE subscription_plans p SET published=false,active=false WHERE p.code LIKE 'subscription\_%' AND NOT EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=p.id);
 UPDATE subscription_plans p SET published=false WHERE p.code LIKE 'subscription\_%';
END $$;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;
