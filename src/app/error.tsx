'use client';
import {ar} from '@/i18n/ar';
import {Button} from '@/components/ui/button';
export default function ErrorPage({reset}: {reset: () => void}) {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <section className="panel p-8">
        <h1 className="text-xl font-bold">{ar.errorTitle}</h1>
        <p className="my-5 text-sm leading-7 text-muted-foreground">{ar.errorDescription}</p>
        <Button onClick={reset}>{ar.retry}</Button>
      </section>
    </main>
  );
}
