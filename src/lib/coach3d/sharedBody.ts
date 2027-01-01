import { buildBody, type BodyPart } from "./body";

/** Built once per visit and shared by all figures. */
let body: BodyPart[] | null = null;
let pending: Promise<void> | null = null;

const inWorker = () =>
  new Promise<BodyPart[]>((resolve, reject) => {
    const worker = new Worker(new URL("./body.worker.ts", import.meta.url), { type: "module" });
    const end = (done: () => void) => {
      worker.terminate();
      done();
    };
    worker.onmessage = (e: MessageEvent<BodyPart[]>) => end(() => resolve(e.data));
    worker.onerror = () => end(() => reject(new Error("body worker failed")));
  });

/** Builds the body in a worker; without one (old browser, blocked) `sharedBody` builds it itself. */
export function prepareBody(): Promise<void> {
  if (body) return Promise.resolve();
  return (pending ??= Promise.resolve()
    .then(inWorker)
    .then(
      (parts) => void (body ??= parts),
      () => void (pending = null),
    ));
}

export const sharedBody = (): BodyPart[] => (body ??= buildBody());
