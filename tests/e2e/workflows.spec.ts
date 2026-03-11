import { expect, test } from '@playwright/test';
import { installMockApp, makeCustomerInstance, makeLiveProject } from './utils/mock-app';

test('sign in, create a project, complete onboarding, and open articles', async ({ page }) => {
  await installMockApp(page, {
    signedIn: false,
    projects: [],
    oauthProjects: [{ name: 'test project', ref: 'qnoeqvdpuhoruhfugpad' }],
    customerInstances: [
      makeCustomerInstance('qnoeqvdpuhoruhfugpad', [
        {
          id: 'post-1',
          title: 'Hello World',
          slug: 'hello-world',
          content: 'Draft content',
          updated_at: '2026-03-04T00:00:00.000Z',
        },
      ]),
    ],
  });

  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('owner@example.com');
  await page.getByPlaceholder('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/projects$/);
  await page.getByRole('button', { name: 'Create Project' }).click();

  await expect(page).toHaveURL(/\/projects\/.+\/setup$/);
  await expect(page.locator('select')).toBeVisible();

  await page.selectOption('select', 'qnoeqvdpuhoruhfugpad');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Choose access' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Articles', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save And Continue To Review' }).click();

  await expect(page.getByRole('heading', { name: 'Review and launch' })).toBeVisible();
  await page.getByRole('button', { name: 'Launch TheSupaPress' }).click();

  await expect(page).toHaveURL(/\/articles$/);
  await expect(page.getByText('Hello World')).toBeVisible();
});

test('user can switch between live projects from the topbar', async ({ page }) => {
  const alpha = makeLiveProject('project-alpha', 'Alpha Project', 'alphaaaaaaaaaaaaaaaaaa', [
    {
      id: 'alpha-post',
      title: 'Alpha Story',
      slug: 'alpha-story',
      content: 'Alpha content',
      updated_at: '2026-03-04T00:00:00.000Z',
    },
  ]);
  const beta = makeLiveProject('project-beta', 'Beta Project', 'betabbbbbbbbbbbbbbbbb', [
    {
      id: 'beta-post',
      title: 'Beta Story',
      slug: 'beta-story',
      content: 'Beta content',
      updated_at: '2026-03-04T00:00:00.000Z',
    },
  ]);

  await installMockApp(page, {
    signedIn: true,
    projects: [alpha, beta],
    customerInstances: [
      makeCustomerInstance('alphaaaaaaaaaaaaaaaaaa', [
        {
          id: 'alpha-post',
          title: 'Alpha Story',
          slug: 'alpha-story',
          content: 'Alpha content',
          updated_at: '2026-03-04T00:00:00.000Z',
        },
      ]),
      makeCustomerInstance('betabbbbbbbbbbbbbbbbb', [
        {
          id: 'beta-post',
          title: 'Beta Story',
          slug: 'beta-story',
          content: 'Beta content',
          updated_at: '2026-03-04T00:00:00.000Z',
        },
      ]),
    ],
  });

  await page.goto('/projects/project-alpha/articles');
  await expect(page.getByText('Alpha Story')).toBeVisible();

  await page.selectOption('header select', 'project-beta');
  await expect(page).toHaveURL(/\/projects\/project-beta\/articles$/);
  await expect(page.getByText('Beta Story')).toBeVisible();
});
