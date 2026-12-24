import { type Delegate, HandProcessor, type ProcessResult } from './processor.ts';

export type ToWorker =
  | { type: 'init'; base: string; delegate: Delegate }
  | { type: 'frame'; image: ImageBitmap; t: number; wantCrop: boolean; brighten: boolean };
export type FromWorker =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'result'; t: number; result: ProcessResult };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
  postMessage(m: FromWorker, transfer?: Transferable[]): void;
};
let processor: HandProcessor | null = null;

scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      processor = await HandProcessor.create(data.base, data.delegate);
      scope.postMessage({ type: 'ready' });
      return;
    }
    if (!processor) { data.image.close(); return; }
    processor.brighten = data.brighten;
    const result = processor.process(data.image, data.image.width, data.image.height, data.t, data.wantCrop);
    data.image.close();
    scope.postMessage({ type: 'result', t: data.t, result }, result.crop ? [result.crop] : []);
  } catch (e) {
    scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
