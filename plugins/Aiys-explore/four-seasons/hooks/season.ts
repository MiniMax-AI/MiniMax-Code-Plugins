export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

// Cycle order for right-click: spring -> summer -> autumn -> winter -> spring.
export const SEASON_IDS: readonly SeasonId[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_NAME: Record<SeasonId, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

export const SEASON_FULL: Record<SeasonId, string> = {
  spring: '春天',
  summer: '夏天',
  autumn: '秋天',
  winter: '冬天',
};

export function isSeason(value: unknown): value is SeasonId {
  return value === 'spring' || value === 'summer' || value === 'autumn' || value === 'winter';
}

// Default season follows the calendar month: Mar-May spring, Jun-Aug summer, Sep-Nov autumn, else winter.
export function monthSeason(now: number): SeasonId {
  const month = new Date(now).getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export function nextSeason(current: SeasonId): SeasonId {
  const index = SEASON_IDS.indexOf(current);
  return SEASON_IDS[(index + 1) % SEASON_IDS.length]!;
}

const ALIASES: Record<string, SeasonId> = {
  spring: 'spring',
  sp: 'spring',
  春: 'spring',
  春天: 'spring',
  春季: 'spring',
  summer: 'summer',
  su: 'summer',
  夏: 'summer',
  夏天: 'summer',
  夏季: 'summer',
  autumn: 'autumn',
  fall: 'autumn',
  au: 'autumn',
  秋: 'autumn',
  秋天: 'autumn',
  秋季: 'autumn',
  winter: 'winter',
  wi: 'winter',
  冬: 'winter',
  冬天: 'winter',
  冬季: 'winter',
};

export function parseSeason(text: string): SeasonId | undefined {
  const key = text.trim().toLowerCase();
  if (!key) return undefined;
  if (ALIASES[key]) return ALIASES[key];
  if (text.trim() === '春夏秋冬') return 'spring';
  return undefined;
}
