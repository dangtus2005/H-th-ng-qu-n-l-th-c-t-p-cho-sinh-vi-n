const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

module.exports = async function ({ base, campaignId, student, lecturer }) {
  const pw = process.env.PLAYWRIGHT_MODULE;
  const browser = pw
    ? await require(pw).chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN })
    : await require('puppeteer').launch({ headless: true });
  try {
    const page = await browser.newPage();
    const select = (selector, value) =>
      pw ? page.selectOption(selector, value) : page.select(selector, value);
    const viewport = (width) =>
      pw
        ? page.setViewportSize({ width, height: 1000 })
        : page.setViewport({ width, height: 1000 });
    const waitTitle = (fn, value) =>
      pw ? page.waitForFunction(fn, value) : page.waitForFunction(fn, {}, value);
    const setSession = async (token) => {
      const cookie = { name: 'qlth_session', value: token, url: base, path: '/api/v1', httpOnly: true };
      if (pw) {
        const { url, ...properties } = cookie;
        await page.context().addCookies([{ ...properties, domain: new URL(url).hostname }]);
      } else {
        await page.setCookie(cookie);
      }
    };
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base + '/health');
    await setSession(student.token);
    await page.goto(base + '/#thesis-topics');
    await page.waitForSelector('[data-prep-campaign]');
    await select('[data-prep-campaign]', campaignId);
    await page.waitForSelector('form[data-prep="topic"]');
    const label = await page.$eval(
      '[data-prep-campaign]',
      (select) => select.selectedOptions[0].textContent,
    );
    assert.ok(label.includes('2092–2093'), label);
    const title = 'Ứng dụng luyện tập từ vựng qua hình ảnh';
    const form = 'form[data-prep="topic"]';
    await page.type(`${form} [name="title_vi"]`, title);
    await page.type(`${form} [name="research_field"]`, 'Giáo dục');
    await page.type(`${form} [name="description"]`, 'Học và ôn từ vựng dựa trên ảnh minh họa.');
    await select(`${form} [name="supervisor_id"]`, lecturer.id);
    for (const width of [375, 1440]) {
      await viewport(width);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
    }
    const [submitted] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith(`/campaigns/${campaignId}/topics`) &&
          response.request().method() === 'POST',
      ),
      page.click(`${form} [type="submit"]`),
    ]);
    assert.equal(submitted.status(), 201);
    const topic = await submitted.json();
    assert.equal(topic.status, 'PENDING_APPROVAL');
    await waitTitle(
      (title) =>
        [...document.querySelectorAll('details summary')].some((el) =>
          el.textContent.includes(title),
        ),
      title,
    );
    await setSession(lecturer.token);
    await page.reload();
    const review = `form[data-prep="review"][data-id="${topic.id}"]`;
    await page.waitForSelector(review, pw ? { state: 'attached' } : {});
    await page.$eval(review, (form) => form.closest('details').querySelector('summary').click());
    await page.waitForSelector(
      `${review} button[value="approve"]`,
      pw ? { state: 'visible' } : { visible: true },
    );
    assert.equal(await page.$(`${review} button[value="endorse"]`), null);
    for (const width of [375, 1440]) {
      await viewport(width);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await page.screenshot({
        path: path.join(os.tmpdir(), `ccpm-sprint3-complete-${width}.png`),
        fullPage: true,
      });
    }
    const [approved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith(`/topics/${topic.id}/review`) &&
          response.request().method() === 'POST',
      ),
      page.click(`${review} button[value="approve"]`),
    ]);
    assert.equal(approved.status(), 200);
    assert.equal((await approved.json()).status, 'APPROVED');
    await waitTitle(
      (title) =>
        [...document.querySelectorAll('details summary')].some(
          (el) => el.textContent.includes(title) && el.textContent.includes('Đã duyệt'),
        ),
      title,
    );
    await setSession(student.token);
    await page.reload();
    await waitTitle(
      (title) =>
        [...document.querySelectorAll('details summary')].some(
          (el) => el.textContent.includes(title) && el.textContent.includes('Đã duyệt'),
        ),
      title,
    );
    assert.deepEqual(errors, []);
    assert.equal(await page.$('#page-content .screen-error'), null);
    console.log(
      'Sprint 3 browser: student submission, lecturer final approval, student result, semester labels and 375/1440px layouts passed.',
    );
  } finally {
    await browser.close();
  }
};
