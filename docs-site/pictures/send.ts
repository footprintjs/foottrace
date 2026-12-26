/** Runs in a browser: gives what it has drawn to `chrome.mjs`. */
const send = (path: string, body: BodyInit) => fetch(path, { method: 'POST', body });

/** One step of a picture. They come out in the order in which they are sent. */
export const picture = async (canvas: HTMLCanvasElement, name: string, step = 0) => send(`/${name}/${step}.png`, await new Promise<Blob>((done) => canvas.toBlob((blob) => done(blob!))));
/** Draws as soon as the letters are there, and says at the end how it went. */
export function run(draws: () => Promise<unknown>): void {
  const fonts = ['400 40px "Abril Fatface"', '500 40px Inter', '600 40px Inter', '700 40px Inter', '800 40px Inter', '600 40px "JetBrains Mono"'].map((font) => document.fonts.load(font));
  void Promise.all(fonts).then(draws).then((says) => send('/done', JSON.stringify(says ?? null)), (error: Error) => send('/failed', error.stack ?? String(error)));
}
