import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const screenshots = process.env.FEATUREFLOW_SCREENSHOT_DIR;
const widths = [375, 768, 1024, 1440];

async function noHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    page: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions).toEqual({ page: page.viewportSize()!.width, content: page.viewportSize()!.width });
}

async function capture(page: Page, filename: string) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.screenshot({ path: join(screenshots, filename), fullPage: true, animations: 'disabled' });
}

function monitor(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) problems.push(response.status() + ' ' + response.url());
  });
  page.on('requestfailed', req => {
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(req.url() + ': ' + req.failure()?.errorText);
  });
  return problems;
}

for (const width of widths) {
  test(`public routes render without overflow or asset errors at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width <= 768 ? 900 : 960 });
    const problems = monitor(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Release with');
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    const brand = page.getByRole('banner').locator('img[src="/featureflow.svg"]');
    await expect(brand).toBeVisible();
    await expect.poll(() => brand.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    await noHorizontalOverflow(page);
    await capture(page, `featureflow-home-${width}.png`);

    await page.getByRole('link', { name: 'Try the live playground' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(page.getByRole('heading', { name: /^Release playground\s*\.$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Evaluate flag' })).toBeVisible();
    await noHorizontalOverflow(page);
    await capture(page, `featureflow-playground-${width}.png`);

    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Docs' }).click();
    await expect(page.getByRole('heading', { name: /^Documentation\s*\.$/ })).toBeVisible();
    await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'HTTP API' }).click();
    await expect(page).toHaveURL(/\/docs#http-api$/);
    await noHorizontalOverflow(page);

    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(page.getByRole('heading', { name: /^Privacy\s*\.$/ })).toBeVisible();
    await noHorizontalOverflow(page);

    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByLabel('Email address')).toBeVisible();
    await noHorizontalOverflow(page);

    await page.getByRole('link', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
    await expect(page.getByLabel('Display name')).toBeVisible();
    await noHorizontalOverflow(page);

    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
    await noHorizontalOverflow(page);
    expect(problems).toEqual([]);
  });
}

test('simulator uses current user context and changes the example UI without network', async ({ page, context }) => {
  await page.goto('/demo');
  const output = page.getByRole('region', { name: 'Evaluation result' }).locator('pre');
  const parse = async () => JSON.parse((await output.textContent())!);
  const evaluate = () => page.getByRole('button', { name: 'Evaluate flag' }).click();
  const rollout = page.getByRole('slider');
  await context.setOffline(true);
  await page.getByLabel('User ID').fill('browser-qa-user');
  await expect(page.getByRole('status')).toContainText('Inputs changed');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: false, reason: 'DEFAULT' });
  await expect(page.getByRole('heading', { name: 'Workspace overview' })).toBeVisible();
  await page.getByLabel('User ID').fill('user-a');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: true, reason: 'ROLLOUT_MATCH' });
  await page.getByLabel('User ID').fill('user-b');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: false, reason: 'DEFAULT' });
  await rollout.focus();
  await page.keyboard.press('End');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: true, reason: 'ROLLOUT_MATCH' });
  await expect(page.getByRole('heading', { name: 'The new dashboard' })).toBeVisible();
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: true, reason: 'ROLLOUT_MATCH' });
  await rollout.focus();
  await page.keyboard.press('Home');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'new-dashboard', value: false, reason: 'DEFAULT' });
  await page.getByLabel('User role').selectOption('beta');
  await page.getByRole('combobox', { name: 'Feature', exact: true }).selectOption('announcement-banner');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'announcement-banner', value: true, reason: 'TARGETING_MATCH' });
  await expect(page.getByText('New: scheduled reports are ready to try!')).toBeVisible();
  await page.getByLabel('Enable flag').uncheck();
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'announcement-banner', value: false, reason: 'FLAG_DISABLED' });
  await expect(page.getByText('New: scheduled reports are ready to try!')).toHaveCount(0);
  await page.getByLabel('Enable flag').check();
  await page.getByRole('combobox', { name: 'Feature', exact: true }).selectOption('experiment-button');
  await evaluate();
  await expect(page.getByRole('link', { name: 'Try experimental action' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Feature', exact: true }).selectOption('compact-layout');
  await evaluate();
  expect(await parse()).toMatchObject({ flagKey: 'compact-layout', value: true });
  await expect(page.locator('.example-app.compact')).toBeVisible();
  await page.getByLabel('User ID').clear();
  expect(await page.getByLabel('User ID').evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(true);
});

test('keyboard skip link, slider and reduced-motion preference', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  await expect(page.getByRole("main")).toBeFocused();
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const motion = await page.locator('.hero-effect').evaluate(element => getComputedStyle(element).animationDuration);
  const milliseconds = motion.endsWith('ms') ? Number.parseFloat(motion) : Number.parseFloat(motion) * 1000;
  expect(milliseconds).toBeLessThanOrEqual(0.01);
  await page.goto('/demo');
  const slider = page.getByRole('slider');
  await slider.focus();
  await expect(slider).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('36');
  await page.getByRole('button', { name: 'Evaluate flag' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Inputs changed' })).toHaveCount(0);
});

test('copy evaluation and return from an invalid route', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/demo');
  await page.getByRole('region', { name: 'Evaluation result' }).getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toMatchObject({flagKey: 'new-dashboard'});
  await page.goto('/this-route-does-not-exist');
  await expect(page.getByRole('heading', { name: /^Off the map\s*\.$/ })).toBeVisible();
  await page.getByRole('link', { name: 'Back to FeatureFlow' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('unconfigured workspace is explicit and disables sign-in without blocking the demo', async ({ page }) => {
  test.skip(process.env.FEATUREFLOW_EXPECT_UNCONFIGURED !== '1', 'Run against an intentionally unconfigured FeatureFlow build.');
  await page.goto('/app/projects');
  await expect(page.getByRole('heading', { name: /^Workspace not configured\s*\.$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New project' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open playground' }).click();
  await expect(page.getByRole('button', { name: 'Evaluate flag' })).toBeEnabled();
  await page.goto('/login');
  await expect(page.getByText(/Workspace authentication isn’t configured/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
});
