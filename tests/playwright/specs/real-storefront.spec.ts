// Audits the real Magento storefront of the default store view, with the storefront modules switched
// on by the suite fixture: proof that the audit and those modules agree. It runs the audit's scanner
// from Magento's DI container, as the admin report does, so it needs no browser.
import { test, expect } from '@playwright/test';
import { PRODUCTION, runInMagento, suiteState, type SiblingModule } from '../helpers/suite';

// Which checks each storefront module makes pass. robots.txt and its rules come from Magento's own
// robots.txt, which the fixture fills for the website.
const PASSES_BY_MODULE: [SiblingModule[], string[]][] = [
    [[], ['robots', 'ai_bot_rules', 'content_signals']],
    [['Qoliber_AgentReadiness'], ['link_headers', 'api_catalog', 'agent_skills', 'ard']],
    [['Qoliber_MarkdownContent'], ['markdown_negotiation']],
    [['Qoliber_AgentReadiness', 'Qoliber_AgentReadinessMarkdown', 'Qoliber_MarkdownContent'], ['search_for_agents']],
    [['Qoliber_Ucp'], ['ucp']],
    [['Qoliber_Ucp', 'Qoliber_UcpMcp'], ['mcp_server_card']],
];

const SCAN = String.raw`
$scanner = $manager->get(Qoliber\AgentReadinessAudit\Model\Scanner::class);
$groups = $scanner->scan($argv[1]);
$score = $manager->get(Qoliber\AgentReadinessAudit\Model\ReadinessScore::class)->calculate($groups);
$statuses = [];
foreach ($groups as $checks) {
    foreach ($checks as $id => $check) {
        $statuses[$id] = $check->status;
    }
}
echo json_encode(['statuses' => $statuses, 'level' => $score['level']], JSON_THROW_ON_ERROR);
`;

test('the storefront modules pass the audit checks they implement', async ({ request }) => {
    test.skip(PRODUCTION, 'Production mode refuses the local storefront, as the audit package suite proves.');
    test.setTimeout(120_000);
    const { url, modules } = suiteState().storefront;
    const enabled = (names: SiblingModule[]) => names.every(name => modules[name]);

    // Render the pages once, so the audit's 2.5-second request limit never meets a cold page.
    for (const accept of ['text/html', 'text/markdown']) {
        expect((await request.get(url, { headers: { Accept: accept } })).ok()).toBe(true);
    }

    const { statuses, level } = await runInMagento<{ statuses: Record<string, string>; level: number | null }>(SCAN, [url]);
    for (const [names, checks] of PASSES_BY_MODULE) {
        if (!enabled(names)) continue;
        for (const check of checks) {
            if (check in statuses) expect(statuses[check], `${check} (${names.join(', ') || 'Magento robots.txt'})`).toBe('pass');
        }
    }
    if (PASSES_BY_MODULE.every(([names]) => enabled(names)) && Object.keys(statuses).length === 24) {
        // Level 5 would also need Web Bot Auth, an A2A Agent Card or OAuth, which the store does not publish.
        expect(level).toBe(4);
    }
});
