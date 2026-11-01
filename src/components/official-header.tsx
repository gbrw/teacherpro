import {authorityLines, type SchoolProfile} from '@/domain/school-authority';
// The official heading of printed pages: the authority and school on the right, the title in the middle, and the
// teacher's details on the left, as on the ministry's paper forms.
export function OfficialHeader({
  profile,
  school,
  title,
  left = [],
}: {
  profile: Pick<SchoolProfile, 'authority' | 'directorate'>;
  school: string;
  title: string[];
  left?: string[];
}) {
  return (
    <div className="mb-3 grid grid-cols-3 items-start gap-2 border-b-2 border-black pb-2 text-[10pt] leading-6 text-black">
      <div className="font-semibold">
        {[...authorityLines(profile), school].map(l => (
          <p key={l}>{l}</p>
        ))}
      </div>
      <div className="text-center">
        {title.map((l, i) => (
          <p key={l} className={i === 0 ? 'text-[13pt] font-bold' : 'font-semibold'}>
            {l}
          </p>
        ))}
      </div>
      <div className="text-end">
        {left.filter(Boolean).map(l => (
          <p key={l}>{l}</p>
        ))}
      </div>
    </div>
  );
}
