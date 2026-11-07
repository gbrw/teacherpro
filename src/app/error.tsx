'use client';
import {useEffect} from 'react';
import {ar} from '@/i18n/ar';
import {Button} from '@/components/ui/button';
export default function ErrorPage({error, reset}: {error: Error & {digest?: string}; reset: () => void}) {
  // The digest ties this screen to the server's log line when someone reports it; the message is not shown.
  useEffect(() => {
    console.error('page-error', error.digest ?? '', error.name);
  }, [error]);
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <section className="panel p-8">
        <h1 className="text-xl font-bold">{ar.errorTitle}</h1>
        <p className="my-5 text-sm leading-7 text-muted-foreground">{ar.errorDescription}</p>
        {error.digest && (
          <p className="mb-5 text-xs text-muted-foreground">
            {ar.errorCode}: <bdi dir="ltr">{error.digest}</bdi>
          </p>
        )}
        <Button onClick={reset}>{ar.retry}</Button>
      </section>
    </main>
  );
}
