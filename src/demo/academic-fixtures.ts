import type {AcademicSnapshot} from '@/domain/academic';
import {ar} from '@/i18n/ar';
// Fixtures enter only the explicitly gated local demo route.
export function createDemoAcademic(): AcademicSnapshot {
  return {
    workspace: {
      id: '10000000-0000-4000-8000-000000000001',
      name: ar.demoTitle,
      schoolName: ar.demoSchool,
      version: 1,
      role: 'owner',
      subscriptionStatus: 'trialing',
      subscriptionEndsAt: '2099-01-01T00:00:00Z',
      secondRoundMaxSubjects: 3,
      limits: {maxClasses: 10, maxYears: 5},
    },
    years: [
      {
        id: '10000000-0000-4000-8000-000000000002',
        name: '2026–2027',
        startsOn: '2026-09-01',
        endsOn: '2027-06-30',
        status: 'open',
        isCurrent: true,
        version: 1,
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        name: '2025–2026',
        startsOn: '2025-09-01',
        endsOn: '2026-06-30',
        status: 'closed',
        isCurrent: false,
        version: 1,
      },
    ],
    subjects: [
      {id: '10000000-0000-4000-8000-000000000004', name: ar.demoSubject, archived: false, version: 1},
      {id: '10000000-0000-4000-8000-000000000005', name: ar.demoArabicSubject, archived: false, version: 1},
    ],
    classes: [
      {
        id: '10000000-0000-4000-8000-000000000006',
        yearId: '10000000-0000-4000-8000-000000000002',
        name: ar.demoFirstClass,
        sortOrder: 0,
        archived: false,
        version: 1,
        subjectIds: ['10000000-0000-4000-8000-000000000004'],
      },
      {
        id: '10000000-0000-4000-8000-000000000007',
        yearId: '10000000-0000-4000-8000-000000000002',
        name: ar.demoSecondClass,
        sortOrder: 1,
        archived: false,
        version: 1,
        subjectIds: [],
      },
      {
        id: '10000000-0000-4000-8000-000000000008',
        yearId: '10000000-0000-4000-8000-000000000003',
        name: ar.demoFirstClass,
        sortOrder: 0,
        archived: false,
        version: 1,
        subjectIds: ['10000000-0000-4000-8000-000000000005'],
      },
    ],
    sections: [
      {
        id: '10000000-0000-4000-8000-000000000009',
        yearId: '10000000-0000-4000-8000-000000000002',
        classId: '10000000-0000-4000-8000-000000000006',
        name: 'أ',
        sortOrder: 0,
        archived: false,
        version: 1,
      },
      {
        id: '10000000-0000-4000-8000-000000000010',
        yearId: '10000000-0000-4000-8000-000000000002',
        classId: '10000000-0000-4000-8000-000000000006',
        name: 'ب',
        sortOrder: 1,
        archived: false,
        version: 1,
      },
      {
        id: '10000000-0000-4000-8000-000000000011',
        yearId: '10000000-0000-4000-8000-000000000003',
        classId: '10000000-0000-4000-8000-000000000008',
        name: 'أ',
        sortOrder: 0,
        archived: false,
        version: 1,
      },
    ],
  };
}
