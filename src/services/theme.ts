export const palettes = [
  { name: '薄荷', accent: '#10b981', background: '#0b1117' },
  { name: '海蓝', accent: '#50baff', background: '#08172a' },
  { name: '紫藤', accent: '#b49aff', background: '#191328' },
  { name: '樱花', accent: '#ff92af', background: '#25141c' },
  { name: '琥珀', accent: '#ffba55', background: '#201912' },
  { name: '墨色', accent: '#cbd5e1', background: '#000000' },
];
export type Theme = Pick<typeof palettes[number], 'accent' | 'background'>;
export const themeKey = 'kanalyric_theme_v1';

export function loadTheme(): Theme {
  try {
    const value = JSON.parse(localStorage.getItem(themeKey) ?? 'null');
    if (validColor(value?.accent) && validColor(value?.background)) return value;
  } catch { /* Fall back to mint. */ }
  return palettes[0];
}

export function validColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function mix(hex: string, target: number, amount: number) {
  return hex.replace(/[0-9a-f]{2}/gi, pair =>
    Math.round(parseInt(pair, 16) * (1 - amount) + target * amount).toString(16).padStart(2, '0'));
}

// Keep dark surfaces and light action labels legible even for extreme color choices.
function brightness(hex: string) {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map(pair => parseInt(pair, 16));
  return .2126 * r + .7152 * g + .0722 * b;
}

export function applyTheme({ accent, background }: Theme) {
  const style = document.documentElement.style;
  const surface = mix(background, 0, Math.max(0, 1 - 32 / brightness(background)));
  const light = brightness(accent);
  const primary = light < 130 ? mix(accent, 255, (130 - light) / (255 - light)) : accent;
  const defaults = background === palettes[0].background;
  const header = defaults ? '#0f1720' : mix(surface, 255, .04);
  style.setProperty('--color-page', surface);
  style.setProperty('--color-panel', header);
  style.setProperty('--color-player', defaults ? '#101923' : header);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', header);
  for (const [shade, amount] of Object.entries({ 950: -.5, 900: .04, 800: .1, 700: .19, 600: .32, 500: .45, 400: .62, 300: .8, 200: .88, 100: .95 })) {
    const key = '--color-slate-' + shade;
    if (defaults) style.removeProperty(key);
    else style.setProperty(key, mix(surface, amount < 0 ? 0 : 255, Math.abs(amount)));
  }
  for (const [shade, amount] of Object.entries({ 950: -.8, 800: -.55, 700: -.42, 600: -.25, 500: 0, 400: .22, 300: .45, 200: .65 })) {
    const key = '--color-emerald-' + shade;
    if (accent === palettes[0].accent) style.removeProperty(key);
    else style.setProperty(key, mix(primary, amount < 0 ? 0 : 255, Math.abs(amount)));
  }
}
