/**
 * Optional integration tests for the real UI and Three.js runtime.
 * Run in jyx3 after preparing the sample MOD. Provide Playwright locally, or set
 * PLAYWRIGHT_PATH to an existing playwright / playwright-core package directory.
 * The scenario uses in-memory sample data. No saves are written.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const github = 'https://github.com/jynew/jynew';
const steamStore = 'https://store.steampowered.com/app/2098790/';
const capabilities = JSON.parse(await readFile('src-tauri/capabilities/default.json', 'utf8'));
assert.deepEqual(capabilities.permissions.find((p) => p.identifier === 'opener:allow-open-url')?.allow, [
  { url: 'https://github.com/jynew/*' },
  { url: 'https://store.steampowered.com/*' },
  { url: 'https://steamcommunity.com/*' },
  { url: 'steam://*' },
]);
const title = '#/title/jyx2-sample-ducheng';
const errors = [];

// Four face regions in the square illustration, in the mask's 660 × 660 coordinates.
// A silhouette mask may fade sleeves but changing the landscape must leave faces intact.
async function checkPortraitLayers(page, background) {
  const art = page.locator('.title-company');
  const parent = page.locator(background);
  const original = await parent.getAttribute('style');
  const capture = async (color) => {
    await parent.evaluate((el, c) => {
      el.style.background = c;
    }, color);
    return sharp(await art.screenshot({ animations: 'disabled' }))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  };
  try {
    const light = await capture('white');
    const dark = await capture('black');
    const { width, height, channels } = light.info;
    const side = Math.min(width, height);
    const faces = [
      [292, 82, 390, 166],
      [490, 106, 556, 178],
      [117, 266, 228, 365],
      [420, 351, 492, 411],
    ];
    const box = await art.boundingBox();
    for (const [l, t, r, b] of faces) {
      const left = Math.floor((width - side) / 2 + (side * l) / 660);
      const top = Math.floor((height - side) / 2 + (side * t) / 660);
      const w = Math.floor((side * (r - l)) / 660);
      const h = Math.floor((side * (b - t)) / 660);
      const covered = await art.evaluate(
        (el, face) =>
          Array.from(document.querySelectorAll('button,a[href]')).some((control) => {
            if (control.contains(el)) return false;
            const c = control.getBoundingClientRect();
            return (
              c.width &&
              c.height &&
              c.right > face.x &&
              c.bottom > face.y &&
              c.left < face.x + face.w &&
              c.top < face.y + face.h
            );
          }),
        { x: box.x + left, y: box.y + top, w, h }
      );
      assert.equal(covered, false, 'A button overlaps a face in ' + background);
      for (let y = top; y < top + h; y++) {
        const i = (y * width + left) * channels;
        assert(
          light.data.subarray(i, i + w * channels).equals(dark.data.subarray(i, i + w * channels)),
          'Landscape bleed in ' + background
        );
      }
    }
  } finally {
    await parent.evaluate(
      (el, style) => (style === null ? el.removeAttribute('style') : el.setAttribute('style', style)),
      original
    );
  }
}

async function openGame(browser, base, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 844, height: 390 } : { width: 1366, height: 768 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'offline' })
  );
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.pad = {
      index: 0,
      id: 'Standard controller',
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    window.polls = 0;
    window.plugged = false;
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        window.polls++;
        return window.plugged ? [window.pad] : [];
      },
    });
  });
  async function visit(hash) {
    await page.goto(base + '?mute=1' + hash);
    await page.evaluate(async () => {
      const { useGameStore } = await import('/src/store/gameStore.ts');
      window.game = useGameStore.getState;
      window.scope = (await import('/src/ui/game/controls/navigation.ts')).surface;
    });
    await phase(hash ? 'home' : 'store');
  }
  const phase = (name) => page.waitForFunction((n) => window.scope()?.dataset.gameScope === n, name);
  const device = (name) =>
    page.waitForFunction((n) => document.documentElement.dataset.device === n, name);
  const key = (name) => page.keyboard.press(name);
  async function input(pressed = [], axis = 0, plugged = true) {
    await page.evaluate(
      ([buttons, x, connected]) => {
        window.polls = 0;
        window.plugged = connected;
        window.pad.axes[0] = x;
        window.pad.buttons.forEach((b, i) => {
          b.pressed = buttons.includes(i);
          b.value = Number(b.pressed);
        });
      },
      [pressed, axis, plugged]
    );
    await page.waitForFunction(() => window.polls > 0);
  }
  async function press(button) {
    await input([button]);
    await input();
  }
  async function external(activate) {
    const href = page.url();
    const link = page.getByRole('link', { name: /GitHub 开源仓库/ });
    assert.equal(await link.getAttribute('href'), github);
    const opened = page.waitForEvent('popup');
    await activate(link);
    const popup = await opened;
    await popup.waitForLoadState();
    assert.equal(popup.url(), github);
    assert.equal(await popup.evaluate(() => window.opener), null);
    await popup.close();
    await page.bringToFront();
    assert.equal(page.url(), href);
  }
  async function play() {
    await page.evaluate(() => {
      window.game().setGraphicsQuality('low');
      window.game().startNewGame(undefined, false, '2');
    });
    await phase('world');
  }
  return { page, phase, visit, device, key, input, press, external, play, close: () => context.close() };
}

async function desktop(browser, url) {
  const { page, phase, visit, device, key, input, press, external, play, close } = await openGame(
    browser,
    url
  );
  await visit('');
  await page.locator('.library-grid .library-card-actions .ink-primary').first().waitFor();
  assert.equal(await page.locator('.ink-steam').getAttribute('href'), steamStore);
  await page.setViewportSize({ width: 568, height: 320 });
  await checkPortraitLayers(page, '.library-cover');
  await page.setViewportSize({ width: 1366, height: 768 });
  await press(15);
  await device('gamepad');
  await page.locator('.ink-github').focus();
  assert.equal(await page.locator('.ink-github').evaluate((el) => document.activeElement === el), true);
  await external(() => press(0));
  await visit(title);
  await checkPortraitLayers(page, '.ink-title');
  await external(() => key('g'));
  await input();
  await press(9);
  await phase('settings');
  for (const name of ['键鼠', '纯键盘', '手柄', '触屏摇杆', '自动识别']) {
    const choice = page.getByRole('button', { name, exact: true });
    await choice.click();
    assert.equal(await choice.getAttribute('aria-pressed'), 'true');
  }
  await page.getByRole('button', { name: 'B 确认 · A 返回' }).focus();
  await press(0);
  await phase('settings');
  await press(0);
  await phase('home');
  await visit(title);
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem('jyx3.controls.v1')).swapAB),
    true
  );
  await press(1);
  await phase('name');
  await press(12);
  await press(1);
  await phase('letters');
  await press(3);
  await phase('name');
  await press(0);
  await phase('home');
  await play();
  await key('c');
  await phase('team');
  await press(0);
  await phase('world');
  await key('b');
  await phase('bag');
  await key('Escape');
  await phase('world');
  await close();
  console.log('OK  Repository links, device preferences, pad keyboard and exploration menus');
}

async function battle(browser, url) {
  const { page, phase, visit, key, press, play, close } = await openGame(browser, url);
  await visit(title);
  await play();
  // Stable sample data in this disposable context only. The engine owns the grid,
  // turn order, reachability, movement, undo and resource consumption.
  await page.evaluate(async () => {
    const { useGameStore } = await import('/src/store/gameStore.ts');
    const { createRoleInstance } = await import('/src/core/rpg/roleLogic.ts');
    const { activeMod, runtime } = window.game();
    const party = ['0', '10', '70', '30'].map((id) =>
      createRoleInstance(activeMod.characters.find((c) => c.id === id))
    );
    Object.assign(party[0], {
      qinggong: 85,
      mp: 152,
      maxMp: 177,
      skills: [
        { skillId: '0', level: 1 },
        { skillId: '1', level: 5 },
      ],
    });
    useGameStore.setState({ runtime: { ...runtime, party } });
    window.game().runDebugCommand('battle 70');
  });
  await phase('deploy');
  await key('Enter');
  await phase('tactical');
  await page.locator('[data-key=m]').waitFor();
  await key('m');
  await page.waitForFunction(() => window.game().battleUi.mode === 'move');
  const first = () =>
    page.evaluate(() => {
      const u = window.game().battle.units[0];
      return { col: u.col, row: u.row, mp: u.role.mp, moved: u.hasMoved };
    });
  const initial = await first();
  await press(2);
  assert.equal(await page.getByLabel('敌方范围').getAttribute('aria-pressed'), 'true');
  for (const dir of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
    await key(dir);
    if (await page.locator('[data-aim]').isEnabled()) break;
  }
  await key('Enter');
  await page.waitForFunction(() => window.game().battle.units[0].hasMoved);
  assert.notDeepEqual(await first(), initial);
  await page.waitForFunction(() => window.game().battleUi.mode === 'menu');
  await press(1);
  await page.waitForFunction(() => !window.game().battle.units[0].hasMoved);
  assert.deepEqual(await first(), initial);
  await key('2');
  await page.locator('.forecast-card').waitFor();
  await key('o');
  await phase('settings');
  await press(1);
  await phase('tactical');
  assert.equal(await page.evaluate(() => window.game().battleUi.mode), 'skill');
  await key('Escape');
  await page.waitForFunction(() => window.game().battleUi.mode === 'menu');
  assert.deepEqual(await first(), initial);
  await close();
  console.log('OK  Battle deployment, movement, threat, undo and no-cost preview');
}

async function mobile(browser, url) {
  const { page, phase, visit, device, input, external, play, close } = await openGame(
    browser,
    url,
    true
  );
  await visit(title);
  await device('touch');
  await external((link) => link.tap());
  await play();
  const joystick = page.getByLabel('移动摇杆');
  await joystick.waitFor();
  const box = await joystick.boundingBox();
  assert(box && box.x < 200);
  const cdp = await page.context().newCDPSession(page);
  const start = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const move = { ...start, x: start.x + box.width * 0.42 };
  const dispatch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await dispatch('touchStart', start);
  await dispatch('touchMove', move);
  await dispatch('touchStart', move, { id: 2, x: 535, y: 180 });
  await dispatch('touchMove', move, { id: 2, x: 600, y: 220 });
  const knob = joystick.locator('span');
  assert.match(await knob.evaluate((n) => n.style.transform), /translate/);
  await dispatch('touchCancel');
  assert.equal(await knob.evaluate((n) => n.style.transform), '');
  await input([], 0.07);
  await device('touch');
  await input([], 0.85);
  await device('gamepad');
  await joystick.waitFor({ state: 'hidden' });
  await input([], 0, false);
  await device('touch');
  await joystick.waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.documentElement.dataset.gameLayout === 'sideways');
  await phase('world');
  assert.deepEqual(
    await page.locator('#root').evaluate((el) => [el.clientWidth, el.clientHeight]),
    [844, 390]
  );
  await page.waitForFunction(() => document.querySelector('canvas')?.clientWidth === 844);
  await page.locator('.world-nav [data-key="b"]').tap();
  await phase('bag');
  await page.locator('[data-game-scope="bag"] .ink-back').tap();
  await phase('world');
  await page.setViewportSize({ width: 568, height: 320 });
  await page.waitForFunction(() => document.documentElement.dataset.gameLayout === 'normal');
  await phase('world');
  await joystick.waitFor();
  await close();
  console.log('OK  Landscape joystick, multitouch, cancel, hotplug and rotation');
}

const dev = await createServer({
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
  cacheDir: '.cache/game-ui-smoke',
});
let browser;
try {
  await dev.listen();
  const url = dev.resolvedUrls.local[0];
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  await desktop(browser, url);
  await battle(browser, url);
  await mobile(browser, url);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await dev.close();
}
