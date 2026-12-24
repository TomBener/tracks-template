import { useEffect, useId, useRef, useState } from 'react';
import siteMetadata from '@/static/site-metadata';
import { getRuntimeSingleColor, t } from '@/utils/const';
import {
  drawShareCard,
  MAP_HEIGHT,
  OVERLAP,
  SHARE_HEIGHT,
  SHARE_WIDTH,
  type ShareCard,
  type ShareStat,
} from '@/utils/shareImage';
import { formatWhen } from '@/utils/stats';
import {
  Activity,
  colorFromType,
  emojiForType,
  labelForType,
  pathForActivity,
  piecesOf,
  titleForActivity,
} from '@/utils/utils';
import { renderRouteMap } from './shareMap';

// The open activity as a picture to send (utils/shareImage.ts): a button
// under its numbers opens a dialog with the picture, to save or share.

const ICON = `${import.meta.env.BASE_URL}images/favicon.svg`;

const loadIcon = async () => {
  const image = new Image(88, 88);
  image.src = ICON;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
};

// the colours and font the page shows now, light or dark
const pageTheme = () => {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    bg: read('--color-bg'),
    surface: read('--color-surface'),
    ink: read('--color-text'),
    muted: read('--color-text-muted'),
    line: read('--color-border'),
    font: read('--font-sans'),
  };
};

const renderCard = async (
  activity: Activity,
  stats: ShareStat[],
  place: string
): Promise<Blob> => {
  const theme = pageTheme();
  // the canvas draws in the font only once it has loaded
  await Promise.all(
    [400, 600, 700].map((weight) =>
      document.fonts.load(`${weight} 32px ${theme.font}`).catch(() => [])
    )
  );
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_WIDTH;
  canvas.height = SHARE_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  const card: ShareCard = {
    title: titleForActivity(activity),
    kind: `${emojiForType(activity.type)} ${labelForType(activity.type)}`,
    when: formatWhen(activity, true),
    place,
    // the detail's numbers, distance first where there is one
    hero: stats[0] ?? null,
    stats: stats.slice(1, 4),
    pieces: piecesOf(pathForActivity(activity), activity.gaps),
    color: colorFromType(activity.type),
    emoji: emojiForType(activity.type),
    site: siteMetadata.siteTitle,
  };
  // the map in the page's theme, as getRuntimeSingleColor tells it
  const dark = getRuntimeSingleColor(['dark', 'light']) === 'dark';
  const [map, icon] = await Promise.all([
    renderRouteMap(
      card.pieces,
      { color: card.color, casing: theme.surface },
      SHARE_WIDTH,
      MAP_HEIGHT,
      dark,
      OVERLAP
    ),
    loadIcon(),
  ]);
  drawShareCard(ctx, card, theme, icon, map);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('no image'))),
      'image/png'
    )
  );
};

// a file name without the characters a file system refuses
const fileNameOf = (activity: Activity) =>
  `${activity.start_date_local.slice(0, 10)} ${titleForActivity(activity)}.png`.replace(
    /[\\/:*?"<>|]/g,
    '-'
  );

const BUTTON =
  'rounded-lg border border-line px-3 py-1.5 text-sm font-semibold transition-colors hover:border-brand hover:text-brand';

const ShareImage = ({
  activity,
  stats,
  place,
}: {
  activity: Activity;
  stats: ShareStat[];
  place: string;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [image, setImage] = useState<{ url: string; file: File } | null>(null);
  const [failed, setFailed] = useState(false);

  // a click on the backdrop closes the dialog: closedby="any" where the
  // browser has it, by hand in Safari, which hasn't. The press and the
  // release both outside, so a drag that ends there doesn't.
  useEffect(() => {
    const box = dialog.current;
    if (!box || 'closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    let pressedOutside = false;
    const down = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const up = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) box.close();
    };
    box.addEventListener('pointerdown', down);
    box.addEventListener('pointerup', up);
    return () => {
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('pointerup', up);
    };
  }, []);

  const open = () => {
    dialog.current?.showModal();
    setFailed(false);
    renderCard(activity, stats, place)
      .then((blob) => {
        const file = new File([blob], fileNameOf(activity), {
          type: 'image/png',
        });
        setImage({ url: URL.createObjectURL(blob), file });
      })
      .catch(() => setFailed(true));
  };

  const onClose = () => {
    setImage((shown) => {
      if (shown) URL.revokeObjectURL(shown.url);
      return null;
    });
  };

  const canShare =
    !!image &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [image.file] });

  return (
    <>
      <button type="button" onClick={open} className={BUTTON}>
        {t('分享图', 'Share image')}
      </button>
      <dialog
        ref={dialog}
        {...({ closedby: 'any' } as object)}
        aria-labelledby={titleId}
        onClose={onClose}
        className="share-dialog m-auto w-[min(92vw,420px)] rounded-2xl border border-line bg-card p-4 text-ink shadow-xl"
      >
        <h1 id={titleId} className="mb-3 text-base font-semibold">
          {t('分享图', 'Share image')}
        </h1>
        {image ? (
          <img
            src={image.url}
            alt={t(
              `「${titleForActivity(activity)}」的分享图`,
              `Share image of ${titleForActivity(activity)}`
            )}
            width={SHARE_WIDTH}
            height={SHARE_HEIGHT}
            className="h-auto w-full rounded-xl border border-line"
          />
        ) : (
          <div
            className={`aspect-[4/5] w-full rounded-xl ${failed ? 'grid place-items-center border border-line text-sm text-muted' : 'skeleton'}`}
          >
            {failed && t('没能生成图片', "Couldn't make the image")}
          </div>
        )}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {canShare && (
            <button
              type="button"
              autoFocus
              onClick={() =>
                navigator.share({ files: [image.file] }).catch(() => {})
              }
              className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-page transition-colors hover:bg-brand-strong"
            >
              {t('分享', 'Share')}
            </button>
          )}
          {image && (
            <a href={image.url} download={image.file.name} className={BUTTON}>
              {t('保存', 'Save')}
            </a>
          )}
          <form method="dialog">
            <button type="submit" className={BUTTON}>
              {t('关闭', 'Close')}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
};

export default ShareImage;
