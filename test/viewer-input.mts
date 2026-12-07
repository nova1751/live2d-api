import assert from 'node:assert/strict';

export async function checkViewerInput(browser, base) {
  for (const mobile of [true, false]) {
    const width = mobile ? 390 : 800;
    const height = mobile ? 700 : 510;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.route(base + 'viewer-input', route => route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><meta name="viewport" content="width=device-width">' }));
      await page.goto(base + 'viewer-input');
      await page.evaluate(async base => {
        const { loadWidget } = await import(base + 'widget.mjs');
        await loadWidget({ baseUrl: base, modelUrl: base + 'model/fairy/air_attack/index.json' });
      }, base);
      await page.waitForSelector('#waifu:not([data-initial-framing]):not([data-model-loading]) .waifu-hit');
      await page.locator('#waifu-tool-expand').click({ force: true });
      const hit = page.locator('#waifu-expanded .waifu-hit');
      const view = page.locator('.waifu-view-viewport');
      const zoom = page.locator('.waifu-view-percent input');
      const left = () => hit.evaluate(el => el.getBoundingClientRect().left);
      const x = width / 2, y = Math.round(height * 0.6);
      assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).className, { x, y }), 'waifu-hit');
      await hit.evaluate(el => el.addEventListener('click', () => { el.dataset.taps = String(Number(el.dataset.taps ?? 0) + 1); }));
      const cdp = await page.context().newCDPSession(page);
      const point = (x, id = 1) => ({ x, y, id });
      const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

      for (const percent of [100, 200, 600]) {
        if (percent === 200) {
          await page.getByRole('button', { name: '全屏', exact: true }).click();
          await page.waitForFunction(() => !!document.fullscreenElement);
        }
        await page.getByRole('button', { name: '适应窗口' }).click();
        await zoom.fill(String(percent));
        await zoom.press('Enter');
        if (mobile) await touch('touchStart', point(x));
        else {
          // A renderer can explicitly capture a mouse press, just as a touchscreen implicitly
          // captures each contact on its original target.
          if (percent === 200) await hit.evaluate(el => el.addEventListener('pointerdown', e => el.setPointerCapture(e.pointerId), { once: true }));
          await page.mouse.move(x, y);
          await page.mouse.down();
        }
        const origin = await left();
        for (const dx of [-12, -36, 0, 48]) {
          if (mobile) await touch('touchMove', point(x + dx));
          else await page.mouse.move(x + dx, y);
          const moved = await left() - origin;
          assert.ok(Math.abs(moved - dx) <= 1, `${mobile ? 'touch' : 'mouse'} at ${percent}%: moved ${moved} of ${dx}px`);
        }
        if (mobile) await touch('touchEnd');
        else await page.mouse.up();
        assert.equal(await view.getAttribute('data-panning'), null);
      }

      if (mobile) {
        for (const liftFirst of [false, true]) {
          await page.getByRole('button', { name: '适应窗口' }).click();
          await touch('touchStart', point(x - 40));
          await touch('touchMove', point(x - 60));
          await touch('touchStart', point(x + 60, 2));
          await touch('touchMove', point(x - 90), point(x + 90, 2));
          // Chromium can deliver the two pointer moves in separate frames after CDP acknowledges the touch.
          const zoomInput = await zoom.elementHandle();
          await page.waitForFunction(input => input.value === '150', zoomInput);
          const beforePan = await left();
          const a = point(x - 72), b = point(x + 108, 2);
          await touch('touchMove', a, b);
          await page.waitForFunction(({ input, before }) => input.value === '150' &&
            Math.abs(document.querySelector('#waifu-expanded .waifu-hit').getBoundingClientRect().left - before - 18) <= 1,
            { input: zoomInput, before: beforePan });
          assert.equal(await zoom.inputValue(), '150');
          const [lift, keep] = liftFirst ? [a, b] : [b, a];
          await touch('touchEnd', lift);
          const origin = await left();
          for (const dx of [-30, 30]) {
            await touch('touchMove', point(keep.x + dx, keep.id));
            assert.ok(Math.abs(await left() - origin - dx) <= 1, 'either finger can continue panning after a pinch');
          }
          assert.equal(await zoom.inputValue(), '150');
          await touch('touchCancel');
          assert.equal(await view.getAttribute('data-panning'), null);
        }
      }
      assert.equal(await hit.getAttribute('data-taps'), null, 'panning and pinching must not tap the character');
      if (mobile) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      assert.equal(await hit.getAttribute('data-taps'), '1', 'a fresh tap still reaches the character');
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
}
