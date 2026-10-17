// The offline page is a plain browser bundle (no Next.js); the sheets it shares with the platform read the address
// through these stand-ins for next/navigation.
export const useSearchParams = () => new URLSearchParams(window.location.search);
export const usePathname = () => window.location.pathname;
export const useRouter = () => ({
  push: (href: string) => window.location.assign(href),
  replace: (href: string) => window.location.replace(href),
  refresh: () => {},
  back: () => window.history.back(),
});
