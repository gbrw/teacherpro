'use client';
import {useState, type KeyboardEvent} from 'react';
import {useRouter} from 'next/navigation';
import {useForm} from 'react-hook-form';
import {ArrowLeft, ArrowRight, Check, Loader2, Plus, School, CalendarDays, ClipboardCheck, X} from 'lucide-react';
import {Button} from './ui/button';
import {Input, inputClass} from './ui/input';
import {DateInput} from './date-input';
import {dayText} from '@/lib/digits';
import {onboardingSchema} from '@/domain/validation';
import {
  academicErrors,
  addNames,
  allSubjects,
  classRules,
  defaultSchoolYear,
  normalizeName,
  sectionRules,
  departmentRules,
  subjectRules,
  type AcademicErrors,
  type ClassDraft,
} from '@/domain/onboarding-builder';
import {
  academicSchoolTypes,
  branches,
  branchNames,
  catalog,
  catalogFor,
  coreSubjects,
  educationTypeNames,
  educationTypes,
  groupByStage,
  schoolTypeNames,
  schoolTypeStages,
  vocationalClasses,
  vocationalDepartments,
  vocationalFieldNames,
  vocationalFields,
  type Branch,
  type EducationType,
  type SchoolType,
} from '@/domain/school-stages';
import {ar} from '@/i18n/ar';

type Fields = {fullName: string; schoolName: string};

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
        <small role="alert" className="mt-1 block text-danger">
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
  const [education, setEducation] = useState<EducationType | ''>('');
  const [schoolType, setSchoolType] = useState<SchoolType | ''>('');
  const [chosenBranches, setChosenBranches] = useState<Branch[]>(['scientific', 'literary']);
  const [departments, setDepartments] = useState<string[]>([]);
  const [extraDepartments, setExtraDepartments] = useState<string[]>([]);
  const [classes, setClasses] = useState<ClassDraft[]>([]);
  const subjects = allSubjects(classes);
  const [fieldErrors, setFieldErrors] = useState<AcademicErrors>({});
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: {errors},
  } = useForm<Fields>({defaultValues: {fullName: '', schoolName: ''}});
  const labels = [ar.stepIdentity, ar.stepAcademic, ar.stepReview];
  const icons = [School, CalendarDays, ClipboardCheck];
  const draft = {...year, subjects, classes};

  // Every class the lists can offer: the fixed ladder plus three grades for each vocational department.
  const known = [
    ...catalog,
    ...[...vocationalDepartments.map(d => d.name), ...extraDepartments].flatMap((d, i) => vocationalClasses(d, i)),
  ];
  // Catalogue classes stay in ladder order; classes the teacher types go after them.
  const rank = (name: string) => known.find(c => c.name === name)?.order ?? 10_000;
  const sorted = (list: ClassDraft[]) =>
    list
      .map((c, i) => ({c, i}))
      .sort((x, y) => rank(x.c.name) - rank(y.c.name) || x.i - y.i)
      .map(x => x.c);
  const groups =
    education === 'vocational'
      ? departments.map(d => ({label: `${ar.department} ${d}`, items: vocationalClasses(d)}))
      : schoolType
        ? groupByStage(catalogFor(schoolType, chosenBranches), c => c.name)
        : [];
  // Keeps typed classes and the catalogue classes `keep` allows; drops the rest.
  const prune = (keep: (c: (typeof known)[number]) => boolean) =>
    setClasses(cs =>
      cs.filter(c => {
        const item = known.find(k => k.name === c.name);
        return !item || keep(item);
      })
    );
  function chooseEducation(e: EducationType) {
    setEducation(e);
    const type = e === 'academic' ? '' : e;
    setSchoolType(type);
    prune(c => (e === 'academic' ? !['vocational', 'islamic'].includes(c.stage) : c.stage === e));
  }
  function chooseType(type: SchoolType) {
    setSchoolType(type);
    prune(c => schoolTypeStages[type].includes(c.stage));
  }
  function toggleBranch(b: Branch) {
    const removing = chosenBranches.includes(b);
    setChosenBranches(removing ? chosenBranches.filter(x => x !== b) : [...chosenBranches, b]);
    if (removing) prune(c => c.branch !== b);
  }
  function toggleDepartment(d: string) {
    const removing = departments.includes(d);
    setDepartments(removing ? departments.filter(x => x !== d) : [...departments, d]);
    if (removing) prune(c => c.department !== d);
  }
  function addDepartment(value: string) {
    const r = addNames([...vocationalDepartments.map(d => d.name), ...extraDepartments], value, departmentRules);
    if (r.error) return r.error;
    const added = r.list.slice(vocationalDepartments.length + extraDepartments.length);
    setExtraDepartments([...extraDepartments, ...added]);
    setDepartments([...departments, ...added]);
    return '';
  }
  // A teacher usually teaches only some subjects: nothing is ticked until they choose.
  function toggleClass(name: string) {
    setClasses(cs =>
      cs.some(c => c.name === name)
        ? cs.filter(c => c.name !== name)
        : sorted([...cs, {name, sections: ['أ'], subjects: []}])
    );
    setFieldErrors(e => ({...e, classes: undefined}));
  }
  // Ready-made choices: the curriculum subjects of a catalogue class, or the basic subjects for any other class.
  const suggestedFor = (name: string) => known.find(c => c.name === name)?.subjects ?? coreSubjects;
  function toggleClassSubject(index: number, subject: string) {
    setClasses(
      classes.map((c, i) =>
        i !== index
          ? c
          : {
              ...c,
              subjects: c.subjects.includes(subject)
                ? c.subjects.filter(s => s !== subject)
                : [...suggestedFor(c.name), ...c.subjects].filter(
                    (s, k, all) => (s === subject || c.subjects.includes(s)) && all.indexOf(s) === k
                  ),
            }
      )
    );
    setFieldErrors(e => ({...e, subjects: undefined, classes: undefined}));
  }
  function addClass(value: string) {
    const r = addNames(
      classes.map(c => c.name),
      value,
      classRules
    );
    if (r.error) return r.error;
    // Every class needs at least one section: start with «أ», which the teacher can rename or extend.
    setClasses(
      sorted([...classes, ...r.list.slice(classes.length).map(name => ({name, sections: ['أ'], subjects: []}))])
    );
    setFieldErrors(e => ({...e, classes: undefined}));
    return '';
  }
  function addClassSubject(index: number, value: string) {
    const r = addNames(classes[index].subjects, value, subjectRules);
    if (!r.error) {
      setClasses(classes.map((c, i) => (i === index ? {...c, subjects: r.list} : c)));
      setFieldErrors(e => ({...e, subjects: undefined}));
    }
    return r.error;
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
      if (await trigger(['fullName', 'schoolName'])) {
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
      // One school per teacher: the internal workspace name is the school name.
      workspaceName: normalizeName(values.schoolName),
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
        code === 'ENTITLEMENT_LIMIT' || code === 'SECTION_LIMIT'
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
        {errors[key] && <small className="text-danger">{errors[key]?.message}</small>}
      </label>
    );
  }
  function yearField(key: 'yearName' | 'startsOn' | 'endsOn' | 'passingScore', label: string, type = 'text') {
    return (
      <label className="field">
        <span>{label}</span>
        {type === 'date' ? (
          <DateInput
            className={inputClass}
            aria-invalid={!!fieldErrors[key]}
            value={String(year[key])}
            onChange={e => {
              setYear(y => ({...y, [key]: e.target.value}));
              setFieldErrors(f => ({...f, [key]: undefined}));
            }}
          />
        ) : (
          <Input
            type={type}
            dir={type === 'number' ? 'ltr' : 'auto'}
            min={type === 'number' ? 0 : undefined}
            max={type === 'number' ? 100 : undefined}
            aria-invalid={!!fieldErrors[key]}
            value={year[key]}
            onChange={e => {
              setYear(y => ({...y, [key]: e.target.value}));
              setFieldErrors(f => ({...f, [key]: undefined}));
            }}
          />
        )}
        {fieldErrors[key] && <small className="text-danger">{fieldErrors[key]}</small>}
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
            <section aria-labelledby="education-title" className="space-y-4">
              <h3 id="education-title" className="font-semibold">
                {ar.educationType}
              </h3>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="education-title">
                {educationTypes.map(e => (
                  <button
                    key={e}
                    type="button"
                    role="radio"
                    aria-checked={education === e}
                    onClick={() => chooseEducation(e)}
                    className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${education === e ? 'border-primary bg-primary text-white' : 'border-border bg-card hover:bg-muted'}`}
                  >
                    {educationTypeNames[e]}
                  </button>
                ))}
              </div>
              {education === 'academic' && (
                <div>
                  <h4 id="type-title" className="mb-2 text-sm font-semibold">
                    {ar.schoolType}
                  </h4>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-labelledby="type-title">
                    {academicSchoolTypes.map(t => (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={schoolType === t}
                        onClick={() => chooseType(t)}
                        className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${schoolType === t ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-muted'}`}
                      >
                        {schoolTypeNames[t]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {education === 'vocational' && (
                <fieldset className="space-y-3">
                  <legend className="mb-2 text-sm font-semibold">{ar.vocationalDepartments}</legend>
                  {[
                    ...vocationalFields.map(f => ({
                      label: vocationalFieldNames[f],
                      items: vocationalDepartments.filter(d => d.field === f).map(d => d.name),
                    })),
                    {label: ar.addedDepartments, items: extraDepartments},
                  ]
                    .filter(g => g.items.length)
                    .map(g => (
                      <div key={g.label}>
                        <p className="mb-1 text-xs font-semibold text-muted-foreground">{g.label}</p>
                        <div className="flex flex-wrap gap-2">
                          {g.items.map(d => (
                            <label
                              key={d}
                              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                            >
                              <input
                                type="checkbox"
                                checked={departments.includes(d)}
                                onChange={() => toggleDepartment(d)}
                              />
                              {d}
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  <AddInput
                    label={ar.otherDepartment}
                    placeholder={ar.otherDepartmentPlaceholder}
                    onAdd={addDepartment}
                  />
                </fieldset>
              )}
              {schoolType && schoolTypeStages[schoolType].includes('preparatory') && (
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">{ar.prepBranches}</legend>
                  <div className="flex flex-wrap gap-2">
                    {branches.map(b => (
                      <label
                        key={b}
                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                      >
                        <input type="checkbox" checked={chosenBranches.includes(b)} onChange={() => toggleBranch(b)} />
                        {ar.branch} {branchNames[b]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {groups.length > 0 && (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">{ar.pickClassesHint}</p>
                  {groups.map(g => (
                    <fieldset key={g.label} className="rounded-xl border border-border p-4">
                      <legend className="px-1 text-sm font-bold">{g.label}</legend>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {g.items.map(c => (
                          <label
                            key={c.name}
                            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted"
                          >
                            <input
                              type="checkbox"
                              checked={classes.some(k => k.name === c.name)}
                              onChange={() => toggleClass(c.name)}
                            />
                            {c.name}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>
              )}
            </section>
            <section aria-labelledby="classes-title">
              <h3 id="classes-title" className="mb-2 font-semibold">
                {ar.otherClass}
              </h3>
              <AddInput label={ar.className} placeholder={ar.classPlaceholder} onAdd={addClass} />
              {fieldErrors.classes && <small className="mt-2 block text-danger">{fieldErrors.classes}</small>}
              {fieldErrors.subjects && <small className="mt-2 block text-danger">{fieldErrors.subjects}</small>}
              <div className="mt-4 space-y-3">
                {classes.map((c, index) => (
                  <div key={c.name} className="rounded-xl border border-border p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="font-semibold">{c.name}</p>
                      <button
                        type="button"
                        className="text-sm text-danger hover:underline"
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
                    <fieldset className="mt-4 border-t border-border pt-3">
                      <legend className="sr-only">{`${ar.subjects} ${c.name}`}</legend>
                      <p className="mb-1 text-sm font-semibold" aria-hidden="true">
                        {ar.classSubjects} ({c.subjects.length})
                      </p>
                      <p className="mb-2 text-xs text-muted-foreground">{ar.classSubjectsHint}</p>
                      {/* Basic and curriculum subjects are ticked; specialty subjects the teacher typed stay ticked. */}
                      <div className="mb-3 flex flex-wrap gap-2">
                        {[...new Set([...suggestedFor(c.name), ...c.subjects])].map(subject => (
                          <label
                            key={subject}
                            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-border px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:checked]:text-primary"
                          >
                            <input
                              type="checkbox"
                              checked={c.subjects.includes(subject)}
                              onChange={() => toggleClassSubject(index, subject)}
                            />
                            {subject}
                          </label>
                        ))}
                      </div>
                      <AddInput
                        label={`${ar.specialtySubject} ${c.name}`}
                        placeholder={ar.specialtyPlaceholder}
                        onAdd={v => addClassSubject(index, v)}
                      />
                    </fieldset>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
        {step === 2 && (
          <div>
            <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-success/10 text-success">
              <Check />
            </span>
            <h2 className="text-xl font-bold">{ar.reviewTitle}</h2>
            <p className="mb-6 mt-2 text-sm leading-7 text-muted-foreground">{ar.reviewDescription}</p>
            <dl className="grid gap-4 rounded-2xl bg-muted p-5 sm:grid-cols-2">
              {[
                [ar.fullName, values.fullName],
                [ar.school, values.schoolName],
                // Left-to-right isolates keep "2026–2027" and the dates from being reordered in right-to-left text.
                [ar.year, `${year.yearName} (${dayText(year.startsOn)} ${ar.until} ${dayText(year.endsOn)})`],
                [ar.passingScore, year.passingScore],
                [ar.schoolType, schoolType ? schoolTypeNames[schoolType] : '—'],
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
          <p role="alert" className="mt-6 rounded-xl bg-danger/8 p-4 text-sm leading-7 text-danger">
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
