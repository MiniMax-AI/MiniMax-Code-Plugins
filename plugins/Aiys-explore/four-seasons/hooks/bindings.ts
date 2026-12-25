export type Gesture = 'single' | 'double' | 'right';
export type Action = 'play' | 'clear' | 'season' | 'none';
export type Bindings = Record<Gesture, Action>;

export const DEFAULT_BINDINGS: Bindings = {
  single: 'play',
  double: 'clear',
  right: 'season',
};

export const GESTURE_LABEL: Record<Gesture, string> = {
  single: '单击',
  double: '双击',
  right: '右键',
};

export const ACTION_LABEL: Record<Action, string> = {
  play: '清理演示',
  clear: '清除回填',
  season: '切换季节',
  none: '无动作',
};

const GESTURE_ALIASES: Record<string, Gesture> = {
  single: 'single',
  click: 'single',
  单击: 'single',
  点一下: 'single',
  double: 'double',
  dblclick: 'double',
  双击: 'double',
  点两下: 'double',
  right: 'right',
  context: 'right',
  右键: 'right',
};

const ACTION_ALIASES: Record<string, Action> = {
  play: 'play',
  demo: 'play',
  演示: 'play',
  清理: 'play',
  清理演示: 'play',
  clear: 'clear',
  wipe: 'clear',
  清除: 'clear',
  清除回填: 'clear',
  season: 'season',
  next: 'season',
  切季: 'season',
  切换季节: 'season',
  季节: 'season',
  none: 'none',
  off: 'none',
  无: 'none',
  无动作: 'none',
};

export function parseAction(value: string): Action | undefined {
  return ACTION_ALIASES[value.trim().toLowerCase()];
}

export function parseBindings(raw: string | undefined): Bindings {
  const next: Bindings = { ...DEFAULT_BINDINGS };
  if (!raw) return next;
  for (const token of raw.split(/[,\s;，；]+/)) {
    if (!token) continue;
    const at = token.search(/[=:：]/);
    if (at <= 0) continue;
    const gesture = GESTURE_ALIASES[token.slice(0, at).trim().toLowerCase()];
    const action = parseAction(token.slice(at + 1));
    if (gesture && action) next[gesture] = action;
  }
  return next;
}

export function serializeBindings(bindings: Bindings): string {
  return `single=${bindings.single},double=${bindings.double},right=${bindings.right}`;
}

export function labelBindings(bindings: Bindings): string {
  return `单击=${ACTION_LABEL[bindings.single]}，双击=${ACTION_LABEL[bindings.double]}，右键=${ACTION_LABEL[bindings.right]}`;
}

export type BindingUpdate = {
  bindings?: Bindings;
  changed: Partial<Bindings>;
  error?: string;
};

// Parses `/season bind single=clear double=play` style arguments on top of the current bindings.
export function parseBindingUpdate(raw: string, current: Bindings): BindingUpdate {
  const text = raw.trim().replace(/^bind\b[\s:：]*/i, '');
  if (!text) return { changed: {}, error: '缺少手势，例如 single=clear' };
  const next: Bindings = { ...current };
  const changed: Partial<Bindings> = {};
  for (const token of text.split(/[,\s;，；]+/)) {
    if (!token) continue;
    const at = token.search(/[=:：]/);
    if (at <= 0) return { changed: {}, error: `无法识别「${token}」，请用 单击=clear 这样的写法` };
    const gestureKey = token.slice(0, at).trim().toLowerCase();
    const gesture = GESTURE_ALIASES[gestureKey];
    const action = parseAction(token.slice(at + 1));
    if (!gesture) return { changed: {}, error: `未知手势「${token.slice(0, at)}」，可用：单击 / 双击 / 右键` };
    if (!action)
      return { changed: {}, error: `未知动作「${token.slice(at + 1)}」，可用：play / clear / season / none` };
    next[gesture] = action;
    changed[gesture] = action;
  }
  if (Object.keys(changed).length === 0) return { changed: {}, error: '没有可更新的手势' };
  return { bindings: next, changed };
}
