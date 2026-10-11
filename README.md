# TeacherPro Web

تحديث 2026-10-09: بطلب المستخدم، أُضيفت [تجربة محلية ببيانات وهمية](docs/local-demo.md) على `/demo`، وزر دخول تجريبي في صفحات الحسابات. البيانات مؤقتة ولا تنشئ حساب Supabase أو تُكتب إلى Neon. مفعّلة في `.env.local` المحلية فقط، ومعطّلة افتراضيًا في `.env.example` وعلى Vercel.

منصة مستقلة في `E:\teacher\teacherpro`. التطبيق القديم في `E:\teacher\teacher` لم يُعدَّل في هذه المرحلة.

## نطاق المنصة الحالي

Next.js App Router 16.4، React 19.3، TypeScript strict، Tailwind 4، مكونات shadcn-compatible، Cairo محلي مع ترخيصه داخل الحزمة، ترجمة عربية مركزية، RTL متجاوب، light/dark. صفحات البداية والدخول والتسجيل والاستعادة، ومعالج إنشاء المدرسة والسنة والمواد والصفوف والشعب، ولوحة لبيانات مساحة العمل الفعلية.

المصادقة تستخدم Supabase SSR/PKCE والتحقق الخادمي عبر getUser. البيانات في PostgreSQL/Neon مع transaction-local actor context، أدوار غير مالكة وENABLE/FORCE RLS، ومعالج onboarding ذري وقابل لإعادة المحاولة، واشتراك أول تجريبي ثابت لمدة 3 أشهر تقويمية. لا كلمات مرور حسابات محلية ولا حساب إدارة افتراضي. بيانات صفحات demo وهمية ومعزولة عن الخدمات.

أُنجزت محليًا إدارة الطلاب والدرجات والحضور والترحيل والتقارير وPWA والمزامنة والدفع التجريبي والإدارة المركزية ومراجعة الأمان والوصول. تجهيز CI والنشر موثق في المرحلة 12؛ التشغيل السحابي والدفع الحي والنسخ الاحتياطي وحذف الحساب لم تكتمل.

## تشغيل محلي

Node 24 (التحقق الحالي استخدم 24.20.0)، وpnpm 11.25. جميع الاعتمادات مثبتة بإصدارات محددة، مع pnpm-lock.yaml.

```powershell
cd E:\teacher\teacherpro
pnpm install --frozen-lockfile
pnpm dev
```

افتح `http://localhost:3000`. دون إعداد الخدمات تظهر الصفحات العامة وحالة إعداد واضحة، وتكون عمليات الحساب والبيانات مغلقة. لا يلزم وضع أسرار لعرض التصميم. لبناء نسخة الإنتاج المحلية: `pnpm build` ثم `pnpm start`.

## ربط الخدمات

1. أنشئ مشاريع Supabase وNeon منفصلة لكل بيئة. لا تستخدم قاعدة التطبيق القديم أو قاعدة تحتوي بيانات غير مرتبطة. انسخ `.env.example` إلى `.env.local` واملأ القيم محليًا؛ لا تُرسل الأسرار في المحادثة ولا تضعها في Git.
2. اضبط `APP_URL` على الأصل الفعلي. ضع URL والمفتاح publishable من Supabase. لا يلزم service_role لهذه المرحلة، ولا يوجد مكان له في حزمة المتصفح.
3. ضع اتصال المالك في `MIGRATION_DATABASE_URL` لتشغيل CLI فقط. مستخدم الهجرة يحتاج إنشاء أدوار وschema وملكية الكائنات. شغّل `pnpm db:migrate` على قاعدة جديدة. migrations تنشئ الأدوار دون كلمات مرور، وتمنع الوراثة وBYPASSRLS. تتحقق الأداة من checksums قبل إعادة تشغيل أي ملف.
4. ولّد كلمة مرور قوية لدور `teacherpro_app` واضبطها عبر إدارة أدوار Neon. هذا إعداد اعتماد وصول؛ كل تغييرات الـschema موجودة في migrations. ضع اتصال هذا الدور فقط في `DATABASE_URL` مع TLS (`sslmode=require` أو تحقق أقوى). لا تستخدم اتصال المالك في التشغيل؛ الخادم يرفضه. guard وbootstrap أدوار NOLOGIN تملك إجراءات ثابتة فقط، ولا يرثها دور التطبيق.
5. أنشئ قيمة عشوائية بطول 32 حرفًا على الأقل لـ`RATE_LIMIT_SECRET`. محدد الطلبات دائم في PostgreSQL، ويحفظ معرفات HMAC، ولا يخزن البريد أو عنوان IP الخام. على Vercel يستخدم عنوان العميل الذي توفره المنصة؛ خارج Vercel توجد حصة مشتركة محافظة إلى أن يُضبط adapter موثوق لمزود الاستضافة.
6. شغّل كل المهاجرات: 0010 و0011 يضبطان التجربة الأولى بثلاثة أشهر والباقات الأربع وأسعارها. لتعديل الحدود فقط: `pnpm db:configure-trial 90 <max_students> <max_classes> <max_academic_years>`. رقم 90 ثابت للتوافق، والحساب الفعلي بالأشهر التقويمية. هذا CLI للمالك فقط؛ فترات الاشتراكات القائمة لا تتغير بأثر رجعي.
7. في Supabase Auth اضبط Site URL وRedirect URLs، ومنها `APP_URL/auth/callback` و`APP_URL/auth/callback?next=/reset-password` للبيئة المناسبة. فعّل تأكيد البريد وسياسة قوة كلمات المرور، وSMTP موثوقًا بدل حدود بريد التطوير.
8. Google/Apple: سجّل بيانات المزود في Supabase، واضبط callback الخاص بـSupabase عند المزود وفق وثائقه، ثم `AUTH_GOOGLE_ENABLED=true` أو `AUTH_APPLE_ENABLED=true`. الأزرار تظهر فقط للمزود المفعّل. إعداد Apple يحتاج حساب المطور وإعدادات Service ID/secret المناسبة؛ لا تتحول هذه العلامة إلى إثبات نجاح OAuth.
9. روابط التأكيد تدعم PKCE `code`. إذا استخدمت قالب token_hash اجعل الرابط يمر عبر `/auth/callback?token_hash={{ .TokenHash }}&type=signup`، وللاستعادة `type=recovery`. أنواع أخرى مرفوضة، ووجهات `next` محصورة في قائمة سماح.

بيانات onboarding كلها في transaction واحدة داخل Neon. هوية Supabase تنشأ قبلها؛ لا ندعي transaction مشتركة بين المزودين. قفل actor وreceipt يمنعان إنشاء مساحة افتراضية ثانية. تغيير محتوى طلب سبق تنفيذه يرجع conflict. بيانات المدرسة لا توضع في localStorage؛ التخزين الحالي للمظهر فقط.

## التحقق

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm test:db
pnpm build
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.cache\playwright"
node node_modules/@playwright/test/cli.js install chromium
pnpm test:e2e
pnpm audit --prod
```

اختبارات `test:db` تنفذ SQL الحقيقي على محرك PostgreSQL المضمّن PGlite، بما فيه الأدوار وRLS وFK والإجراءات؛ ليست mocks، وليست دليلًا على نجاح اتصال Neon أو pooling الشبكي. اختبار `test:rls` مخصص لمثيل PostgreSQL/فرع Neon معزول وفارغ، دون أدوار TeacherPro سابقة، واسم قاعدة ينتهي بـ`_test`. يقرأ `TEST_DATABASE_URL` بصفة مالك اختباري، ويمتنع عن تشغيله على هدف مطابق لقاعدة التطبيق/الهجرة. **ينشئ schema وأدوارًا على هدف الاختبار**؛ لا تستعمل production أو staging. تغييرات fixtures داخل transaction تُلغى في النهاية. مستخدما الاختبار UUIDs اصطناعيان لا حسابا Supabase حقيقيان.

اختبارات E2E المحلية الحالية تتأكد من RTL وعدم تجاوز عرض الهاتف، والتنقل والمظهر، ورفض العمليات عند غياب الخدمات. اختبار تسجيل حساب/OAuth/تهيئة كاملة عبر المزودين يتطلب بيئة staging ولا يُدّعى نجاحه محليًا.

## الأمان والتشغيل

- server-only للدخول إلى قواعد البيانات، مع parameterized queries. لا يُقبل actor_id من المتصفح. يفحص التطبيق عضوية المستخدم وحالة حسابه ومساحته عبر RLS، ويمنع عرض مساحة أخرى عند تغيير URL.
- نفس اتصال PostgreSQL يستخدم BEGIN وset_config(...,true) وقراءات/كتابات العملية وCOMMIT/ROLLBACK. لا سياق هوية دائم في pool. الأسرار لا تُطبع، ولا تُعرض أخطاء SQL أو المزود للمستخدم.
- Mutation APIs تتحقق من Origin، وتحصر نوع وحجم body وصيغته. محدد طلبات دائم؛ رسائل الخطأ موحدة بـcode وrequestId. nonce-based CSP، private/no-store، X-Frame-Options وnosniff، وكوكيز SameSite وSecure عند HTTPS.
- Supabase SSR يحتاج كوكيز يمكن للـSDK إدارتها؛ لا ندعي HttpOnly لجميع كوكيز Supabase، ولا ننسخ tokens إلى IndexedDB. عمليات الخادم تتحقق من المستخدم مستقلًا عن proxy.
- أثناء logout تُلغى الجلسة الحالية ويعاد تحميل مستند الدخول. لا توجد بيانات أكاديمية محلية بعد؛ سياسة cleanup للـOffline تُنفذ في مرحلتها.
- أدوار billing/lifecycle والمنصة الإدارية ستُضاف بإجراءات ومنح مستقلة عند مراحلها؛ لا دور مركزي يتجاوز RLS هنا.
- TypeScript 6 وESLint 9 اختيرا لتوافق إضافات Next الحالية؛ ESLint 10/TypeScript 7 لم تتوافق معها وقت البناء. تحذير انتهاء دعم ESLint 9 مسجل ويلزم تحديث سلسلة lint بمجرد توافق الإضافات؛ فحص الاعتمادات الإنتاجية منفصل.

لا نشر أو دفع حي أو خدمات خارجية تم إعدادها تلقائيًا. راجع [المرحلة الثالثة وحالة التحقق](docs/phase-3.md)، و[المرحلة الثانية](docs/phase-2.md)، و[حالة التحقق الحالية](docs/verification.md) و[العمارة](docs/architecture.md).

## المرحلة الثالثة

إدارة الطلاب وملفاتهم والتحاقاتهم متاحة في `/students` بعد إعداد الخدمات. افتح `/demo/students` محليًا لتجربتها دون حساب، مع استيراد CSV وXLSX وتصديرهما والمعاينة وسياسة التكرار. البيانات التجريبية مؤقتة. [التوثيق وقواعد الحفظ](docs/phase-3.md) يشرحان الهجرة الرابعة والصلاحيات والحدود والاختبارات.

## المرحلة الثانية

إدارة السنوات والمواد والصفوف والشعب متاحة في `/academic` بعد إعداد الخدمات. للتجربة الحالية افتح `/demo/academic?tab=years` على localhost عند تفعيل `ENABLE_LOCAL_DEMO=true`. تستطيع تجربة الإنشاء والتعديل والأرشفة والترتيب وإغلاق السنة وإعادة فتحها، دون حساب أو خدمات خارجية؛ التغييرات التجريبية مؤقتة. التفاصيل والصلاحيات والمهاجرة الثالثة موضحة في [توثيق المرحلة الثانية](docs/phase-2.md).

## المرحلة الرابعة

أُضيف سجل الدرجات والحفظ التلقائي وسياسات الحساب وإدارة الأعمدة. التفاصيل وحدود التحقق في [توثيق المرحلة الرابعة](docs/phase-4.md). التجربة المحلية: http://localhost:3000/demo/grades. للتخزين الحقيقي يلزم تشغيل migration 0005 وإعداد الخدمات.


## المرحلة الخامسة

أُضيفت جلسات الحضور والحفظ التلقائي والملاحظات وتاريخ الطالب وتقارير الفترات. التفاصيل في [توثيق المرحلة الخامسة](docs/phase-5.md). التجربة المحلية: http://localhost:3000/demo/attendance. للتخزين الحقيقي يلزم إعداد الخدمات وتشغيل migration 0006.


## المرحلة السادسة

أُضيف الترحيل الأكاديمي بمعاينة ثابتة، قرارات ووجهات لكل طالب، تأكيد وتنفيذ ذري، وحفظ سجل الدفعات دون نسخ الدرجات أو الحضور. التفاصيل في [توثيق المرحلة السادسة](docs/phase-6.md). التجربة: http://localhost:3000/demo/promotion. للتشغيل الحقيقي أكمل الخدمات وشغّل migration 0007، ثم فعّل academic_rollover صراحة باستخدام أمر db:configure-rollover للمالك.

# المرحلة السابعة — التقارير والإحصائيات

افتح `/demo/reports` للتجربة المحلية، أو `/reports` بعد ربط الخدمات. أُضيفت التقارير الثمانية، وإحصائيات النجاح والدرجات والحضور، وتصدير Excel وCSV، وطباعة A4 عربية قابلة للحفظ PDF من المتصفح. لا يوجد تنزيل PDF مباشر بعد. [تفاصيل المرحلة وحدودها](docs/phase-7-reports.md).

## المرحلة الثامنة — PWA والعمل دون إنترنت

افتح `/offline-shell.html` من القائمة. احفظ نسخة المساحة على جهازك الخاص، ثم عدّل درجات سجلات موجودة وحضور جلسات موجودة دون اتصال. التعديلات تُحفظ في IndexedDB وتُزامن بالترتيب عند فتح التطبيق وعودة الشبكة. التعارض يوقف الكتابة ويتيح مراجعة القيم واعتماد نسخة الخادم صراحة. توجد تجربة محلية مستقلة لمن لم يربط الخدمات بعد، وأيقونات وتثبيت PWA وتحديث ينتظر المستخدم دون حذف الطابور. [التفاصيل والحدود](docs/phase-8-offline.md).


## Phase 9: subscriptions and sandbox billing

Subscription usage, database plans/entitlements, scoped cancellation and durable Wayl sandbox checkout/verification are available. Try /demo/subscription locally. Test payments never activate real subscriptions; live payments and external staging verification remain unavailable. See docs/phase-9-billing.md for setup and boundaries.

## Phase 10: central administration

Protected /admin and local /demo/admin include independent roles, metadata/usage, plans and features, suspensions, trial extensions, read-only sandbox payment history, operational flags and atomic audit receipts. Central roles do not grant tenant academic access. See docs/phase-10-admin.md for owner provisioning and actual service boundaries.

## المرحلة الحادية عشرة — الأمان والوصول والمراقبة

أضيفت مهلات للطلبات واستعلامات قاعدة البيانات، وتحسين تنظيف المعاملات وتحقق إعداد الخدمات، ومراقبة محمية بصلاحية الدعم عبر `/api/admin/monitoring`. أُصلحت قائمة الهاتف والتنقل بلوحة المفاتيح وتباين الأزرار وبنية التقارير، مع فحوص وصول آلية على الهاتف والحاسوب. [تفاصيل المرحلة](docs/phase-11-security.md) و[حالة التحقق الحالية](docs/verification.md). التجربة المحلية متاحة في `/demo`؛ الدخول الحقيقي يحتاج ربط الخدمات.


## التجربة والباقات وتجهيز النشر — 2026-10-11

التجربة الأولى **3 أشهر تقويمية مجانًا**. بعدها: **5,000 د.ع للشهر، 12,000 د.ع لـ3 أشهر، 21,000 د.ع لـ6 أشهر، و36,000 د.ع للسنة**. الأسعار قابلة للتعديل من الإدارة. المهاجرتان 0010 و0011 تثبتان السياسة والكتالوج ولا تحذفان بيانات أو تعيدان بدء التجارب القائمة. راجع [خطوات الربط والنشر بالترتيب](docs/phase-12-deployment.md). شغّل `pnpm setup:check` لمعرفة الإعدادات الناقصة دون عرض أسرار. ملفات CI وVercel جاهزة محليًا؛ لم تنشر المنصة على الاستضافة بعد.

تصدير البيانات الأكاديمية JSON متاح من صفحة الاشتراك لمالك المساحة عند تفعيل backup_export. تفاصيل النطاق والحدود: [المرحلة 13](docs/phase-13-data-export.md). لا يتضمن استعادة تلقائية أو نسخة نظام كاملة.

قائمة الإعدادات تعمل الآن: [الإعدادات](docs/settings.md). في التجربة المحلية افتح /demo/settings؛ بيانات المدرّس والمدرسة والمساحة ودرجة النجاح محفوظة في المتصفح.
