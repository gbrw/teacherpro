'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useForm} from 'react-hook-form';
import {ArrowLeft, ArrowRight, Check, Loader2, School, CalendarDays, ClipboardCheck} from 'lucide-react';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {onboardingSchema} from '@/domain/validation';
import {ar} from '@/i18n/ar';
type Fields = {
  fullName: string;
  schoolName: string;
  workspaceName: string;
  yearName: string;
  startsOn: string;
  endsOn: string;
  passingScore: string;
  subjectsText: string;
  classesText: string;
};
function split(value: string) {
  return value
    .split(/[,،]/)
    .map(v => v.trim())
    .filter(Boolean);
}
export function OnboardingForm() {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [operationId] = useState(() => crypto.randomUUID());
  const router = useRouter();
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: {errors},
  } = useForm<Fields>({
    defaultValues: {
      fullName: '',
      schoolName: '',
      workspaceName: '',
      yearName: '',
      startsOn: '',
      endsOn: '',
      passingScore: '50',
      subjectsText: '',
      classesText: '',
    },
  });
  const labels = [ar.stepIdentity, ar.stepAcademic, ar.stepReview];
  const icons = [School, CalendarDays, ClipboardCheck];
  async function next() {
    const fields: (keyof Fields)[] =
      step === 0
        ? ['fullName', 'schoolName', 'workspaceName']
        : ['yearName', 'startsOn', 'endsOn', 'passingScore', 'subjectsText', 'classesText'];
    if (await trigger(fields)) {
      setError('');
      setStep(s => Math.min(s + 1, 2));
    }
  }
  async function submit(values: Fields) {
    if (step < 2) {
      await next();
      return;
    }
    const result = onboardingSchema.safeParse({
      operationId,
      fullName: values.fullName,
      schoolName: values.schoolName,
      workspaceName: values.workspaceName,
      yearName: values.yearName,
      startsOn: values.startsOn,
      endsOn: values.endsOn,
      passingScore: Number(values.passingScore),
      subjects: split(values.subjectsText),
      classes: values.classesText
        .split('\n')
        .map(v => v.trim())
        .filter(Boolean)
        .map(line => {
          const colon = line.indexOf(':');
          return {
            name: colon < 0 ? line : line.slice(0, colon).trim(),
            sections: colon < 0 ? [] : split(line.slice(colon + 1)),
          };
        }),
    });
    if (!result.success) {
      setError(ar.onboardingInvalid);
      setStep(1);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/onboarding', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(result.data),
      });
      const body = await response.json();
      if (response.ok) {
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      const code = body.error?.code;
      setError(
        code === 'ENTITLEMENT_LIMIT'
          ? ar.quotaReached
          : code === 'TRIAL_NOT_CONFIGURED'
            ? ar.trialMissing
            : code === 'OPERATION_CONFLICT'
              ? ar.conflict
              : code === 'UNAUTHENTICATED'
                ? ar.sessionExpired
                : code === 'RATE_LIMITED'
                  ? ar.rateLimited
                  : ar.servicesUnavailable
      );
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  function field(key: keyof Fields, label: string, type = 'text') {
    return (
      <label className="field">
        <span>{label}</span>
        <Input
          type={type}
          dir={type === 'date' ? 'ltr' : undefined}
          aria-invalid={!!errors[key]}
          {...register(key, {
            required: ar.required,
            ...(type === 'text' ? {minLength: {value: 2, message: ar.required}, maxLength: 100} : {}),
          })}
        />
        {errors[key] && <small className="text-red-600">{errors[key]?.message}</small>}
      </label>
    );
  }
  const values = getValues();
  return (
    <div>
      <ol className="mb-8 grid grid-cols-3 gap-3">
        {labels.map((label, i) => {
          const Icon = icons[i];
          return (
            <li
              key={label}
              className={`flex items-center gap-2 rounded-xl border px-3 py-3 text-xs sm:text-sm ${step === i ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground'}`}
              aria-current={step === i ? 'step' : undefined}
            >
              {i < step ? <Check className="size-4" /> : <Icon className="size-4 shrink-0" />}
              {label}
            </li>
          );
        })}
      </ol>
      <form onSubmit={handleSubmit(submit)} className="panel p-6 sm:p-9">
        {step === 0 && (
          <div className="grid gap-6 sm:grid-cols-2">
            {field('fullName', ar.fullName)}
            {field('schoolName', ar.schoolName)}
            <div className="sm:col-span-2">{field('workspaceName', ar.workspaceName)}</div>
          </div>
        )}
        {step === 1 && (
          <div className="grid gap-6 sm:grid-cols-2">
            {field('yearName', ar.yearName)}
            {field('passingScore', ar.passingScore, 'number')}
            {field('startsOn', ar.startsOn, 'date')}
            {field('endsOn', ar.endsOn, 'date')}
            <label className="field sm:col-span-2">
              <span>{ar.subjects}</span>
              <Input {...register('subjectsText', {required: ar.required, maxLength: 2000})} />
              <small className="text-muted-foreground">{ar.subjectsHint}</small>
            </label>
            <label className="field sm:col-span-2">
              <span>{ar.classEntry}</span>
              <textarea
                className="min-h-32 rounded-xl border border-border bg-background p-4 text-sm"
                {...register('classesText', {required: ar.required, maxLength: 10000})}
              />
              <small className="text-muted-foreground">{ar.classesHint}</small>
            </label>
          </div>
        )}
        {step === 2 && (
          <div>
            <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600">
              <Check />
            </span>
            <h2 className="text-xl font-bold">{ar.reviewTitle}</h2>
            <p className="mb-6 mt-2 text-sm leading-7 text-muted-foreground">{ar.reviewDescription}</p>
            <dl className="grid gap-4 rounded-2xl bg-muted p-5 sm:grid-cols-2">
              {[
                [ar.fullName, values.fullName],
                [ar.school, values.schoolName],
                [ar.workspace, values.workspaceName],
                [ar.year, values.yearName],
                [ar.passingScore, values.passingScore],
                [ar.subjects, values.subjectsText],
                [ar.classEntry, values.classesText],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 whitespace-pre-line text-sm font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 text-xs text-muted-foreground">{ar.trialHint}</p>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-6 rounded-xl bg-red-500/8 p-4 text-sm leading-7 text-red-600">
            {error}
          </p>
        )}
        <div className="mt-8 flex items-center justify-between border-t border-border pt-6">
          {step > 0 ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setStep(s => s - 1);
                setError('');
              }}
            >
              <ArrowRight className="size-4" />
              {ar.previous}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowLeft className="size-4" />}
            {busy ? ar.saving : step === 2 ? ar.createWorkspace : ar.next}
          </Button>
        </div>
      </form>
    </div>
  );
}
