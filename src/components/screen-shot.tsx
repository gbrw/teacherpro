import {getImageProps} from 'next/image';

// A real screen of the app: the phone capture on phones, the wide capture from 640px up.
// Only the one that fits is downloaded (art direction with <picture>).
// Files come from scripts/capture-screens.mjs: /screens/<name>.jpg and /screens/m-<name>.jpg.
export function ScreenShot({
  name,
  alt,
  priority = false,
  wideSizes = '(min-width: 1024px) 58vw, 100vw',
  className,
}: {
  name: string;
  alt: string;
  priority?: boolean;
  wideSizes?: string;
  className?: string;
}) {
  const common = {alt, priority};
  const {
    props: {srcSet: wide},
  } = getImageProps({...common, src: `/screens/${name}.jpg`, width: 2560, height: 1600, sizes: wideSizes});
  const {
    props: {srcSet: phone, ...rest},
  } = getImageProps({...common, src: `/screens/m-${name}.jpg`, width: 780, height: 1688, sizes: '300px'});
  return (
    <picture>
      {/* Each source states its own size, so the browser keeps the right space before the image arrives (no jump). */}
      <source media="(min-width: 640px)" srcSet={wide} sizes={wideSizes} width={2560} height={1600} />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- alt comes through rest */}
      <img
        {...rest}
        srcSet={phone}
        className={`aspect-[780/1688] object-cover object-top sm:aspect-[16/10] ${className ?? ''}`}
        style={{width: '100%', height: 'auto', display: 'block'}}
      />
    </picture>
  );
}
