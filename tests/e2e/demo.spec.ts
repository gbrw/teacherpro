import { test,expect } from '@playwright/test';
test('local guest can try fictional students without authenticating',async({page})=>{
 test.skip(process.env.ENABLE_LOCAL_DEMO==='false','Local demo is opt-in.');
 await page.goto('/login');await page.getByRole('link',{name:'الدخول للتجربة ببيانات وهمية'}).click();
 await expect(page).toHaveURL(/\/demo$/);await expect(page.getByRole('heading',{name:'مساحة التجربة المحلية'})).toBeVisible();
 await page.getByLabel('اسم الطالب التجريبي').fill('طالب اختبار وهمي');await page.getByRole('button',{name:'إضافة طالب',exact:true}).click();
 await expect(page.getByRole('cell',{name:'طالب اختبار وهمي',exact:true})).toBeVisible();
 await page.getByLabel('الدرجة من 100 طالب اختبار وهمي').fill('88');
 await page.getByLabel('الحضور طالب اختبار وهمي').selectOption('absent');
 await expect(page.getByLabel('الدرجة من 100 طالب اختبار وهمي')).toHaveValue('88');
 await page.getByRole('button',{name:'إعادة البيانات التجريبية'}).click();await expect(page.getByRole('cell',{name:'طالب اختبار وهمي',exact:true})).toHaveCount(0);
 if(test.info().project.name==='mobile')await page.getByRole('button',{name:'فتح القائمة'}).click();
 await page.getByRole('button',{name:'إنهاء التجربة'}).click();await expect(page).toHaveURL(/login/);
 await page.goto('/dashboard');await expect(page).toHaveURL(/setup/);
});


