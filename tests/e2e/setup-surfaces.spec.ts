import { expect, test } from '@playwright/test';
import { installMockApp, makeCustomerInstance, makeLiveProject } from './utils/mock-app';

test('mapping page can save and continue to articles', async ({ page }) => {
  const project = makeLiveProject('project-alpha', 'Alpha Project', 'alphaaaaaaaaaaaaaaaaaa');

  await installMockApp(page, {
    signedIn: true,
    projects: [project],
    customerInstances: [makeCustomerInstance('alphaaaaaaaaaaaaaaaaaa')],
  });

  await page.goto('/projects/project-alpha/mapping');

  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save Mapping' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save Mapping' }).click();
  await expect(page.getByText('Mapping saved.')).toBeVisible();

  await page.getByRole('button', { name: 'Save And Open Articles' }).click();
  await expect(page).toHaveURL(/\/projects\/project-alpha\/articles$/);
});

test('settings page can rename project and open mapping', async ({ page }) => {
  const project = makeLiveProject('project-alpha', 'Alpha Project', 'alphaaaaaaaaaaaaaaaaaa');

  await installMockApp(page, {
    signedIn: true,
    projects: [project],
    customerInstances: [makeCustomerInstance('alphaaaaaaaaaaaaaaaaaa')],
  });

  await page.goto('/projects/project-alpha/settings');

  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Change' }).first().click();
  await page.getByPlaceholder('TheSupaPress project name').fill('Alpha Project Updated');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByRole('main').getByText('Alpha Project Updated')).toBeVisible();

  await page.getByRole('button', { name: 'Open Mapping' }).click();
  await expect(page).toHaveURL(/\/projects\/project-alpha\/mapping$/);
});
