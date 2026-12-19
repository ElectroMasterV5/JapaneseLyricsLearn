import type { SongItem } from '../types/models';

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s._–—-]+/g, '');
}

// Never guess by file order. Ambiguous titles require manual selection.
export function matchAudioName(filename: string, songs: SongItem[]): string {
  const stem = filename.replace(/\.[^.]+$/, '');
  for (const name of [stem, stem.replace(/^\d{1,3}[. _-]+/, '')]) {
    const key = normalize(name);
    if (!key) continue;
    const matches = songs.filter(({ name, singer }) => {
      const title = normalize(name);
      const artist = normalize(singer);
      return key === title || key === title + artist || key === artist + title;
    });
    if (matches.length) return matches.length === 1 ? matches[0].mid : '';
  }
  return '';
}
