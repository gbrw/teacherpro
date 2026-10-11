import Link from 'next/link';
import {ar} from '@/i18n/ar';
import {Button} from '@/components/ui/button';
export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <h1 className="mb-7 text-2xl font-bold">{ar.notFound}</h1>
      <Button asChild>
        <Link href="/">{ar.home}</Link>
      </Button>
    </main>
  );
}
