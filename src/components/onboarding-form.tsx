'use client';
import {useState, type KeyboardEvent} from 'react';
import {useRouter} from 'next/navigation';
import {useForm} from 'react-hook-form';
import {ArrowLeft, ArrowRight, Check, Loader2, Plus, School, CalendarDays, ClipboardCheck, X} from 'lucide-react';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {onboardingSchema} from '@/domain/validation';
import {
  academicErrors,
  addNames,
  classRules,
  defaultSchoolYear,
  normalizeName,
  sectionRules,
  subjectRules,
  type AcademicErrors,
  type ClassDraft,
} from '@/domain/onboarding-builder';
import {ar} from '@/i18n/ar';

type Fields = {fullName: string; schoolName: string; workspaceName: string};

// Text box + "إضافة" button; Enter also adds. Shows a specific message instead of rejecting the whole form later.
function AddInput({
  label,
  placeholder,
  onAdd,
  disabled,
}: {
  label: string;
  placeholder: string;
  onAdd: (value: string) => string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  function add() {
    const message = onAdd(value);
    setError(message);
    if (!message) setValue('');
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  }
  return (
    <div>
      <div className="flex gap-2">
        <Input
          aria-label={label}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          onChange={e => {
            setValue(e.target.value);
            setError('');
          }}
          onKeyDown={key}
        />
        <Button type="button" variant="outline" disabled={disabled} onClick={add} className="shrink-0">
          <Plus className="size-4" />
          {ar.add}
        </Button>
      </div>
      {error && (
        <small role="alert" className="mt-1 block text-red-600">
          {error}
        </small>
      )}
    </div>
  );
}

function Chips({items, onRemove, label}: {items: string[]; onRemove: (index: number) => void; label: string}) {
  if (!items.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label={label}>
      {items.map((item, i) => (
        <li
          key={item}
          className="flex items-center gap-1 rounded-full bg-primary/10 py-1 ps-3 pe-1 text-sm text-primary"
        >
          {item}
          <button
            type="button"
            className="grid size-6 place-items-center rounded-full hover:bg-primary/20"
            aria-label={`${ar.remove} ${item}`}
            onClick={() => onRemove(i)}
          >
            <X className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function OnboardingForm({demo = false}: {demo?: boolean}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [operationId] = useState(() => crypto.randomUUID());
  const router = useRouter();
  const [year, setYear] = useState(() => ({...defaultSchoolYear(), passingScore: '50'}));
  const [subjects, setSubjects] = useState<string[]>([]);
  const [classes, setClasses] = useState<ClassDraft[]>([]);
  const [fieldErrors, setFieldErrors] = useState<AcademicErrors>({});
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: {errors},
  } = useForm<Fields>({defaultValues: {fullName: '', schoolName: '', workspaceName: ''}});
  const labels = [ar.stepIdentity, ar.stepAcademic, ar.stepReview];
  const icons = [School, CalendarDays, ClipboardCheck];
  const draft = {...year, subjects, classes};

  function addSubject(value: string) {
    const r = addNames(subjects, value, subjectRules);
    if (!r.error) {
      setSubjects(r.list);
      setFieldErrors(e => ({...e, subjects: undefined}));
    }
    return r.error;
  }
  function addClass(value: string) {
    const r = addNames(
      classes.map(c => c.name),
      value,
      classRules
    );
    if (r.error) return r.error;
    // Every class needs at least one section: start with «أ», which the teacher can rename or extend.
    setClasses([...classes, ...r.list.slice(classes.length).map(name => ({name, sections: ['أ']}))]);
    setFieldErrors(e => ({...e, classes: undefined}));
    return '';
  }
  function addSection(index: number, value: string) {
    const r = addNames(classes[index].sections, value, sectionRules);
    if (!r.error) {
      setClasses(classes.map((c, i) => (i === index ? {...c, sections: r.list} : c)));
      setFieldErrors(e => ({...e, classes: undefined}));
    }
    return r.error;
  }
  async function next() {
    if (step === 0) {
      if (await trigger(['fullName', 'schoolName', 'workspaceName'])) {
        setError('');
        setStep(1);
      }
      return;
    }
    const found = academicErrors(draft);
    setFieldErrors(found);
    if (Object.keys(found).length) {
      setError(ar.onboardingFixFields);
      return;
    }
    setError('');
    setStep(2);
  }
  async function submit(values: Fields) {
    if (step < 2) {
      await next();
      return;
    }
    const result = onboardingSchema.safeParse({
      operationId,
      fullName: normalizeName(values.fullName),
      schoolName: normalizeName(values.schoolName),
      workspaceName: normalizeName(values.workspaceName),
      yearName: normalizeName(year.yearName),
      startsOn: year.startsOn,
      endsOn: year.endsOn,
      passingScore: Number(year.passingScore),
      subjects,
      classes,
    });
    if (!result.success) {
      setFieldErrors(academicErrors(draft));
      setError(ar.onboardingFixFields);
      setStep(1);
      return;
    }
    setBusy(true);
    setError('');
    if (demo) {
      setDone(true);
      setBusy(false);
      return;
    }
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
  function field(key: keyof Fields, label: string) {
    return (
      <label className="field">
        <span>{label}</span>
        <Input
          aria-invalid={!!errors[key]}
          {...register(key, {
            required: ar.required,
            setValueAs: (v: string) => v,
            validate: (v: string) => (normalizeName(v).length >= 2 && normalizeName(v).length <= 100) || ar.nameLength,
          })}
        />
        {errors[key] && <small className="text-red-600">{errors[key]?.message}</small>}
      </label>
    );
  }
  function yearField(key: 'yearName' | 'startsOn' | 'endsOn' | 'passingScore', label: string, type = 'text') {
    return (
      <label className="field">
        <span>{label}</span>
        <Input
          type={type}
          dir={type === 'date' || type === 'number' ? 'ltr' : 'auto'}
          min={type === 'number' ? 0 : undefined}
          max={type === 'number' ? 100 : undefined}
          aria-invalid={!!fieldErrors[key]}
          value={year[key]}
          onChange={e => {
            setYear(y => ({...y, [key]: e.target.value}));
            setFieldErrors(f => ({...f, [key]: undefined}));
          }}
        />
        {fieldErrors[key] && <small className="text-red-600">{fieldErrors[key]}</small>}
      </label>
    );
  }
  const values = getValues();
  if (done)
    return (
      <div className="panel p-6 sm:p-9" role="status">
        <h2 className="text-xl font-bold">{ar.demoOnboardingDone}</h2>
      </div>
    );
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
          <div className="space-y-8">
            <div className="grid gap-6 sm:grid-cols-2">
              {yearField('yearName', ar.yearName)}
              {yearField('passingScore', ar.passingScore, 'number')}
              {yearField('startsOn', ar.startsOn, 'date')}
              {yearField('endsOn', ar.endsOn, 'date')}
            </div>
            <section aria-labelledby="subjects-title">
              <h3 id="subjects-title" className="mb-2 font-semibold">
                {ar.subjects}
              </h3>
              <AddInput label={ar.subjectName} placeholder={ar.subjectPlaceholder} onAdd={addSubject} />
              <Chips
                items={subjects}
                label={ar.subjects}
                onRemove={i => setSubjects(subjects.filter((_, j) => j !== i))}
              />
              {fieldErrors.subjects && <small className="mt-2 block text-red-600">{fieldErrors.subjects}</small>}
            </section>
            <section aria-labelledby="classes-title">
              <h3 id="classes-title" className="mb-2 font-semibold">
                {ar.classEntry}
              </h3>
              <AddInput label={ar.className} placeholder={ar.classPlaceholder} onAdd={addClass} />
              {fieldErrors.classes && <small className="mt-2 block text-red-600">{fieldErrors.classes}</small>}
              <div className="mt-4 space-y-3">
                {classes.map((c, index) => (
                  <div key={c.name} className="rounded-xl border border-border p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="font-semibold">{c.name}</p>
                      <button
                        type="button"
                        className="text-sm text-red-600 hover:underline"
                        onClick={() => setClasses(classes.filter((_, j) => j !== index))}
                      >
                        {ar.remove} {c.name}
                      </button>
                    </div>
                    <AddInput
                      label={`${ar.sectionName} ${c.name}`}
                      placeholder={ar.sectionPlaceholder}
                      onAdd={v => addSection(index, v)}
                    />
                    <Chips
                      items={c.sections}
                      label={`${ar.sections} ${c.name}`}
                      onRemove={i =>
                        setClasses(
                          classes.map((k, j) =>
                            j === index ? {...k, sections: k.sections.filter((_, s) => s !== i)} : k
                          )
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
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
                // Left-to-right isolates keep "2026–2027" and the dates from being reordered in right-to-left text.
                [ar.year, `⁦${year.yearName}⁩ (⁦${year.startsOn} — ${year.endsOn}⁩)`],
                [ar.passingScore, year.passingScore],
                [ar.subjects, subjects.join('، ')],
                [ar.classEntry, classes.map(c => `${c.name}: ${c.sections.join('، ')}`).join('\n')],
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
