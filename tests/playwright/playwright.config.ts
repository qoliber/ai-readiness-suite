import { defineConfig } from '@playwright/test';
import { ORIGIN } from './helpers/suite';

// Protocol-level tests: they request the storefront the way an agent does and need no browser.
// One worker: the specs change the same products and settings in turn.
export default defineConfig({
    testDir: './specs',
    globalSetup: './global-setup.ts',
    workers: 1,
    fullyParallel: false,
    forbidOnly: Boolean(process.env.CI),
    retries: 0,
    timeout: 180_000,
    expect: { timeout: 20_000 },
    reporter: [['list']],
    use: { baseURL: ORIGIN, ignoreHTTPSErrors: true },
});
