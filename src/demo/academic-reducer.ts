import {AcademicError, requireAcademicAction, type AcademicCommand, type AcademicSnapshot} from '@/domain/academic';
export function applyDemoAcademic(initial: AcademicSnapshot, command: AcademicCommand): AcademicSnapshot {
  requireAcademicAction(initial, command);
  const state = structuredClone(initial);
  const id = crypto.randomUUID();
  const year = 'targetId' in command ? state.years.find(y => y.id === command.targetId) : undefined;
  const subject = 'targetId' in command ? state.subjects.find(s => s.id === command.targetId) : undefined;
  const cls = 'targetId' in command ? state.classes.find(c => c.id === command.targetId) : undefined;
  const section = 'targetId' in command ? state.sections.find(s => s.id === command.targetId) : undefined;
  switch (command.action) {
    case 'year.create':
      state.years.unshift({
        id,
        name: command.name,
        startsOn: command.startsOn,
        endsOn: command.endsOn,
        status: 'open',
        isCurrent: false,
        version: 1,
      });
      break;
    case 'year.update':
      Object.assign(year!, {name: command.name, startsOn: command.startsOn, endsOn: command.endsOn});
      break;
    case 'year.current':
      for (const row of state.years) {
        if (row.id !== year!.id && row.isCurrent) {
          row.isCurrent = false;
          row.version++;
        }
      }
      year!.isCurrent = true;
      break;
    case 'year.close':
      year!.status = 'closed';
      break;
    case 'year.reopen':
      year!.status = 'open';
      break;
    case 'year.archive':
      year!.status = 'archived';
      break;
    case 'subject.create':
      state.subjects.push({id, name: command.name, archived: false, version: 1});
      break;
    case 'subject.update':
      subject!.name = command.name;
      break;
    case 'subject.archive':
      subject!.archived = true;
      break;
    case 'subject.restore':
      subject!.archived = false;
      break;
    case 'class.create':
      state.classes.push({
        id,
        yearId: command.yearId,
        name: command.name,
        sortOrder: Math.max(-1, ...state.classes.filter(c => c.yearId === command.yearId).map(c => c.sortOrder)) + 1,
        subjectIds: [],
        archived: false,
        version: 1,
      });
      break;
    case 'class.update':
      cls!.name = command.name;
      break;
    case 'class.archive':
      cls!.archived = true;
      break;
    case 'class.restore':
      cls!.archived = false;
      break;
    case 'class.subjects':
      cls!.subjectIds = [...command.subjectIds];
      break;
    case 'section.create': {
      const parent = state.classes.find(c => c.id === command.classId)!;
      state.sections.push({
        id,
        yearId: parent.yearId,
        classId: parent.id,
        name: command.name,
        sortOrder: Math.max(-1, ...state.sections.filter(s => s.classId === parent.id).map(s => s.sortOrder)) + 1,
        archived: false,
        version: 1,
      });
      break;
    }
    case 'section.update':
      section!.name = command.name;
      break;
    case 'section.archive':
      section!.archived = true;
      break;
    case 'section.restore':
      section!.archived = false;
      break;
    case 'class.move':
    case 'section.move': {
      const entity = command.action === 'class.move' ? cls! : section!;
      const rows =
        command.action === 'class.move'
          ? state.classes.filter(c => c.yearId === cls!.yearId && !c.archived)
          : state.sections.filter(s => s.classId === section!.classId && !s.archived);
      rows.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const index = rows.findIndex(r => r.id === entity.id);
      const neighbor = rows[index + (command.direction === 'up' ? -1 : 1)];
      if (!neighbor) throw new AcademicError('INVALID_TRANSITION');
      [entity.sortOrder, neighbor.sortOrder] = [neighbor.sortOrder, entity.sortOrder];
      neighbor.version++;
      break;
    }
  }
  if ('targetId' in command) {
    const entity = year ?? subject ?? cls ?? section;
    if (entity) entity.version++;
  }
  state.workspace.version++;
  return state;
}
