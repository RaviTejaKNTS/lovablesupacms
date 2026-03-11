import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: {
    command: 'NEXT_E2E=1 npx next build && NEXT_E2E=1 npx next start -H 127.0.0.1 -p 3100',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: true,
    timeout: 240_000,
    env: {
      NEXT_PUBLIC_APP_SUPABASE_URL: 'https://appauth.supabase.co',
      NEXT_PUBLIC_APP_SUPABASE_ANON_KEY: 'test-anon-key',
      NEXT_PUBLIC_API_ORIGIN: '',
      APP_SUPABASE_URL: 'https://controlplane.supabase.co',
      APP_SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      APP_SECRETS_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
    },
  },
});
