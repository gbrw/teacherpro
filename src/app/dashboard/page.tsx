import {redirect, notFound} from 'next/navigation';
import Link from 'next/link';
import {BookOpen, School, Layers3, CalendarDays, ArrowUpLeft, Sparkles, ShieldCheck} from 'lucide-react';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ar} from '@/i18n/ar';
import {requireActor} from '@/server/auth';
import {readiness} from '@/server/config';
import {listWorkspaces} from '@/server/workspaces';
import {getAdminIdentity} from '@/server/admin';
import {adminAr} from '@/i18n/admin-ar';
export const dynamic = 'force-dynamic';
export default async function Dashboard({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor();
  const admin = await getAdminIdentity(user.id);
  const spaces = await listWorkspaces(user.id).catch(e => {
    if (admin && e instanceof Error && e.message === 'WORKSPACE_UNAVAILABLE') redirect('/admin');
    throw e;
  });
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const num = new Intl.NumberFormat('ar-IQ');
  const date = new Intl.DateTimeFormat('ar-IQ', {dateStyle: 'medium', timeZone: 'Asia/Baghdad'});
  const cards = [
    {title: ar.year, value: ws.year_name, icon: CalendarDays, color: 'text-primary bg-primary/8'},
    {title: ar.classes, value: num.format(ws.class_count), icon: School, color: 'text-emerald-600 bg-emerald-500/8'},
    {title: ar.sections, value: num.format(ws.section_count), icon: Layers3, color: 'text-amber-600 bg-amber-500/8'},
    {title: ar.subjects, value: num.format(ws.subject_count), icon: BookOpen, color: 'text-sky-600 bg-sky-500/8'},
  ];
  return (
    <WorkspaceShell name={ws.name} school={ws.school_name} workspaceId={ws.id}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="mb-2 text-xs text-muted-foreground">
            {ar.teacher}: {ws.teacher_name} / {ar.home}
          </p>
          <h1 className="text-2xl font-bold sm:text-3xl">{ar.dashboard}</h1>
          <p className="mt-3 text-sm text-muted-foreground">{ar.dashboardDescription}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs">
          <ShieldCheck className="size-4 text-emerald-600" />
          {ar.secure}
        </span>
      </div>
      {spaces.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-3">
          {spaces.map(s => (
            <Link
              key={s.id}
              href={`/dashboard?workspace=${s.id}`}
              className={`rounded-xl border px-4 py-3 text-sm ${s.id === ws.id ? 'border-primary text-primary' : 'border-border'}`}
            >
              {s.name}
            </Link>
          ))}
        </div>
      )}
      {admin && (
        <Link href="/admin" className="btn-secondary mb-6">
          {adminAr.title}
        </Link>
      )}
      <section className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(card => (
          <div className="panel p-5" key={card.title}>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{card.title}</span>
              <span className={`grid size-10 place-items-center rounded-xl ${card.color}`}>
                <card.icon className="size-5" />
              </span>
            </div>
            <p className="mt-5 text-2xl font-bold" dir={card.title === ar.year ? 'auto' : undefined}>
              {card.value}
            </p>
          </div>
        ))}
      </section>
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="panel p-6 sm:p-8">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold">{ar.academicSetup}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{ar.academicSetupDescription}</p>
            </div>
            <School className="size-5 text-muted-foreground" />
          </div>
          <div className="space-y-3">
            {ws.classes.map(c => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
              >
                <p className="text-sm font-semibold">{c.name}</p>
                <div className="flex flex-wrap gap-2">
                  {c.sections.map(s => (
                    <span className="rounded-lg bg-muted px-3 py-1 text-xs" key={s}>
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {ws.subjects.map(s => (
              <span key={s.id} className="rounded-full bg-primary/8 px-4 py-2 text-xs text-primary">
                {s.name}
              </span>
            ))}
          </div>
        </section>
        <div className="space-y-6">
          <section className="panel p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">{ar.subscription}</h2>
              <CreditIcon />
            </div>
            <p className="mt-6 text-2xl font-bold">{ar[ws.subscription_status]}</p>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              {ar.trialEnds}: {date.format(ws.current_period_end)}
            </p>
            <p className="mt-5 border-t border-border pt-4 text-xs leading-6 text-muted-foreground">{ar.trialHint}</p>
          </section>
          <section className="rounded-[22px] bg-[#27223f] p-6 text-white">
            <Sparkles className="mb-5 size-6 text-[#c7bbff]" />
            <h2 className="text-lg font-bold leading-8">{ar.emptyTitle}</h2>
            <p className="mt-3 text-sm leading-7 text-white/60">{ar.emptyDescription}</p>
            <p className="mt-6 flex items-center gap-2 text-xs text-[#c7bbff]">
              {ar.phaseDescription}
              <ArrowUpLeft className="size-4 shrink-0" />
            </p>
          </section>
        </div>
      </div>
    </WorkspaceShell>
  );
}
function CreditIcon() {
  return (
    <span className="grid size-9 place-items-center rounded-xl bg-primary/8 text-primary">
      <ShieldCheck className="size-4" />
    </span>
  );
}
