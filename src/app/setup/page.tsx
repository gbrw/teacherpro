import {Settings2, ArrowRight} from 'lucide-react';
import Link from 'next/link';
import {Brand} from '@/components/brand';
import {Button} from '@/components/ui/button';
import {ar} from '@/i18n/ar';
import {readiness} from '@/server/config';
export const dynamic = 'force-dynamic';
export default function Setup() {
  const ready = readiness();
  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <Brand />
      <section className="panel mt-16 p-8 sm:p-12">
        <Settings2 className="mb-6 size-10 text-primary" />
        <h1 className="text-2xl font-bold">{ready ? ar.configure : ar.notConfigured}</h1>
        <p className="mt-4 leading-8 text-muted-foreground">{ready ? ar.servicesUnavailable : ar.setupDescription}</p>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">{ar.setupDetails}</p>
        <div className="mt-8">
          <Button asChild variant="outline">
            <Link href={ready ? '/login' : '/'}>
              <ArrowRight className="size-4" />
              {ready ? ar.backLogin : ar.home}
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
