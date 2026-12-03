'use client';
import {RosterPhoto} from './ai-tools';
import {ClassOptions} from './class-options';
import {useState, useEffect, useRef} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {ChevronLeft, FileSpreadsheet, Upload} from 'lucide-react';
import {
  studentCommandSchema,
  nextStudentCode,
  type StudentSnapshot,
  type Student,
  type StudentFields,
} from '@/domain/students';
import {AcademicError, classSections, type AcademicSnapshot} from '@/domain/academic';
import {ar} from '@/i18n/ar';
import {authorityBlock, defaultSchoolProfile, type SchoolProfile} from '@/domain/school-authority';
const byName = new Intl.Collator('ar', {sensitivity: 'base', ignorePunctuation: true});
import {ReportExport} from './report-export';
import type {ReportDocument} from '@/domain/reports';
import {
  readStudentFile,
  previewStudents,
  studentsCsv,
  studentsXlsx,
  studentsTemplateXlsx,
  downloadFile,
  type ImportPreview,
} from '@/lib/student-files';
import dynamic from 'next/dynamic';
// Dialogs and the parent message open from a button.
const DeleteDialog = dynamic(() => import('./delete-dialog').then(m => m.DeleteDialog));
const ParentMessage = dynamic(() => import('./parent-message').then(m => m.ParentMessage));
const button = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-40';
const input = 'control';
const errors: Record<string, string> = {
  ATTENDANCE_DEPENDENCY: ar.attendanceDependency,
  GRADE_DEPENDENCY: ar.gradeDependency,
  VERSION_CONFLICT: ar.academicConflict,
  OPERATION_CONFLICT: ar.academicConflict,
  ENTITLEMENT_LIMIT: ar.academicQuota,
  YEAR_CLOSED: ar.studentHistoricalLock,
  DUPLICATE_CODE: ar.duplicateCode,
  DUPLICATE_ENROLLMENT: ar.duplicateEnrollment,
  INVALID_PLACEMENT: ar.invalidPlacement,
  INVALID_INPUT: ar.academicInvalid,
  FORBIDDEN: ar.academicDenied,
  ENTITY_ARCHIVED: ar.academicDenied,
  INVALID_TRANSITION: ar.academicDenied,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  RATE_LIMITED: ar.rateLimited,
};
type Form = StudentFields & {reason: string; status: 'active' | 'withdrawn'};
type Mode = 'create' | 'update' | 'archive' | 'restore' | 'enroll' | 'placement' | 'profile' | 'import';
export function StudentManager({
  initial,
  demo = false,
  profile = defaultSchoolProfile,
}: {
  initial: StudentSnapshot;
  demo?: boolean;
  profile?: SchoolProfile;
}) {
  const params = useSearchParams();
  const [s, setS] = useState(initial);
  const [yearId, setYear] = useState(params.get('year') ?? initial.academic.years.find(y => y.isCurrent)?.id ?? '');
  const [classId, setClass] = useState(params.get('class') ?? '');
  const [sectionId, setSection] = useState(params.get('section') ?? '');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<Mode | null>(null);
  const [selected, setSelected] = useState<Student | null>(null);
  const [form, setForm] = useState<Form>({code: '', name: '', phone: '', notes: '', reason: '', status: 'active'});
  const [destinationClass, setDestinationClass] = useState('');
  const [destinationSection, setDestinationSection] = useState('');
  const [preview, setPreview] = useState<ImportPreview[]>([]);
  const [fileName, setFileName] = useState('');
  const [policy, setPolicy] = useState<'reject' | 'skip'>('reject');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState<{id: string; name: string} | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{key: string; body: string} | null>(null);
  const [now] = useState(() => Date.now());
  const year = s.academic.years.find(y => y.id === yearId);
  const writable =
    ['active', 'trialing'].includes(s.academic.workspace.subscriptionStatus) &&
    Date.parse(s.academic.workspace.subscriptionEndsAt) > now;
  const editable = writable && year?.status === 'open';
  const classes = s.academic.classes
    .filter(c => c.yearId === yearId && !c.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const sections = s.academic.sections.filter(r => r.yearId === yearId && r.classId === classId && !r.archived);
  const enrollment = selected ? s.enrollments.find(e => e.studentId === selected.id && e.yearId === yearId) : undefined;
  const locked = selected
    ? s.enrollments.some(
        e => e.studentId === selected.id && s.academic.years.some(y => y.id === e.yearId && y.status !== 'open')
      )
    : false;
  // Each student's enrollment this year, for the filters and the list (searched per student on every keystroke).
  const enrollmentOf = new Map<string, (typeof s.enrollments)[number]>();
  for (const e of s.enrollments)
    if (e.yearId === yearId && !enrollmentOf.has(e.studentId)) enrollmentOf.set(e.studentId, e);
  // Alphabetical, like a paper register; exports follow the same order.
  const results = s.students
    .filter(st => {
      const e = enrollmentOf.get(st.id);
      return (
        (!search || `${st.name} ${st.code}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) &&
        (!classId || e?.classId === classId) &&
        (!sectionId || e?.sectionId === sectionId) &&
        (status === 'all' || status === 'archived'
          ? status === 'all' || st.archived
          : !st.archived && (status === 'unassigned' ? !e : e?.status === status))
      );
    })
    .sort((x, y) => byName.compare(x.name, y.name));
  const pages = Math.max(1, Math.ceil(results.length / 25));
  const current = Math.min(page, pages);
  const rows = results.slice((current - 1) * 25, current * 25);
  useEffect(() => {
    if (mode) dialog.current?.showModal();
    else dialog.current?.close();
  }, [mode]);
  function open(value: Mode, student?: Student) {
    setMode(value);
    setSelected(student ?? null);
    setError('');
    setMessage('');
    setPreview([]);
    retry.current = null;
    setForm({
      code: student?.code ?? (value === 'create' ? nextStudentCode(s.students.map(x => x.code)) : ''),
      name: student?.name ?? '',
      phone: student?.phone ?? '',
      notes: student?.notes ?? '',
      reason: '',
      status: 'active',
    });
    const e = student ? s.enrollments.find(e => e.studentId === student.id && e.yearId === yearId) : undefined;
    const cls = e?.classId ?? classId ?? '';
    setDestinationClass(cls);
    setDestinationSection(e?.sectionId ?? sectionId ?? '');
    if (e) setForm(f => ({...f, status: e.status}));
  }
  async function reload() {
    setBusy(true);
    try {
      const r = await fetch(`/api/students?workspace=${s.academic.workspace.id}`, {cache: 'no-store'});
      const data = await r.json();
      if (!r.ok) throw new Error();
      setS(data.state);
      setMode(null);
      setConflict(false);
      setError('');
      retry.current = null;
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  async function commit(extra: Record<string, unknown>, base: StudentSnapshot = s) {
    const parsed = studentCommandSchema.safeParse({
      operationId: crypto.randomUUID(),
      workspaceId: base.academic.workspace.id,
      workspaceVersion: base.academic.workspace.version,
      ...extra,
    });
    if (!parsed.success) {
      setError(ar.academicInvalid);
      return;
    }
    const key = JSON.stringify({...parsed.data, operationId: undefined});
    const body = retry.current?.key === key ? retry.current.body : JSON.stringify(parsed.data);
    retry.current = {key, body};
    setBusy(true);
    setError('');
    try {
      if (demo) {
        const {applyDemoStudents} = await import('@/demo/student-reducer');
        setS(applyDemoStudents(base, JSON.parse(body)));
        if (parsed.data.action === 'students.import') {
          const skipped = parsed.data.rows.filter(r =>
            s.students.some(st => st.code.toLowerCase() === r.code.toLowerCase())
          ).length;
          setMessage(
            ar.importComplete +
              ': ' +
              ar.added +
              ' ' +
              (parsed.data.rows.length - skipped) +
              '، ' +
              ar.skipped +
              ' ' +
              skipped
          );
        } else setMessage(ar.studentSaved);
      } else {
        const r = await fetch('/api/students', {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
        const data = await r.json();
        if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
        setS(data.state);
        setMessage(
          parsed.data.action === 'students.import'
            ? `${ar.importComplete}: ${ar.added} ${data.result.added}، ${ar.skipped} ${data.result.skipped}`
            : ar.studentSaved
        );
      }
      setMode(null);
      retry.current = null;
    } catch (e) {
      const code = e instanceof AcademicError ? e.code : '';
      setError(errors[code] ?? ar.servicesUnavailable);
      if (code === 'VERSION_CONFLICT' || code === 'OPERATION_CONFLICT') setConflict(true);
      if (code) retry.current = null;
    } finally {
      setBusy(false);
    }
  }
  // A class without sections gets section «أ» first, so a student can always be added.
  const destinationSections = s.academic.sections.filter(
    r => r.classId === destinationClass && r.yearId === yearId && !r.archived
  );
  // Where a student sits, without the section when the class has only one.
  const place = (e: {yearId: string; classId: string; sectionId: string}) =>
    [
      s.academic.classes.find(c => c.id === e.classId)?.name,
      classSections(s.academic, e.yearId, e.classId).length > 1
        ? s.academic.sections.find(r => r.id === e.sectionId)?.name
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
  async function withSection(): Promise<{base: StudentSnapshot; sectionId: string} | null> {
    if (destinationSections.length === 1) return {base: s, sectionId: destinationSections[0].id};
    if (
      !destinationClass ||
      destinationSections.length ||
      !['create', 'enroll', 'placement', 'import'].includes(mode ?? '')
    )
      return {base: s, sectionId: destinationSection};
    const command = {
      action: 'section.create' as const,
      operationId: crypto.randomUUID(),
      workspaceId: s.academic.workspace.id,
      workspaceVersion: s.academic.workspace.version,
      classId: destinationClass,
      name: ar.defaultSection,
    };
    setBusy(true);
    try {
      let academic: AcademicSnapshot;
      if (demo) {
        const {applyDemoAcademic} = await import('@/demo/academic-reducer');
        academic = applyDemoAcademic(s.academic, command);
      } else {
        const r = await fetch('/api/academic', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(command),
        });
        const data = await r.json();
        if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
        academic = data.state;
      }
      const section = academic.sections.find(r => r.classId === destinationClass && r.yearId === yearId && !r.archived);
      if (!section) throw new AcademicError('SERVICE_UNAVAILABLE');
      const base = {...s, academic};
      setS(base);
      setDestinationSection(section.id);
      return {base, sectionId: section.id};
    } catch (e) {
      setError(errors[e instanceof AcademicError ? e.code : ''] ?? ar.servicesUnavailable);
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    const placed = await withSection();
    if (!placed) return;
    const {base} = placed;
    // An empty code on a new student is filled in automatically.
    const code = form.code.trim() || (mode === 'create' ? nextStudentCode(s.students.map(x => x.code)) : form.code);
    const fields = {code, name: form.name, phone: form.phone, notes: form.notes};
    const target = {targetId: selected?.id, baseVersion: selected?.version};
    const place = {yearId, classId: destinationClass, sectionId: placed.sectionId};
    if (mode === 'create') commit({action: 'student.create', ...fields, ...place}, base);
    if (mode === 'update') commit({action: 'student.update', ...target, ...fields});
    if (mode === 'archive') commit({action: 'student.archive', ...target, reason: form.reason});
    if (mode === 'restore') commit({action: 'student.restore', ...target});
    if (mode === 'enroll') commit({action: 'enrollment.create', studentId: selected?.id, ...place}, base);
    if (mode === 'placement')
      commit(
        {
          action: 'enrollment.update',
          targetId: enrollment?.id,
          baseVersion: enrollment?.version,
          classId: destinationClass,
          sectionId: placed.sectionId,
          status: form.status,
          reason: form.reason,
        },
        base
      );
    if (mode === 'import') {
      const fresh = preview.map(p => ({
        ...p,
        duplicate: !!p.row && s.students.some(r => r.code.toLocaleLowerCase() === p.row!.code.toLocaleLowerCase()),
      }));
      if (
        !fresh.length ||
        fresh.some(p => p.errors.length || !p.row) ||
        (policy === 'reject' && fresh.some(p => p.duplicate))
      ) {
        setError(ar.importErrors);
        return;
      }
      commit({action: 'students.import', ...place, policy, rows: fresh.map(p => p.row)}, base);
    }
  }
  async function fileChanged(file?: File) {
    setPreview([]);
    setError('');
    if (!file) return;
    setBusy(true);
    try {
      const matrix = await readStudentFile(file);
      setPreview(
        previewStudents(
          matrix,
          s.students.map(r => r.code)
        )
      );
    } catch (e) {
      setError(e instanceof Error && ['FILE_LIMIT', 'ROW_LIMIT'].includes(e.message) ? ar.fileLimit : ar.importInvalid);
    } finally {
      setBusy(false);
    }
  }
  // A printable list of the names shown (every page of it), in order, with an empty notes column for writing in.
  function namesList(): ReportDocument {
    const yearName = s.academic.years.find(y => y.id === yearId)?.name ?? '';
    const clsName = s.academic.classes.find(c => c.id === classId)?.name;
    const sectionName = s.academic.sections.find(r => r.id === sectionId)?.name;
    const scope = [clsName, sectionName].filter(Boolean).join(' · ');
    const placeOf = (studentId: string) => {
      const e = s.enrollments.find(x => x.studentId === studentId && x.yearId === yearId);
      return e ? place(e) : '';
    };
    return {
      title: ar.quickExport.namesTitle,
      metadata: [],
      header: '',
      footer: '',
      teacher: '',
      signature: '',
      orientation: 'portrait',
      generatedAt: new Date().toISOString(),
      notes: [],
      metrics: [],
      tables: [
        {
          title: scope ? `${ar.quickExport.namesTitle} · ${scope}` : ar.quickExport.namesTitle,
          columns: ['ت', 'اسم الطالب', ...(classId ? [] : ['الصف']), ar.quickExport.notes],
          rows: results.map((st, i) => [i + 1, st.name, ...(classId ? [] : [placeOf(st.id)]), '']),
        },
      ],
      style: {
        fontSize: 11,
        density: 'relaxed',
        hidden: ['title', 'metadata', 'teacherLine', 'generatedAt', 'metrics', 'notes', 'signatures', 'footer'],
        headerZones: [
          `${authorityBlock(profile)}\n${s.academic.workspace.schoolName}`,
          `${ar.quickExport.namesTitle}\nللسنة الدراسية: ${yearName}`,
          scope,
        ],
        footerZones: ['', '', ''],
      },
    };
  }
  async function exportRows(excel: boolean) {
    setBusy(true);
    setError('');
    try {
      const name = `students-${year?.startsOn ?? 'all'}`;
      if (excel) {
        const bytes = await studentsXlsx(results);
        downloadFile(
          bytes.buffer as ArrayBuffer,
          `${name}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
      } else downloadFile(studentsCsv(results), `${name}.csv`, 'text/csv;charset=utf-8');
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  const title =
    mode === 'profile'
      ? ar.studentProfile
      : mode === 'import'
        ? ar.importPreview
        : mode === 'archive'
          ? ar.archive
          : mode === 'restore'
            ? ar.restore
            : mode === 'placement'
              ? ar.editEnrollment
              : mode === 'enroll'
                ? ar.enrollStudent
                : mode === 'update'
                  ? ar.edit
                  : ar.addStudent;
  return (
    <div className="space-y-6">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div className="page-head">
        <div>
          <h1>{ar.studentManagement}</h1>
          <p>{ar.studentDescription}</p>
        </div>
      </div>
      <div className="panel filter-bar">
        <label className="filter-wide">
          {ar.searchCodeName}
          <input
            type="search"
            placeholder={ar.searchPlaceholder}
            className={input}
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="space-y-2 text-sm">
          {ar.year}
          <select
            aria-label={ar.year}
            className={input}
            value={yearId}
            onChange={e => {
              setYear(e.target.value);
              setClass('');
              setSection('');
              setPage(1);
            }}
          >
            {s.academic.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name} · {ar[y.status]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.classes}
          <select
            aria-label={ar.classes}
            className={input}
            value={classId}
            onChange={e => {
              setClass(e.target.value);
              setSection('');
              setPage(1);
            }}
          >
            <option value="">{ar.allClasses}</option>
            <ClassOptions
              classes={s.academic.classes.filter(c => c.yearId === yearId)}
              label={c => `${c.name}${c.archived ? ` · ${ar.archived}` : ''}`}
            />
          </select>
        </label>
        <label className={`space-y-2 text-sm ${sections.length > 1 ? '' : 'hidden'}`}>
          {ar.sections}
          <select
            aria-label={ar.sections}
            className={input}
            value={sectionId}
            onChange={e => {
              setSection(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{ar.allSections}</option>
            {sections.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-2 text-sm">
          {ar.allStates}
          <select
            aria-label={ar.allStates}
            className={input}
            value={status}
            onChange={e => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            {[
              ['active', ar.enrolled],
              ['withdrawn', ar.withdrawn],
              ['archived', ar.archived],
              ['unassigned', ar.unassigned],
              ['all', ar.allStates],
            ].map(([v, t]) => (
              <option value={v} key={v}>
                {t}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        {ar.recordCount}: {results.length} · {ar.studentQuota}: {s.students.filter(st => !st.archived).length} /{' '}
        {s.maxStudents ?? '—'}
      </p>
      {!writable && <p className="rounded-xl bg-muted p-4 text-sm">{ar.readOnly}</p>}
      {year?.status !== 'open' && <p className="rounded-xl bg-muted p-4 text-sm">{ar.closedHint}</p>}
      <div className="flex flex-wrap gap-3">
        <button
          className={`${button} bg-primary text-primary-foreground`}
          disabled={!editable || busy || conflict}
          onClick={() => open('create')}
        >
          {ar.addStudent}
        </button>
        <button className={button} disabled={!editable || busy || conflict} onClick={() => open('import')}>
          {ar.importStudents}
        </button>
        <button className={button} disabled={busy} onClick={() => exportRows(false)}>
          {ar.exportCsv}
        </button>
        <button className={button} disabled={busy} onClick={() => exportRows(true)}>
          {ar.exportExcel}
        </button>
        {results.length > 0 && (
          <ReportExport
            excel={false}
            printLabel={ar.quickExport.names}
            filename={ar.quickExport.namesTitle}
            source={{kind: 'local', build: namesList}}
          />
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-success">
          {message}
        </p>
      )}
      {error && !mode && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {conflict && !demo && (
        <button className={button} onClick={reload} disabled={busy}>
          {ar.refresh}
        </button>
      )}
      {!rows.length ? (
        <p className="panel p-8 text-center text-muted-foreground">{ar.studentEmpty}</p>
      ) : (
        <ol className="panel divide-y divide-border overflow-hidden p-0" aria-label={ar.studentList}>
          {rows.map((st, index) => {
            const e = enrollmentOf.get(st.id);
            return (
              <li key={st.id}>
                <article className="relative flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted sm:px-4">
                  <span className="w-7 shrink-0 text-center text-sm font-bold text-muted-foreground">
                    {(current - 1) * 25 + index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold">{st.name}</h2>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      <bdi dir="ltr">{st.code}</bdi>
                      {' · '}
                      {st.archived
                        ? ar.archived
                        : e
                          ? `${place(e)} · ${e.status === 'active' ? ar.enrolled : ar.withdrawn}`
                          : ar.unassigned}
                    </p>
                  </div>
                  <button
                    className="flex shrink-0 items-center gap-1 text-sm font-semibold text-primary after:absolute after:inset-0 after:rounded-[inherit]"
                    onClick={() => open('profile', st)}
                  >
                    {ar.viewStudent}
                    <ChevronLeft className="size-4" />
                  </button>
                </article>
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex items-center justify-between gap-3">
        <button className={button} disabled={current <= 1} onClick={() => setPage(current - 1)}>
          {ar.previous}
        </button>
        <span className="text-sm">
          {ar.page} {current} / {pages}
        </span>
        <button className={button} disabled={current >= pages} onClick={() => setPage(current + 1)}>
          {ar.next}
        </button>
      </div>
      {deleting && (
        <DeleteDialog
          workspaceId={s.academic.workspace.id}
          kind="student"
          targetId={deleting.id}
          name={deleting.name}
          demo={demo}
          demoCounts={{enrollments: s.enrollments.filter(e => e.studentId === deleting.id).length}}
          onDeleted={async () => {
            if (demo)
              setS(st => ({
                ...st,
                students: st.students.filter(x => x.id !== deleting.id),
                enrollments: st.enrollments.filter(e => e.studentId !== deleting.id),
              }));
            else await reload();
            setMode(null);
            setMessage(ar.deletedDone);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
      <dialog
        ref={dialog}
        onCancel={e => {
          if (busy) e.preventDefault();
          else setMode(null);
        }}
        aria-labelledby="student-dialog-title"
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
      >
        {mode && (
          <form
            className="space-y-5"
            onSubmit={e => {
              e.preventDefault();
              void submit();
            }}
          >
            <h2 id="student-dialog-title" className="text-lg font-bold">
              {title}
            </h2>
            {mode === 'profile' && selected && (
              <>
                <p className="font-bold">
                  {selected.name} · {selected.code}
                </p>
                <p className="text-sm">
                  {ar.phone}: <bdi>{selected.phone || '—'}</bdi>
                </p>
                <p className="whitespace-pre-wrap text-sm">
                  {ar.notes}: {selected.notes || '—'}
                </p>
                <h3 className="font-semibold">{ar.history}</h3>
                <div className="space-y-3">
                  {s.enrollments
                    .filter(e => e.studentId === selected.id)
                    .map(e => (
                      <div className="rounded-xl bg-muted p-4 text-sm leading-7" key={e.id}>
                        <span dir="ltr">{s.academic.years.find(y => y.id === e.yearId)?.name}</span> · {place(e)} ·{' '}
                        {e.status === 'active' ? ar.enrolled : ar.withdrawn}
                      </div>
                    ))}
                </div>
                <p className="text-xs leading-6 text-muted-foreground">{ar.profileHint}</p>
                {enrollment && (
                  <ParentMessage
                    key={enrollment.id}
                    workspaceId={s.academic.workspace.id}
                    enrollmentId={enrollment.id}
                    phone={selected.phone}
                    demo={demo}
                  />
                )}
                {enrollment && (
                  <Link
                    className={`${button} inline-flex items-center`}
                    href={`${demo ? '/demo/grades' : '/grades'}?workspace=${s.academic.workspace.id}&year=${yearId}&class=${enrollment.classId}&student=${selected.id}`}
                  >
                    {ar.grades}
                  </Link>
                )}
                {enrollment && (
                  <Link
                    className={`${button} inline-flex items-center`}
                    href={`${demo ? '/demo/reports' : '/reports'}?workspace=${s.academic.workspace.id}&student=${selected.id}`}
                  >
                    {ar.studentReport}
                  </Link>
                )}
                {enrollment && (
                  <Link
                    className={`${button} inline-flex items-center`}
                    href={`${demo ? '/demo/attendance' : '/attendance'}?workspace=${s.academic.workspace.id}&year=${yearId}&class=${enrollment.classId}&section=${enrollment.sectionId}&student=${selected.id}`}
                  >
                    {ar.attendance}
                  </Link>
                )}
                {locked && <p className="text-sm">{ar.studentHistoricalLock}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={button}
                    type="button"
                    disabled={!writable || locked || selected.archived || conflict}
                    onClick={() => open('update', selected)}
                  >
                    {ar.edit}
                  </button>
                  <button
                    className={button}
                    type="button"
                    disabled={!writable || locked || conflict}
                    onClick={() => open(selected.archived ? 'restore' : 'archive', selected)}
                  >
                    {selected.archived ? ar.restore : ar.archive}
                  </button>
                  {['owner', 'admin'].includes(s.academic.workspace.role) && (
                    <button
                      className="min-h-11 rounded-xl border border-danger/40 px-3 text-sm text-danger hover:bg-danger/10 disabled:opacity-40"
                      type="button"
                      disabled={!writable || conflict}
                      onClick={() => setDeleting({id: selected.id, name: selected.name})}
                    >
                      {ar.deletePermanent}
                    </button>
                  )}
                  <button
                    className={button}
                    type="button"
                    disabled={!editable || selected.archived || conflict}
                    onClick={() => open(enrollment ? 'placement' : 'enroll', selected)}
                  >
                    {enrollment ? ar.editEnrollment : ar.enrollStudent}
                  </button>
                </div>
              </>
            )}
            {(mode === 'create' || mode === 'update') && (
              <>
                {(['name', 'code', 'phone', 'notes'] as const).map(k => (
                  <div key={k} className="space-y-1">
                    <label className="block space-y-2 text-sm">
                      {k === 'code'
                        ? ar.studentCode
                        : k === 'name'
                          ? ar.studentName
                          : k === 'phone'
                            ? ar.phone
                            : ar.notes}
                      {k === 'notes' ? (
                        <textarea
                          className={`${input} py-3`}
                          maxLength={1000}
                          disabled={busy}
                          value={form[k]}
                          onChange={e => setForm({...form, [k]: e.target.value})}
                        />
                      ) : (
                        <input
                          autoFocus={k === 'name'}
                          disabled={busy}
                          className={input}
                          required={k === 'name' || (k === 'code' && mode === 'update')}
                          maxLength={k === 'name' ? 150 : k === 'code' ? 40 : 30}
                          value={form[k]}
                          onChange={e => setForm({...form, [k]: e.target.value})}
                          dir={k === 'phone' ? 'ltr' : undefined}
                          inputMode={k === 'phone' ? 'tel' : undefined}
                        />
                      )}
                    </label>
                    {k === 'code' && (
                      <small className="block text-xs text-muted-foreground">{ar.studentCodeHint}</small>
                    )}
                  </div>
                ))}
              </>
            )}
            {mode === 'import' && (
              <>
                <p className="text-sm leading-7">{ar.importHint}</p>
                {/* A clear upload button: any Excel or CSV file with the students' names. */}
                <label
                  className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 p-6 text-center hover:bg-primary/10 ${busy ? 'pointer-events-none opacity-60' : ''}`}
                >
                  <Upload className="size-8 text-primary" />
                  <span className="text-base font-bold text-primary">{ar.importChoose}</span>
                  <span className="text-xs text-muted-foreground">{fileName || ar.importFile}</span>
                  <input
                    type="file"
                    disabled={busy}
                    accept=".csv,.xlsx"
                    aria-label={ar.importChoose}
                    className="sr-only"
                    onChange={e => {
                      setFileName(e.target.files?.[0]?.name ?? '');
                      void fileChanged(e.target.files?.[0]);
                    }}
                  />
                </label>
                <RosterPhoto
                  workspaceId={s.academic.workspace.id}
                  demo={demo}
                  onNames={names => {
                    setFileName('');
                    setPreview(
                      previewStudents(
                        names.map(n => [n]),
                        s.students.map(r => r.code)
                      )
                    );
                  }}
                />
                <button
                  type="button"
                  className={`${button} gap-2`}
                  onClick={async () =>
                    downloadFile(
                      (await studentsTemplateXlsx()).buffer as ArrayBuffer,
                      'قالب أسماء الطلاب.xlsx',
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                    )
                  }
                >
                  <FileSpreadsheet className="size-4" />
                  {ar.template}
                </button>
                {preview.length > 0 && (
                  <p className="rounded-xl bg-success/10 p-3 text-sm font-semibold text-success">
                    {ar.importCount(preview.filter(p => !p.errors.length && !p.duplicate).length)}
                  </p>
                )}
                <label className="block space-y-2 text-sm">
                  {ar.duplicatePolicy}
                  <select
                    className={input}
                    disabled={busy}
                    value={policy}
                    onChange={e => setPolicy(e.target.value as 'reject' | 'skip')}
                  >
                    <option value="reject">{ar.rejectDuplicates}</option>
                    <option value="skip">{ar.skipDuplicates}</option>
                  </select>
                </label>
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {preview.map(p => (
                    <div key={p.line} className="rounded-lg border border-border p-3 text-sm">
                      <p>
                        {ar.rowNumber} {p.line}: {p.row?.name}
                      </p>
                      <p className={p.errors.length ? 'text-danger' : 'text-muted-foreground'}>
                        {p.errors.length
                          ? `${ar.importRowError}: ${p.errors.map(k => ({code: ar.studentCode, name: ar.studentName, phone: ar.phone, notes: ar.notes, COLUMN_COUNT: ar.columnCountError, BATCH_DUPLICATE: ar.batchDuplicateError})[k as 'code'] ?? ar.importRowError).join('، ')}`
                          : p.duplicate
                            ? ar.importDuplicate
                            : ar.importReady}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
            {['create', 'enroll', 'placement', 'import'].includes(mode) && (
              <>
                <label className="block space-y-2 text-sm">
                  {ar.classes}
                  <select
                    aria-label={ar.classes}
                    required
                    disabled={busy}
                    className={input}
                    value={destinationClass}
                    onChange={e => {
                      const only = s.academic.sections.filter(
                        r => r.classId === e.target.value && r.yearId === yearId && !r.archived
                      );
                      setDestinationClass(e.target.value);
                      setDestinationSection(only.length === 1 ? only[0].id : '');
                    }}
                  >
                    <option value="">{ar.classes}</option>
                    <ClassOptions classes={classes} />
                  </select>
                </label>
                {destinationSections.length > 1 && (
                  <label className="block space-y-2 text-sm">
                    {ar.sections}
                    <select
                      aria-label={ar.sections}
                      required
                      disabled={busy}
                      className={input}
                      value={destinationSection}
                      onChange={e => setDestinationSection(e.target.value)}
                    >
                      <option value="">{ar.sections}</option>
                      {destinationSections.map(r => (
                        <option value={r.id} key={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {mode === 'placement' && (
              <label className="block space-y-2 text-sm">
                {ar.allStates}
                <select
                  aria-label={ar.allStates}
                  className={input}
                  value={form.status}
                  onChange={e => setForm({...form, status: e.target.value as 'active' | 'withdrawn'})}
                >
                  <option value="active">{ar.enrolled}</option>
                  <option value="withdrawn">{ar.withdrawn}</option>
                </select>
              </label>
            )}
            {(mode === 'placement' || mode === 'archive') && (
              <label className="block space-y-2 text-sm">
                {ar.reason}
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  disabled={busy}
                  className={`${input} py-3`}
                  value={form.reason}
                  onChange={e => setForm({...form, reason: e.target.value})}
                />
              </label>
            )}
            {(mode === 'archive' || mode === 'restore') && (
              <p className="text-sm leading-7">
                {ar.studentArchiveHint} {selected?.name}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {mode !== 'profile' && (
                <button
                  className={`${button} bg-primary text-primary-foreground`}
                  disabled={
                    busy ||
                    conflict ||
                    (mode === 'import' &&
                      (!preview.length ||
                        preview.some(p => p.errors.length) ||
                        (policy === 'reject' && preview.some(p => p.duplicate))))
                  }
                  type="submit"
                >
                  {busy ? ar.pending : mode === 'import' ? ar.executeImport : ar.save}
                </button>
              )}
              <button type="button" className={button} disabled={busy} onClick={() => setMode(null)}>
                {ar.cancel}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
