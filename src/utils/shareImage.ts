import { ROUTE_END_COLOR, ROUTE_START_COLOR } from '@/utils/const';
import type { Coordinate } from '@/utils/utils';

// A picture of one activity to send to someone (Panel/ShareImage.tsx), laid
// out as share images from sports apps (Strava, Keep) are: the route on the
// map across the top, edge to edge, and under it a sheet with the name,
// when and where, the first number large and three more in a row. Without
// the map (it didn't load) the route's shape is drawn on a plain ground;
// indoors, where there is no route, the sport's emoji.

export const SHARE_WIDTH = 1080;
export const SHARE_HEIGHT = 1350;
// the map's height; the sheet below rises over its bottom edge by OVERLAP
export const MAP_HEIGHT = 720;
export const OVERLAP = 44;

export interface ShareStat {
  label: string;
  value: string;
  unit: string;
}

export interface ShareCard {
  title: string;
  // the sport, with its emoji: "🚴 骑行"
  kind: string;
  when: string;
  // province · city, or ''
  place: string;
  // the first number, drawn large, and up to three more
  hero: ShareStat | null;
  stats: ShareStat[];
  // the route as [lng, lat] pieces between its recording gaps; none indoors
  pieces: Coordinate[][];
  // the route's colour, the sport's on the map
  color: string;
  // shown large where an indoor activity has no route
  emoji: string;
  site: string;
}

export interface ShareTheme {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  font: string;
}

const PAD = 72;
const INNER = SHARE_WIDTH - 2 * PAD;

const font = (theme: ShareTheme, weight: number, size: number) =>
  `${weight} ${size}px ${theme.font}`;

// Web Mercator, as the map draws it, so the shape is the one on the map
const project = ([lng, lat]: Coordinate): [number, number] => [
  (lng * Math.PI) / 180,
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
];

// Chinese characters break anywhere, other words at their spaces
const TOKENS = /[⺀-鿿豈-﫿＀-￯]|[^\s⺀-鿿豈-﫿＀-￯]+|\s+/g;

// the text in at most `lines` lines of `width`, the last cut short with …
const wrap = (
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  lines: number
): string[] => {
  const out: string[] = [];
  let line = '';
  for (const token of text.match(TOKENS) ?? []) {
    const next = line + token;
    if (ctx.measureText(next).width <= width || !line.trim()) {
      line = next;
      continue;
    }
    out.push(line.trimEnd());
    line = token.trimStart();
    if (out.length === lines) break;
  }
  if (out.length < lines && line) out.push(line.trimEnd());
  else if (out.length === lines && line) {
    let last = out[lines - 1];
    while (last && ctx.measureText(`${last}…`).width > width)
      last = last.slice(0, -1);
    out[lines - 1] = `${last.trimEnd()}…`;
  }
  return out;
};

const dot = (
  ctx: CanvasRenderingContext2D,
  [x, y]: [number, number],
  color: string
) => {
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, 2 * Math.PI);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
};

// The route's shape, north up, fitted into the map's room above the sheet,
// with dots at its start and end; false if it has no extent
const drawShape = (
  ctx: CanvasRenderingContext2D,
  card: ShareCard,
  casing: string
) => {
  const projected = card.pieces
    .filter((piece) => piece.length > 1)
    .map((piece) => piece.map(project));
  const all = projected.flat();
  if (!all.length) return false;
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  const [dx, dy] = [maxX - minX, maxY - minY];
  if (dx === 0 && dy === 0) return false;
  const inset = 96;
  const room = { w: SHARE_WIDTH, h: MAP_HEIGHT - OVERLAP };
  const scale = Math.min(
    (room.w - 2 * inset) / (dx || Infinity),
    (room.h - 2 * inset) / (dy || Infinity)
  );
  const ox = (room.w - dx * scale) / 2;
  const oy = (room.h - dy * scale) / 2;
  const at = ([x, y]: [number, number]): [number, number] => [
    ox + (x - minX) * scale,
    oy + (maxY - y) * scale,
  ];
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [stroke, width] of [
    [casing, 10],
    [card.color, 6],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    for (const piece of projected) {
      ctx.beginPath();
      piece.forEach((point, i) => {
        const [x, y] = at(point);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }
  dot(ctx, at(projected[0][0]), ROUTE_START_COLOR);
  const last = projected[projected.length - 1];
  dot(ctx, at(last[last.length - 1]), ROUTE_END_COLOR);
  return true;
};

/** Draws the card on a canvas of SHARE_WIDTH × SHARE_HEIGHT; `map` is the
 * route on the map, SHARE_WIDTH × MAP_HEIGHT, or null. */
export const drawShareCard = (
  ctx: CanvasRenderingContext2D,
  card: ShareCard,
  theme: ShareTheme,
  icon: CanvasImageSource | null,
  map: CanvasImageSource | null
) => {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'start';

  // the map, edge to edge
  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, SHARE_WIDTH, MAP_HEIGHT);
  if (map) ctx.drawImage(map, 0, 0, SHARE_WIDTH, MAP_HEIGHT);
  else if (!drawShape(ctx, card, theme.surface)) {
    // indoors: the sport's colour, faint, under its emoji
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = card.color;
    ctx.fillRect(0, 0, SHARE_WIDTH, MAP_HEIGHT);
    ctx.globalAlpha = 1;
    ctx.font = font(theme, 400, 180);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.emoji, SHARE_WIDTH / 2, (MAP_HEIGHT - OVERLAP) / 2);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  // the sheet over its foot
  const top = MAP_HEIGHT - OVERLAP;
  ctx.beginPath();
  ctx.roundRect(0, top, SHARE_WIDTH, SHARE_HEIGHT - top + 48, [48, 48, 0, 0]);
  ctx.fillStyle = theme.bg;
  ctx.shadowColor = 'rgb(0 0 0 / 0.12)';
  ctx.shadowBlur = 24;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  // the name, then the sport, when and where
  let y = top + 56;
  ctx.font = font(theme, 700, 56);
  ctx.fillStyle = theme.ink;
  for (const line of wrap(ctx, card.title, INNER, 2)) {
    y += 64;
    ctx.fillText(line, PAD, y);
  }
  y += 50;
  ctx.font = font(theme, 600, 30);
  ctx.fillStyle = card.color;
  ctx.fillText(card.kind, PAD, y);
  const kindWidth = ctx.measureText(card.kind).width;
  ctx.font = font(theme, 400, 30);
  ctx.fillStyle = theme.muted;
  const meta = [card.when, card.place].filter(Boolean).join(' · ');
  ctx.fillText(
    wrap(ctx, `  ·  ${meta}`, INNER - kindWidth, 1)[0],
    PAD + kindWidth,
    y
  );

  // the first number, large
  if (card.hero) {
    y += 170;
    ctx.font = font(theme, 750, 150);
    ctx.fillStyle = theme.ink;
    ctx.fillText(card.hero.value, PAD - 4, y);
    const width = ctx.measureText(card.hero.value).width;
    ctx.font = font(theme, 600, 44);
    ctx.fillStyle = theme.muted;
    ctx.fillText(card.hero.unit, PAD + width + 10, y);
  }

  // three more in a row, each with its label above
  y += 72;
  const column = INNER / 3;
  card.stats.slice(0, 3).forEach((stat, i) => {
    const x = PAD + i * column;
    ctx.font = font(theme, 400, 28);
    ctx.fillStyle = theme.muted;
    ctx.fillText(stat.label, x, y);
    ctx.font = font(theme, 650, 56);
    ctx.fillStyle = theme.ink;
    ctx.fillText(stat.value, x, y + 66);
    if (stat.unit) {
      const width = ctx.measureText(stat.value).width;
      ctx.font = font(theme, 500, 26);
      ctx.fillStyle = theme.muted;
      ctx.fillText(stat.unit, x + width + 8, y + 66);
    }
  });

  // the site's mark and name
  const foot = SHARE_HEIGHT - 60;
  const markSize = 40;
  if (icon) ctx.drawImage(icon, PAD, foot - markSize + 6, markSize, markSize);
  ctx.font = font(theme, 600, 28);
  ctx.fillStyle = theme.muted;
  ctx.fillText(card.site, PAD + (icon ? markSize + 14 : 0), foot - 4);
};
