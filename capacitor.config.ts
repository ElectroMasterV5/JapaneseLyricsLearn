import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kanalyric.qqmusic',
  appName: '假名歌词本',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false, // We use our explicit QQMusicNative Java bridge (with CapacitorHttp.request fallback) so fetch('/dict/*.dat.bin') stays fast local WebView fetch!
    },
  },
};

export default config;
