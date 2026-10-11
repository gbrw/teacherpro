-- User-approved introductory IQD prices; do not overwrite previously priced offers.
-- Membership lets a non-superuser owner pass the bootstrap RLS policy on plan_features.
GRANT teacherpro_bootstrap TO CURRENT_USER;
DO $$
DECLARE offer record;pid uuid;BEGIN
 FOR offer IN SELECT * FROM (VALUES('subscription_1m','شهري',1,5000),('subscription_3m','3 أشهر',3,12000),('subscription_6m','6 أشهر',6,21000),('subscription_12m','سنوي',12,36000)) v(code,name,months,price) LOOP
 IF EXISTS(SELECT 1 FROM subscription_plans WHERE code=offer.code AND price_iqd IS NULL) THEN
 PERFORM private.configure_plan(jsonb_build_object('code',offer.code,'name',offer.name,'priceIqd',offer.price,'periodMonths',offer.months,'published',true,
 'features',jsonb_build_object('export_pdf',true,'export_excel',true,'advanced_reports',true,'academic_rollover',true,'offline_mode',true,'backup_export',false,'advanced_analytics',true),
 'limits',jsonb_build_object('max_students',500,'max_classes',20,'max_academic_years',10)));
 END IF;END LOOP;
 SELECT id INTO pid FROM subscription_plans WHERE code='trial';
 INSERT INTO plan_features(plan_id,feature_key,enabled) SELECT pid,v.key,v.enabled FROM (VALUES('export_pdf',true),('export_excel',true),('advanced_reports',true),('academic_rollover',true),('offline_mode',true),('backup_export',false),('advanced_analytics',true)) v(key,enabled) ON CONFLICT(plan_id,feature_key) DO NOTHING;
END $$;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;
