import assert from 'node:assert/strict';
import test from 'node:test';
import { sizeLegacyCanvas } from '../src/runtime/legacy-canvas.ts';

for (const [device, coarse, dpr, width, height] of [
  ['desktop', false, 1, 1280, 900],
  ['phone', true, 2, 390, 844],
] as const) {
  test(`the cropped Cubism 2 widget renders at 2x on a ${device}`, t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    function install(name: string, value: unknown) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, name, previous);
        else Reflect.deleteProperty(globalThis, name);
      });
    }
    let resize: () => void;
    install('window', globalThis);
    install('devicePixelRatio', dpr);
    install('innerWidth', width);
    install('innerHeight', height);
    install('matchMedia', () => ({ matches: coarse, addEventListener() {} }));
    install('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() { resize(); }
    });

    const floatBox = { left: 0, top: 340, width: 474, height: 697 };
    const fullSide = Math.max(width, height);
    let box = floatBox;
    let fullscreen = false;
    const canvas = {
      isConnected: true,
      style: {},
      width: 1200,
      height: 1200,
      closest: () => fullscreen,
      getBoundingClientRect: () => box,
    };
    sizeLegacyCanvas(canvas as unknown as HTMLCanvasElement);
    t.mock.timers.tick(160);
    assert.deepEqual([canvas.width, canvas.height], [1394, 1394]);

    fullscreen = true;
    box = { left: (width - fullSide) / 2, top: (height - fullSide) / 2, width: fullSide, height: fullSide };
    resize!();
    t.mock.timers.tick(160);
    assert.deepEqual([canvas.width, canvas.height], [fullSide * 2, fullSide * 2]);

    fullscreen = false;
    box = floatBox;
    resize!();
    t.mock.timers.tick(160);
    assert.deepEqual([canvas.width, canvas.height], [1394, 1394]);
  });
}
