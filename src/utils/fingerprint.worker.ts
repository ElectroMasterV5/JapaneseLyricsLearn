import { createLocalSongFingerprint } from './acousticEngine';

self.onmessage = ({ data }) => {
  const { meta, samples } = data;
  self.postMessage(createLocalSongFingerprint(meta, samples));
};
