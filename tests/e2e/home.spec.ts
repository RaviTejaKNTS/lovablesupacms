import { expect, test } from '@playwright/test';
import { installMockApp } from './utils/mock-app';

test('signed-out home page sends the user to login', async ({ page }) => {
  await installMockApp(page, { signedIn: false, projects: [] });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();

  await page.getByRole('button', { name: 'Get Started' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('signed-in home page opens projects', async ({ page }) => {
  await installMockApp(page, { signedIn: true, projects: [] });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Open Projects' })).toBeVisible();

  await page.getByRole('button', { name: 'Open Projects' }).click();
  await expect(page).toHaveURL(/\/projects$/);
});
