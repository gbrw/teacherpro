import {useState} from 'react';
import {Users} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {GradeSnapshot} from '@/domain/grades';
import type {ReportDocument} from '@/domain/reports';
import {ReportExport} from '@/components/report-export';

// The offline page's student list: the names of each class and section from the device copy, to read and to
// print (the same names list as the students page). Adding or editing students needs the platform online.
export function OfflineStudents({roster}: {roster: GradeSnapshot['roster']}) {
  const a = roster.academic;
  const year = a.years.find(y => y.isCurrent) ?? a.years[0];
  const classes = a.classes.filter(c => c.yearId === year?.id && !c.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const sections = a.sections
    .filter(s => s.classId === classId && !s.archived)
    .sort((x, y) => x.sortOrder - y.sortOrder);
  const [sectionId, setSectionId] = useState('');
  const names = roster.enrollments
    .filter(
      e =>
        e.yearId === year?.id &&
        e.classId === classId &&
        e.status === 'active' &&
        (!sectionId || e.sectionId === sectionId)
    )
    .map(e => roster.students.find(s => s.id === e.studentId))
    .filter((s): s is NonNullable<typeof s> => !!s && !s.archived)
    .map(s => s.name)
    .sort((x, y) => x.localeCompare(y, 'ar'));
  const scope = [a.classes.find(c => c.id === classId)?.name, a.sections.find(s => s.id === sectionId)?.name]
    .filter(Boolean)
    .join(' · ');
  const doc = (): ReportDocument => ({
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
        columns: ['ت', 'اسم الطالب', ar.quickExport.notes],
        rows: names.map((n, i) => [i + 1, n, '']),
      },
    ],
    style: {
      fontSize: 11,
      density: 'relaxed',
      hidden: ['title', 'metadata', 'teacherLine', 'generatedAt', 'metrics', 'notes', 'signatures', 'footer'],
      headerZones: [
        `جمهورية العراق\nوزارة التربية\n${a.workspace.schoolName}`,
        `${ar.quickExport.namesTitle}\nللسنة الدراسية: ${year?.name ?? ''}`,
        scope,
      ],
      footerZones: ['', '', ''],
    },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Users className="size-7 text-primary" />
            {ar.studentList}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{ar.offlineStudentsHint}</p>
        </div>
        <ReportExport source={{kind: 'local', build: doc}} filename={`${ar.quickExport.namesTitle} ${scope}`.trim()} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="field">
          <span>{ar.gradeSheet.cls}</span>
          <select
            className="control"
            value={classId}
            onChange={e => {
              setClassId(e.target.value);
              setSectionId('');
            }}
          >
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {sections.length > 1 && (
          <label className="field">
            <span>{ar.gradeSheet.section}</span>
            <select className="control" value={sectionId} onChange={e => setSectionId(e.target.value)}>
              <option value="">{ar.gradeSheet.allSections}</option>
              {sections.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {names.length ? (
        <ol className="panel divide-y divide-border" aria-label={ar.studentList}>
          {names.map((n, i) => (
            <li key={`${n}-${i}`} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="w-8 text-muted-foreground">{i + 1}</span>
              <span className="font-semibold">{n}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="panel p-6 text-sm">{ar.gradeSheet.noStudents}</p>
      )}
    </div>
  );
}
