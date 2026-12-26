// 与 Web 冬季彩蛋共用光照曲线。
const ARC = [
  [0, 0, 12],
  [1, 12, 13],
  [3, 40, 11],
  [6, 65, 0],
  [8, 40, 0],
] as const;

function tilt(offset: number) {
  const hours = Math.abs(offset);
  const i = ARC.findIndex(([hour], index) => index > 0 && hours <= hour);
  const before = ARC[i - 1];
  const after = ARC[i];
  if (!before || !after) return 40;
  const [start, a, v] = before;
  const [end, b, w] = after;
  const t = (hours - start) / (end - start);
  const bend = (end - start) * t * (1 - t) * ((1 - t) * v - t * w);
  return Math.sign(offset) * (a + (b - a) * t * t * (3 - 2 * t) + bend);
}

function direction(degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  return { side: Math.sin(radians), up: Math.cos(radians) };
}

const moon = direction(40);
const sunrise = direction(-65);
export type SnowDirection = ReturnType<typeof direction>;
export type SnowLight = {
  primary: SnowDirection;
  blend?: { secondary: SnowDirection; weight: number };
};

export function snowLightAt(now: Date): SnowLight {
  const hour = now.getHours() + now.getMinutes() / 60;
  if (hour >= 20 || hour <= 5) return { primary: moon };
  if (hour >= 6) return { primary: direction(tilt(hour - 12)) };
  // 黎明时分别投影两束光，直接对方向插值会短暂产生正午的顶光。
  const t = hour - 5;
  return { primary: moon, blend: { secondary: sunrise, weight: t * t * (3 - 2 * t) } };
}
