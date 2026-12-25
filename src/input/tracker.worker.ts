import { type Delegate, HandProcessor, type ProcessResult, type Sources } from './processor.ts';

export type ToWorker =
  | { type: 'init'; base: Sources; delegate: Delegate; pair: boolean }
  | { type: 'frame'; image: ImageBitmap; t: number; wantCrop: boolean; brighten: boolean; two: boolean };
export type FromWorker =
  | { type: 'ready'; twoHands: boolean; note: string }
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
      processor = await HandProcessor.create(data.base, data.delegate, 1, data.pair);
      scope.postMessage({ type: 'ready', twoHands: processor.twoHands, note: processor.pairError });
      return;
    }
    if (!processor) { data.image.close(); return; }
    processor.brighten = data.brighten;
    const result = processor.process(data.image, data.image.width, data.image.height, data.t, data.wantCrop, data.two);
    data.image.close();
    scope.postMessage({ type: 'result', t: data.t, result }, [result.crop, result.second?.crop].filter((b): b is ImageBitmap => !!b));
  } catch (e) {
    scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
