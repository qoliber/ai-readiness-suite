// The catalog regression: one product an agent may see and two it may not, read back from every
// surface that exposes the catalog. Magento's storefront search, Search for Agents, the product's
// Markdown page, UCP over REST and UCP over MCP must agree on which products exist, and on the SKU,
// URL, price and stock each of them shows. Changing a product's visibility or its status for the
// store view, the way an administrator does, must change every surface the same way, with no cache
// flush in between: the fixture only runs the index updates Magento's cron would.
import { test, expect, type APIRequestContext } from '@playwright/test';
import { suiteFixture, suiteState } from '../helpers/suite';

type Role = 'visible' | 'hidden' | 'off';
const ROLES: Role[] = ['visible', 'hidden', 'off'];
const PRICES: Record<Role, { minor: number; shown: string }> = {
    visible: { minor: 4250, shown: '$42.50' },
    hidden: { minor: 1300, shown: '$13.00' },
    off: { minor: 2100, shown: '$21.00' },
};
const SURFACES = ['magento search', 'search for agents', 'product markdown', 'ucp rest', 'ucp mcp'] as const;
type Surface = typeof SURFACES[number];

const state = () => suiteState();
const productUrl = (role: Role) => new URL(`agent-qa-${role}-lamp-${state().token}.html`, state().storefront.url).href;
const ucpHeaders = (id: string) => ({
    'Content-Type': 'application/json',
    'Request-Id': 'suite-' + id,
    'UCP-Agent': `profile="${state().storefront.profile}"`,
});

interface UcpVariant { sku: string; url: string; price: { amount: number; currency: string }; availability: { available: boolean } }
interface UcpProduct { url: string; title: string; variants: UcpVariant[] }

let searches = 0;
/** Product URLs on Magento's own search result page. */
async function magentoSearch(request: APIRequestContext): Promise<string[]> {
    // Magento's full-page cache keeps a search page with no results until it expires, since no
    // product tag marks it; a query string of its own reads the search index instead of that page.
    const response = await request.get(`catalogsearch/result/?q=${state().token}&suite_nonce=${Date.now()}-${searches++}`);
    expect(response.status()).toBe(200);
    return [...(await response.text()).matchAll(/class="product-item-link"\s+href="([^"]+)"/g)].map(match => match[1]);
}

/** Result URLs of Search for Agents, in Markdown. */
async function agentSearch(request: APIRequestContext): Promise<string[]> {
    const response = await request.get(`.well-known/search?q=${state().token}`, { headers: { Accept: 'text/markdown' } });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/markdown');
    return [...(await response.text()).matchAll(/^- \[[^\]]+\]\(<([^>]+)>\)/gm)].map(match => match[1]);
}

async function ucpRest(request: APIRequestContext): Promise<UcpProduct[]> {
    const response = await request.post('ucp/catalog/search', { headers: ucpHeaders('search'), data: { query: state().token } });
    expect(response.status()).toBe(200);
    return (await response.json()).products;
}

async function ucpMcp(request: APIRequestContext, tool = 'search_catalog', catalog: object = { query: state().token }): Promise<{
    products: UcpProduct[]; messages?: { code: string; content: string }[];
}> {
    const response = await request.post('ucp/mcp', {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
        data: {
            jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: { name: tool, arguments: { meta: { 'ucp-agent': { profile: state().storefront.profile } }, catalog } },
        },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.result?.isError, JSON.stringify(body)).toBe(false);
    return body.result.structuredContent;
}

/** Which of the three products each surface shows right now. */
async function shownBy(request: APIRequestContext): Promise<Record<Surface, Role[]>> {
    const byUrl = (urls: string[]) => ROLES.filter(role => urls.includes(productUrl(role)));
    const bySku = (products: UcpProduct[]) => ROLES.filter(role => products.some(product => (
        product.variants.some(variant => variant.sku === state().products[role])
    )));
    const markdown: Role[] = [];
    for (const role of ROLES) {
        const response = await request.get(productUrl(role), { headers: { Accept: 'text/markdown' } });
        expect([200, 404], `${role} product page`).toContain(response.status());
        if (response.status() === 200) markdown.push(role);
    }
    return {
        'magento search': byUrl(await magentoSearch(request)),
        'search for agents': byUrl(await agentSearch(request)),
        'product markdown': markdown,
        'ucp rest': bySku(await ucpRest(request)),
        'ucp mcp': bySku((await ucpMcp(request)).products),
    };
}

async function expectShown(request: APIRequestContext, roles: Role[]): Promise<void> {
    expect(await shownBy(request)).toEqual(Object.fromEntries(SURFACES.map(surface => [surface, roles])));
}

/** The SKU, URL, price and stock of a product on every surface that shows them. */
async function expectDetails(request: APIRequestContext, role: Role): Promise<void> {
    const sku = state().products[role];
    const url = productUrl(role);

    const page = await request.get(url, { headers: { Accept: 'text/markdown' } });
    const markdown = await page.text();
    expect(markdown).toContain(`url: "${url}"`);
    expect(markdown).toContain(`**SKU** ${sku}`);
    expect(markdown).toContain(PRICES[role].shown);
    expect(markdown).toContain('In stock');

    const variant = (products: UcpProduct[]) => products.flatMap(product => product.variants).find(found => found.sku === sku);
    for (const [surface, products] of [['ucp rest', await ucpRest(request)], ['ucp mcp', (await ucpMcp(request)).products]] as const) {
        expect(variant(products), `${surface} shows ${sku}`).toMatchObject({
            sku, url, price: { amount: PRICES[role].minor, currency: 'USD' }, availability: { available: true },
        });
    }
}

test.describe.configure({ mode: 'serial' });

test.describe('The catalog agents see', () => {
    test.beforeAll(() => {
        const { modules, markdownCache } = state().storefront;
        const missing = Object.entries(modules).filter(([, enabled]) => !enabled).map(([name]) => name);
        test.skip(missing.length > 0, `Needs the storefront modules ${missing.join(', ')}.`);
        expect(markdownCache, 'Enable the qoliber_markdown_content cache type, an install step of Markdown Content.').toBe(true);
    });

    test('every surface shows the visible product with its SKU, URL, price and stock, and neither of the others', async ({ request }) => {
        await expectShown(request, ['visible']);
        await expectDetails(request, 'visible');

        // Looking a product up by SKU is no way around its visibility.
        const { products, messages } = await ucpMcp(request, 'lookup_catalog', { ids: [state().products.hidden, state().products.off] });
        expect(products).toEqual([]);
        expect(messages?.map(message => [message.code, message.content])).toEqual([
            ['not_found', state().products.hidden], ['not_found', state().products.off],
        ]);
        const lookup = await request.post('ucp/catalog/lookup', {
            headers: ucpHeaders('lookup'), data: { ids: [state().products.visible, state().products.hidden] },
        });
        expect((await lookup.json()).products.map((product: UcpProduct) => product.variants[0].sku)).toEqual([state().products.visible]);
    });

    test('hiding the product takes it off every surface, and showing it again brings it back', async ({ request }) => {
        suiteFixture('visibility', state().products.visible, '1');
        await expectShown(request, []);
        suiteFixture('visibility', state().products.visible, '4');
        await expectShown(request, ['visible']);
    });

    test('disabling the product for the store view takes it off every surface, and enabling it brings it back', async ({ request }) => {
        suiteFixture('store-status', state().products.visible, '2');
        await expectShown(request, []);
        suiteFixture('store-status', state().products.visible, '1');
        await expectShown(request, ['visible']);
    });

    test('enabling a product for the store view adds it to every surface with its own price', async ({ request }) => {
        suiteFixture('store-status', state().products.off, '1');
        await expectShown(request, ['visible', 'off']);
        await expectDetails(request, 'off');
        suiteFixture('store-status', state().products.off, '2');
        await expectShown(request, ['visible']);
    });
});
