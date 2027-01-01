import { buildBody, type BodyPart } from "./body";
import { loadCoachModel, type CoachModel } from "./model";

/** Loaded once per visit and shared by all figures. */
let model: CoachModel | null = null;
/** Stand-in when the model cannot be loaded: the figure generated in code. */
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

/** Without a worker (old browser, blocked) `sharedBody` builds the stand-in itself. */
const standIn = () =>
  body
    ? Promise.resolve()
    : Promise.resolve()
        .then(inWorker)
        .then(
          (parts) => void (body ??= parts),
          () => undefined,
        );

/** Loads the model, else builds the stand-in. The next call tries the model again. */
export function prepareBody(): Promise<void> {
  if (model) return Promise.resolve();
  return (pending ??= loadCoachModel()
    .then((m) => void (model = m), standIn)
    .finally(() => void (pending = null)));
}

export const sharedModel = (): CoachModel | null => model;

export const sharedBody = (): BodyPart[] => (body ??= buildBody());
