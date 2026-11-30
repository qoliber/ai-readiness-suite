// The bundle's integration suite: where Magento is, how to run PHP in it, the run lock every Qoliber
// QA suite in the installation shares, and the suite fixture. Self-contained, so the suite runs from a
// checkout of the qoliber/ai-readiness-suite repository against any Magento root (MAGENTO_ROOT).
import { execFile, execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

function findMagentoRoot(): string {
    if (process.env.MAGENTO_ROOT) {
        const root = path.resolve(process.env.MAGENTO_ROOT);
        if (!fs.existsSync(path.join(root, 'bin/magento'))) throw new Error(`MAGENTO_ROOT ${root} has no bin/magento.`);
        return root;
    }
    for (const start of [process.cwd(), __dirname]) {
        for (let directory = start; ; directory = path.dirname(directory)) {
            if (fs.existsSync(path.join(directory, 'bin/magento')) && fs.existsSync(path.join(directory, 'app/etc/env.php'))) {
                return directory;
            }
            if (path.dirname(directory) === directory) break;
        }
    }
    throw new Error('No Magento installation found above this suite. Set MAGENTO_ROOT.');
}

export const MAGENTO_ROOT = findMagentoRoot();
export const PHP = process.env.AUDIT_QA_PHP || 'php';
export const RUNTIME_DIR = path.join(MAGENTO_ROOT, 'var/qoliber-qa');
/** Shared with the audit package's suite: one QA run per installation at a time. */
export const RUN_LOCK = path.join(RUNTIME_DIR, 'run.lock');
export const MANIFEST = path.join(RUNTIME_DIR, 'suite-fixture.json');
const FIXTURE = path.join(__dirname, '..', 'fixtures', 'suite-fixture.php');

export const PRODUCTION = /'MAGE_MODE'\s*=>\s*'production'/.test(fs.readFileSync(path.join(MAGENTO_ROOT, 'app/etc/env.php'), 'utf8'));

function baseUrl(): string {
    if (!process.env.AUDIT_QA_BASE_URL) {
        process.env.AUDIT_QA_BASE_URL = execFileSync(PHP, ['bin/magento', 'config:show', 'web/secure/base_url'], {
            cwd: MAGENTO_ROOT, env: { ...process.env, XDEBUG_MODE: 'off' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
    }
    return new URL(process.env.AUDIT_QA_BASE_URL).href;
}

export const BASE_URL = baseUrl();
export const ORIGIN = new URL(BASE_URL).origin;

const BOOTSTRAP = String.raw`
require getcwd() . '/app/bootstrap.php';
$manager = Magento\Framework\App\Bootstrap::create(BP, $_SERVER)->getObjectManager();
$manager->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
`;

/** Runs PHP inside Magento in the adminhtml area, with `$manager` and `$argv`, and returns the JSON it echoes. */
export async function runInMagento<T>(code: string, args: string[] = []): Promise<T> {
    const { stdout } = await promisify(execFile)(PHP, ['-r', BOOTSTRAP + code, '--', ...args], {
        cwd: MAGENTO_ROOT, env: { ...process.env, XDEBUG_MODE: 'off' }, timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(stdout) as T;
}

/** Runs the suite fixture: storefront module settings, robots.txt rules and the catalog. */
export function suiteFixture(...args: string[]): string {
    return execFileSync(PHP, [FIXTURE, ...args], {
        cwd: MAGENTO_ROOT,
        env: { ...process.env, XDEBUG_MODE: 'off', AUDIT_QA_RUNTIME_DIR: RUNTIME_DIR },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 300_000,
    }).trim();
}

// A helper PHP process holds flock() on the run lock for the whole run: the kernel grants it to one
// process at a time and releases it when that process ends, so a crashed run never leaves it behind.
const HOLD = String.raw`
$handle = fopen($argv[1], 'c');
if ($handle === false || !flock($handle, LOCK_EX | LOCK_NB)) {
    exit(3);
}
ftruncate($handle, 0);
fwrite($handle, (string) getmypid());
fflush($handle);
fwrite(STDOUT, "locked\n");
while (!feof(STDIN)) {
    fread(STDIN, 1024);
}
`;

export async function acquireRunLock(): Promise<{ release(): Promise<void> }> {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true, mode: 0o700 });
    const holder = spawn(PHP, ['-r', HOLD, '--', RUN_LOCK], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, XDEBUG_MODE: 'off' } });
    const exited = new Promise<number | null>(resolve => holder.once('exit', code => resolve(code)));
    await new Promise<void>((resolve, reject) => {
        let output = '';
        holder.stdout.on('data', chunk => {
            output += chunk;
            if (output.includes('locked\n')) resolve();
        });
        holder.once('error', reject);
        void exited.then(code => reject(new Error(code === 3
            ? `Another Qoliber QA run holds ${RUN_LOCK}. Wait for it to finish.`
            : `The run lock helper exited with code ${code}.`)));
    });
    holder.unref();
    return {
        async release() {
            holder.stdin.end();
            await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5_000))]);
            if (holder.exitCode === null) holder.kill();
        },
    };
}

export type SiblingModule = 'Qoliber_AgentReadiness' | 'Qoliber_AgentReadinessMarkdown' | 'Qoliber_AgentReadinessUcp'
    | 'Qoliber_MarkdownContent' | 'Qoliber_Ucp' | 'Qoliber_UcpMcp';

export interface SuiteState {
    token: string;
    products: { visible: string; hidden: string; off: string };
    storefront: {
        storeId: number;
        url: string;
        modules: Record<SiblingModule, boolean>;
        markdownCache: boolean;
        profile: string;
    };
}

export const STATE_ENV = 'SUITE_QA_STATE';

export function suiteState(): SuiteState {
    const raw = process.env[STATE_ENV];
    if (!raw) throw new Error('The suite fixture is missing. Run the suite with `npx playwright test`.');
    return JSON.parse(raw) as SuiteState;
}
