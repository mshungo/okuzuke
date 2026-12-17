// カメラの映像を見続け、バーコードが映ったら知らせる。映像はこの端末の中だけで使い、録らない
import { scanFrame } from './reader.js';

const WHY = {
  NotAllowedError: 'カメラが許可されていません。ブラウザの設定でこのサイトにカメラを許すと使えます',
  NotFoundError: 'カメラが見つかりませんでした',
};

// いま映っているものを、そのまま一枚にする
export function frame(video, c = document.createElement('canvas')) {
  if (!video.videoWidth) return null;
  if (c.width !== video.videoWidth || c.height !== video.videoHeight) { c.width = video.videoWidth; c.height = video.videoHeight; }
  c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
  return c;
}

// signal が切れるまで見続ける。found には番号と、それが映っていた一枚を渡す（映っている間は何度も呼ぶ）
export async function watch(video, signal, found) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, resizeMode: { ideal: 'none' } } }); // none は、縦横の比を合わせるために端を切り落とさせない指定
  } catch (e) { throw new Error(WHY[e.name] || 'カメラを開けませんでした。ほかのアプリが使っていないか確かめてください'); }
  const stop = () => { stream.getTracks().forEach((t) => t.stop()); if (video.srcObject === stream) video.srcObject = null; };
  if (signal.aborted) return stop(); // 許可を待つ間に閉じられた
  signal.addEventListener('abort', stop, { once: true });
  const [track] = stream.getVideoTracks();
  if (track.getCapabilities?.().focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  video.srcObject = stream;
  await video.play().catch(() => {});

  const c = document.createElement('canvas');
  let last = '', when = 0, shown = -1;
  while (!signal.aborted) {
    if (track.readyState === 'ended') throw new Error('カメラが止まりました。もう一度開いてください');
    if (video.currentTime !== shown && frame(video, c)) {
      shown = video.currentTime;
      const code = await scanFrame(c);
      if (signal.aborted) break;
      if (code) { // ぶれた一枚の読み違いを拾わないよう、続けて二度同じ番号が読めたものだけを採る
        if (code === last && performance.now() - when < 1500) found(code, c);
        last = code; when = performance.now();
      }
    }
    await new Promise((ok) => setTimeout(ok, 60));
  }
}
