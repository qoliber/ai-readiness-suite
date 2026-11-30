// Takes the installation's QA run lock, which the audit package's suite shares, then switches the
// storefront modules on for the default store view and creates the catalog the specs read: three
// products named after a random run token. Teardown removes them and restores every setting.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { MANIFEST, STATE_ENV, acquireRunLock, suiteFixture } from './helpers/suite';

export default async function globalSetup(): Promise<() => Promise<void>> {
    const lock = await acquireRunLock();
    let created = false;
    const teardown = async (): Promise<void> => {
        try {
            if (created) suiteFixture('cleanup');
        } finally {
            await lock.release();
        }
    };
    try {
        // Left by an interrupted run; holding the lock proves no other run is using it.
        if (fs.existsSync(MANIFEST)) suiteFixture('cleanup');
        created = true;
        const token = 'qa' + crypto.randomBytes(4).toString('hex');
        process.env[STATE_ENV] = suiteFixture('setup', token);
    } catch (error) {
        await teardown();
        throw error;
    }
    return teardown;
}
