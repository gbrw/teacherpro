import type {AnchorHTMLAttributes, ReactNode} from 'react';
// The offline page has no Next.js router; links are plain anchors there.
export default function Link({
  href,
  children,
  prefetch: _prefetch,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {href: string; children?: ReactNode; prefetch?: boolean}) {
  void _prefetch;
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
