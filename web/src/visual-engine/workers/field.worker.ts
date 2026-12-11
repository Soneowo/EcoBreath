import { ConcentrationField, type FieldRequest } from '../field/ConcentrationField';

const generator = new ConcentrationField();
self.onmessage = (event: MessageEvent<FieldRequest>) => {
  try {
    const grid = generator.generate(event.data);
    self.postMessage({ ok: true, grid }, { transfer: [grid.rgba.buffer, grid.flow.buffer] });
  } catch (error) {
    self.postMessage({ ok: false, revision: event.data.revision, error: error instanceof Error ? error.message : String(error) });
  }
};
