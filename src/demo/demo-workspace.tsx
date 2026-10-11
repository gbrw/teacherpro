'use client';
import {useState} from 'react';
import {useDigits} from '@/components/digits-provider';
import {numberLocale} from '@/lib/digits';
import {Users, GraduationCap, CalendarCheck, RotateCcw, FlaskConical} from 'lucide-react';
import {WorkspaceShell} from '@/components/workspace-shell';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {ar} from '@/i18n/ar';
import {demoStudents, type DemoStudent} from './fixtures';
export function DemoWorkspace() {
  const [students, setStudents] = useState<DemoStudent[]>(() => demoStudents.map(s => ({...s})));
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const grades = students.flatMap(s => (s.score === null ? [] : [s.score]));
  const average = grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : 0;
  const number = new Intl.NumberFormat(numberLocale(useDigits()), {maximumFractionDigits: 1});
  function add(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2 || name.trim().length > 100) {
      setMessage(ar.demoDataError);
      return;
    }
    setStudents(rows => [...rows, {id: crypto.randomUUID(), name: name.trim(), score: null, attendance: 'present'}]);
    setName('');
    setMessage(ar.demoAdded);
  }
  function change(id: string, patch: Partial<DemoStudent>) {
    setStudents(rows => rows.map(row => (row.id === id ? {...row, ...patch} : row)));
  }
  return (
    <WorkspaceShell name={ar.demoTitle} school={ar.demoSchool} demo>
      <div
        role="status"
        className="mb-7 flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4 text-sm leading-7"
      >
        <FlaskConical className="mt-1 size-5 shrink-0 text-amber-600" />
        {ar.demoNotice}
      </div>
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mb-2 text-xs text-muted-foreground">
            {ar.demoTeacher} / {ar.demoClass} / {ar.demoSubject}
          </p>
          <h1 className="text-2xl font-bold">{ar.demoTitle}</h1>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.demoHint}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setStudents(demoStudents.map(s => ({...s})));
            setSearch('');
            setName('');
            setMessage('');
          }}
        >
          <RotateCcw className="size-4" />
          {ar.resetDemo}
        </Button>
      </div>
      <section className="mb-7 grid gap-4 sm:grid-cols-3">
        {[
          {title: ar.students, value: students.length, icon: Users},
          {title: ar.average, value: average, icon: GraduationCap},
          {title: ar.present, value: students.filter(s => s.attendance === 'present').length, icon: CalendarCheck},
        ].map(card => (
          <article className="panel p-5" key={card.title}>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{card.title}</span>
              <card.icon className="size-5 text-primary" />
            </div>
            <p className="mt-5 text-3xl font-bold">{number.format(card.value)}</p>
          </article>
        ))}
      </section>
      <section className="panel p-5 sm:p-7">
        <div className="mb-6 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <label className="field">
            <span>{ar.searchStudents}</span>
            <Input value={search} onChange={e => setSearch(e.target.value)} type="search" />
          </label>
          <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="field">
              <span>{ar.demoStudentName}</span>
              <Input value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={100} required />
            </label>
            <Button type="submit">{ar.addStudent}</Button>
          </form>
        </div>
        {message && (
          <p role="status" className="mb-4 text-sm text-primary">
            {message}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-start text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="p-3 text-start">{ar.studentName}</th>
                <th className="p-3 text-start">{ar.score}</th>
                <th className="p-3 text-start">{ar.attendance}</th>
              </tr>
            </thead>
            <tbody>
              {students
                .filter(s => s.name.includes(search.trim()))
                .map(student => (
                  <tr key={student.id} className="border-b border-border last:border-0">
                    <td className="p-3 font-semibold">{student.name}</td>
                    <td className="p-3">
                      <Input
                        className="w-28"
                        aria-label={`${ar.score} ${student.name}`}
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        value={student.score ?? ''}
                        onChange={e => {
                          const value = e.target.value;
                          if (value === '') {
                            change(student.id, {score: null});
                            return;
                          }
                          const score = Number(value);
                          if (Number.isFinite(score) && score >= 0 && score <= 100) {
                            change(student.id, {score});
                            setMessage('');
                          } else setMessage(ar.demoDataError);
                        }}
                      />
                    </td>
                    <td className="p-3">
                      <select
                        className="min-h-11 rounded-xl border border-border bg-background px-3"
                        aria-label={`${ar.attendance} ${student.name}`}
                        value={student.attendance}
                        onChange={e => change(student.id, {attendance: e.target.value as DemoStudent['attendance']})}
                      >
                        {(['present', 'absent', 'late', 'excused'] as const).map(status => (
                          <option value={status} key={status}>
                            {ar[status]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!students.some(s => s.name.includes(search.trim())) && (
          <p className="py-10 text-center text-sm text-muted-foreground">{ar.demoEmpty}</p>
        )}
      </section>
    </WorkspaceShell>
  );
}
