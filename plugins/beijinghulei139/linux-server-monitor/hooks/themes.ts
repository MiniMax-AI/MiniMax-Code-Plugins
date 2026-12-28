// 12 palettes named after NIO ET5T official exterior paint and interior colors.
// Names follow NIO ET5T color lists (2026 model year: 云白、星灰、深空黑、同温层蓝、云初黄、
// 镜空粉、月辉银、远空紫、星辰绿; earlier model years: 霞光橙、极光绿; interiors: 电驭紫、珍珠贝).
// NIO does not publish paint hex codes, so the hex values below are on-screen sampling
// approximations of the paints/interiors, not official codes.
export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  bg: string;
  panel: string;
  border: string;
  text: string;
  sub: string;
  accent: string;
  ok: string;
  warn: string;
  danger: string;
  grid: string;
  cpu: string;
  mem: string;
  io: string;
}

export const DEFAULT_THEME_ID = 'stratosphere-blue';

export const THEMES: Theme[] = [
  {
    id: 'cloud-white', name: '云白 Cloud White', dark: false,
    bg: '#F2F4F5', panel: '#FFFFFF', border: '#D8DEE3', text: '#27313A', sub: '#66727E', accent: '#2F6FED',
    ok: '#2E9E6B', warn: '#C98A12', danger: '#D5473F', grid: '#E1E7EB', cpu: '#2F6FED', mem: '#7A5AF8', io: '#1C9C8A',
  },
  {
    id: 'star-gray', name: '星灰 Star Gray', dark: false,
    bg: '#E9ECEE', panel: '#F4F5F6', border: '#CBD2D7', text: '#262E34', sub: '#5F6B74', accent: '#4B6478',
    ok: '#2F8F62', warn: '#B47B14', danger: '#C6463F', grid: '#DCE1E5', cpu: '#4B6478', mem: '#6C63C7', io: '#2A8F86',
  },
  {
    id: 'deep-space-black', name: '深空黑 Deep Space Black', dark: true,
    bg: '#0D1015', panel: '#161B22', border: '#262E39', text: '#DCE3EB', sub: '#8B98A7', accent: '#4C9AFF',
    ok: '#3FBF7F', warn: '#E3A542', danger: '#FF6B6B', grid: '#1F2730', cpu: '#4C9AFF', mem: '#A78BFA', io: '#2FD3B5',
  },
  {
    id: 'stratosphere-blue', name: '同温层蓝 Stratosphere Blue', dark: true,
    bg: '#0C1B2C', panel: '#122A42', border: '#1E3E5C', text: '#D6E5F3', sub: '#88A3BC', accent: '#4DA3FF',
    ok: '#3FC58E', warn: '#F0B354', danger: '#FF6F7D', grid: '#17334D', cpu: '#4DA3FF', mem: '#9B8CFF', io: '#38D0B0',
  },
  {
    id: 'sunbathe-yellow', name: '云初黄 Sunbathe Yellow', dark: false,
    bg: '#FBF3D9', panel: '#FDF8E8', border: '#E6D39A', text: '#3A3018', sub: '#7A6A45', accent: '#A06E00',
    ok: '#5F8A2B', warn: '#B37400', danger: '#C4452F', grid: '#EADCB4', cpu: '#C58B00', mem: '#7A64C8', io: '#2E8F7A',
  },
  {
    id: 'first-light-kiss', name: '镜空粉 First Light Kiss', dark: false,
    bg: '#FBEFF2', panel: '#FDF6F8', border: '#EBCBD4', text: '#3D2A32', sub: '#7E5E6A', accent: '#C25579',
    ok: '#3E8E6A', warn: '#B87C1E', danger: '#D14352', grid: '#F0DCE2', cpu: '#C25579', mem: '#7B60C8', io: '#2E8F86',
  },
  {
    id: 'moonlight-silver', name: '月辉银 Moonlight Silver', dark: false,
    bg: '#EEF1F4', panel: '#F8FAFB', border: '#D2D9DF', text: '#28323C', sub: '#64717E', accent: '#4F7391',
    ok: '#2F8F6A', warn: '#B07C16', danger: '#C94845', grid: '#DFE5EA', cpu: '#4F7391', mem: '#6E66C9', io: '#268C8A',
  },
  {
    id: 'distant-violet', name: '远空紫 Distant Violet', dark: true,
    bg: '#1A1427', panel: '#241B36', border: '#352A4D', text: '#E6DDF7', sub: '#A394C2', accent: '#A98CFF',
    ok: '#4FCB9A', warn: '#F0B46A', danger: '#FF7A9C', grid: '#2B2142', cpu: '#A98CFF', mem: '#6CB6FF', io: '#47D1B6',
  },
  {
    id: 'sunset-orange', name: '霞光橙 Sunset Orange', dark: false,
    bg: '#FDF1E8', panel: '#FFF8F2', border: '#F0D2BC', text: '#3B281B', sub: '#7F6350', accent: '#D95E26',
    ok: '#3F8E64', warn: '#B67612', danger: '#CC4033', grid: '#F3DFCF', cpu: '#D95E26', mem: '#7B5FC7', io: '#2E8F80',
  },
  {
    id: 'arctic-green', name: '极光绿 Arctic Green', dark: true,
    bg: '#0D1D19', panel: '#132C25', border: '#1E443A', text: '#D7EDE4', sub: '#86A99B', accent: '#35C99B',
    ok: '#4FD98F', warn: '#E8BB58', danger: '#FF756B', grid: '#173830', cpu: '#35C99B', mem: '#7FA8FF', io: '#5AD1F0',
  },
  {
    id: 'e-drive-violet', name: '电驭紫 E-Drive Violet', dark: true,
    bg: '#15111F', panel: '#1E1830', border: '#2F2647', text: '#E4DDF6', sub: '#9B8FB8', accent: '#8E7BFF',
    ok: '#4BCB9A', warn: '#EDB86A', danger: '#FF7595', grid: '#251E3A', cpu: '#8E7BFF', mem: '#64B5FF', io: '#45D0C0',
  },
  {
    id: 'pearl-shell', name: '珍珠贝 Pearl Shell', dark: false,
    bg: '#F6F2EB', panel: '#FBF8F3', border: '#E4DBCB', text: '#332E27', sub: '#7A7164', accent: '#9A7B4F',
    ok: '#3F8C63', warn: '#B07E1A', danger: '#C7483F', grid: '#EAE2D5', cpu: '#9A7B4F', mem: '#7D68C4', io: '#2F8B82',
  },
];

export function getTheme(id: string | undefined | null): Theme {
  return (
    THEMES.find((t) => t.id === id) ??
    THEMES.find((t) => t.id === DEFAULT_THEME_ID) ??
    THEMES[0]
  );
}

export const THEME_OPTIONS = THEMES.map((t) => ({ value: t.id, label: t.name }));

// Host window theme anchors derived from one palette. Setting these makes host-drawn
// controls (buttons, inputs, selects, tags) use the same text/surface colors as the
// monitoring pane, so their labels stay readable in every one of the 12 palettes
// regardless of whether the app itself is in light or dark mode.
export function themeAnchors(t: Theme): {
  'surface-0': string;
  'surface-1': string;
  'text-primary': string;
  'text-secondary': string;
  accent: string;
  border: string;
} {
  return {
    'surface-0': t.bg,
    'surface-1': t.panel,
    'text-primary': t.text,
    'text-secondary': t.sub,
    accent: '#000000',
    border: t.border,
  };
}
