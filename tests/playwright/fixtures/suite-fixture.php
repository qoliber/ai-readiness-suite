<?php
/**
 * Qoliber Open Source Software
 *
 * @package   qoliber/ai-readiness-suite
 * @copyright Copyright (c) 2026 Qoliber (https://qoliber.com)
 * @license   MIT, see LICENSE.md
 */

declare(strict_types=1);

// The suite's own fixture: switches the storefront modules on for the default store view, writes
// robots.txt rules for its website, onboards one UCP platform profile and creates the catalog the
// regression specs read. Every change is recorded in a manifest first, so cleanup, or the next run
// after an interrupted one, puts the store back exactly as it was.
//
//   setup <token>                       configuration and three products named after the run token
//   visibility <sku> <1|2|3|4>          change a product's visibility, as an administrator would
//   store-status <sku> <1|2>            enable or disable a product for the default store view only
//   cleanup                             remove the products and restore every configuration value
//
// After each change it runs the scheduled index updates, as Magento's indexer cron does, and leaves
// cache invalidation to Magento: the specs check that every surface follows on its own.

use Magento\Catalog\Api\Data\ProductInterface;
use Magento\Catalog\Api\ProductRepositoryInterface;
use Magento\Catalog\Model\Product\Action as ProductAction;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Type;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ProductFactory;
use Magento\Framework\App\Area;
use Magento\Framework\App\Bootstrap;
use Magento\Framework\App\Cache\StateInterface as CacheState;
use Magento\Framework\App\Cache\TypeListInterface;
use Magento\Framework\App\ResourceConnection;
use Magento\Framework\App\State;
use Magento\Framework\Indexer\IndexerRegistry;
use Magento\Framework\Module\Manager;
use Magento\Framework\Mview\ProcessorInterface as MviewProcessor;
use Magento\Framework\Registry;
use Magento\Framework\UrlInterface;
use Magento\Store\Model\StoreManagerInterface;

$root = getcwd();
if ($root === false || !is_file($root . '/bin/magento') || !is_file($root . '/app/etc/env.php')) {
    throw new RuntimeException('Run the suite fixture from the Magento root.');
}
$environment = require $root . '/app/etc/env.php';
$allowed = getenv('AUDIT_QA_DATABASE') ?: 'ai_readiness_suite';
if (($environment['db']['connection']['default']['dbname'] ?? '') !== $allowed) {
    throw new RuntimeException('The suite fixture changes the database it runs on. Set AUDIT_QA_DATABASE to its name to confirm it is a test database.');
}

umask(0077);
$state = getenv('AUDIT_QA_RUNTIME_DIR') ?: $root . '/var/qoliber-qa';
if (!is_dir($state) && !mkdir($state, 0700, true) && !is_dir($state)) {
    throw new RuntimeException('Cannot create ' . $state . '.');
}
$lock = fopen($state . '/suite-fixture.lock', 'c');
if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
    throw new RuntimeException('Another command owns the suite fixture.');
}
$manifest = $state . '/suite-fixture.json';
$ledger = is_file($manifest) ? json_decode((string) file_get_contents($manifest), true, 32, JSON_THROW_ON_ERROR) : [];
$save = static function () use ($manifest, &$ledger): void {
    $pending = tempnam(dirname($manifest), 'suite-fixture-');
    if ($pending === false || file_put_contents($pending, json_encode($ledger, JSON_THROW_ON_ERROR)) === false
        || !rename($pending, $manifest)
    ) {
        throw new RuntimeException('Cannot persist the suite fixture manifest.');
    }
};

$mode = $argv[1] ?? '';
if (!in_array($mode, ['setup', 'visibility', 'store-status', 'cleanup'], true)) {
    throw new InvalidArgumentException('Use setup <token>, visibility <sku> <1-4>, store-status <sku> <1|2> or cleanup.');
}
if ($mode === 'cleanup' && $ledger === []) {
    exit;
}
if ($mode === 'setup' && $ledger !== []) {
    throw new RuntimeException('An existing suite fixture must be cleaned before setup.');
}
if (in_array($mode, ['visibility', 'store-status'], true) && !in_array($argv[2] ?? '', $ledger['products'] ?? [], true)) {
    throw new InvalidArgumentException('Only products the fixture created can change.');
}

require $root . '/app/bootstrap.php';
$manager = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$manager->get(State::class)->setAreaCode(Area::AREA_ADMINHTML);
$manager->get(Registry::class)->register('isSecureArea', true);
$resource = $manager->get(ResourceConnection::class);
$connection = $resource->getConnection();
$configTable = $resource->getTableName('core_config_data');
$repository = $manager->get(ProductRepositoryInterface::class);
$default = $manager->get(StoreManagerInterface::class)->getDefaultStoreView();
$storeId = (int) $default->getId();

// Runs what Magento's two indexer cron jobs run: indexer_update_all_views applies the changelogs
// product saves wrote, and indexer_reindex_all_invalid rebuilds an index something invalidated.
$updateIndexes = static function () use ($manager): void {
    $manager->get(MviewProcessor::class)->update('indexer');
    $registry = $manager->get(IndexerRegistry::class);
    foreach (['catalog_product_attribute', 'catalog_product_price', 'cataloginventory_stock', 'inventory',
        'catalogsearch_fulltext'] as $indexer) {
        try {
            $index = $registry->get($indexer);
        } catch (\InvalidArgumentException) {
            continue;
        }
        if ($index->isInvalid()) {
            $index->reindexAll();
        }
    }
};

if ($mode === 'setup') {
    $token = $argv[2] ?? '';
    if (preg_match('/^[a-z0-9]{6,16}$/D', $token) !== 1) {
        throw new InvalidArgumentException('Pass a lowercase alphanumeric run token.');
    }
    $ledger = ['token' => $token, 'config' => [], 'products' => []];
    $save();

    $websiteId = (int) $default->getWebsiteId();
    $profile = 'https://agent.example.test/.well-known/ucp';
    $settings = [
        ['stores', $storeId, 'agent_readiness/general/enabled', '1'],
        ['stores', $storeId, 'agent_readiness/search/enabled', '1'],
        ['stores', $storeId, 'qoliber_markdown_content/general/enabled', '1'],
        ['stores', $storeId, 'qoliber_ucp/general/enabled', '1'],
        ['stores', $storeId, 'qoliber_ucp/general/mcp_enabled', '1'],
        ['stores', $storeId, 'qoliber_ucp/general/platform_profiles', json_encode([$profile => ['ucp' => [
            'version' => '2026-08-25',
            'capabilities' => [
                'dev.ucp.shopping.catalog.search' => [['version' => '2026-08-25']],
                'dev.ucp.shopping.catalog.lookup' => [['version' => '2026-08-25']],
            ],
        ]]], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)],
        ['websites', $websiteId, 'design/search_engine_robots/custom_instructions',
            "User-agent: *\nDisallow: /checkout/\nContent-Signal: search=yes, ai-input=yes, ai-train=no"],
    ];
    foreach ($settings as [$scope, $scopeId, $path, $value]) {
        $row = ['scope' => $scope, 'scope_id' => $scopeId, 'path' => $path];
        $prior = $connection->fetchRow($connection->select()->from($configTable)
            ->where('scope = ?', $scope)->where('scope_id = ?', $scopeId)->where('path = ?', $path));
        $ledger['config'][] = [$row, $prior];
        $save();
        $connection->insertOnDuplicate($configTable, $row + ['value' => $value], ['value']);
    }

    // Visible in catalog and search; not visible on its own; and visible but disabled in this store view.
    $products = [
        'visible' => ['Visible', Visibility::VISIBILITY_BOTH, '42.50', 7],
        'hidden' => ['Hidden', Visibility::VISIBILITY_NOT_VISIBLE, '13.00', 3],
        'off' => ['Store-disabled', Visibility::VISIBILITY_BOTH, '21.00', 5],
    ];
    foreach ($products as $role => [$label, $visibility, $price, $quantity]) {
        $sku = 'QA-AGENT-' . strtoupper($role) . '-' . strtoupper($token);
        $ledger['products'][$role] = $sku;
        $save();
        /** @var ProductInterface $product */
        $product = $manager->get(ProductFactory::class)->create();
        $product->setTypeId(Type::TYPE_SIMPLE)->setAttributeSetId($product->getDefaultAttributeSetId())
            ->setSku($sku)->setName('Agent QA ' . $label . ' Lamp ' . $token)
            ->setUrlKey('agent-qa-' . $role . '-lamp-' . $token)
            ->setPrice($price)->setVisibility($visibility)->setStatus(Status::STATUS_ENABLED)
            ->setWebsiteIds([$websiteId])->setWeight(1)
            ->setDescription('A reading lamp that the Agent Readiness suite creates for run ' . $token . '.')
            ->setStockData(['qty' => $quantity, 'is_in_stock' => 1, 'manage_stock' => 1, 'use_config_manage_stock' => 0]);
        $repository->save($product);
    }
    $offId = (int) $repository->get($ledger['products']['off'])->getId();
    $manager->get(ProductAction::class)->updateAttributes([$offId], ['status' => Status::STATUS_DISABLED], $storeId);
    $updateIndexes();

    $modules = $manager->get(Manager::class);
    $names = ['Qoliber_AgentReadiness', 'Qoliber_AgentReadinessMarkdown', 'Qoliber_AgentReadinessUcp',
        'Qoliber_MarkdownContent', 'Qoliber_Ucp', 'Qoliber_UcpMcp'];
    $ledger['storefront'] = [
        'storeId' => $storeId,
        'url' => rtrim($default->getBaseUrl(UrlInterface::URL_TYPE_LINK, $default->isFrontUrlSecure()), '/') . '/',
        'modules' => array_combine($names, array_map($modules->isEnabled(...), $names)),
        'markdownCache' => $manager->get(CacheState::class)->isEnabled('qoliber_markdown_content'),
        'profile' => $profile,
    ];
    $save();
    // Configuration is read from the config cache; products follow their own cache tags.
    $manager->get(TypeListInterface::class)->cleanType('config');
    $manager->get(TypeListInterface::class)->cleanType('full_page');
    $manager->get(TypeListInterface::class)->cleanType('qoliber_markdown_content');
} elseif ($mode === 'visibility') {
    $value = (int) ($argv[3] ?? 0);
    if (!in_array($value, [1, 2, 3, 4], true)) {
        throw new InvalidArgumentException('Visibility is 1, 2, 3 or 4.');
    }
    $product = $repository->get($argv[2], true, 0, true);
    $product->setVisibility($value);
    $repository->save($product);
    $updateIndexes();
} elseif ($mode === 'store-status') {
    $value = (int) ($argv[3] ?? 0);
    if (!in_array($value, [Status::STATUS_ENABLED, Status::STATUS_DISABLED], true)) {
        throw new InvalidArgumentException('Status is 1 (enabled) or 2 (disabled).');
    }
    // A store-view value, set the way the admin's Update attributes action sets it for one store view.
    $id = (int) $repository->get($argv[2])->getId();
    $manager->get(ProductAction::class)->updateAttributes([$id], ['status' => $value], $storeId);
    $updateIndexes();
} else {
    foreach ($ledger['products'] ?? [] as $sku) {
        try {
            $repository->deleteById($sku);
        } catch (\Magento\Framework\Exception\NoSuchEntityException) {
            // Never created, or already removed.
        }
    }
    foreach (array_reverse($ledger['config'] ?? []) as [$row, $prior]) {
        $connection->delete($configTable, [
            'scope = ?' => $row['scope'], 'scope_id = ?' => $row['scope_id'], 'path = ?' => $row['path'],
        ]);
        if ($prior !== false) {
            $connection->insert($configTable, $prior);
        }
    }
    // The store is back as it was; its indexes are derived data that Magento's cron rebuilds. A
    // failing search service must not keep the manifest, or every later run would fail here too.
    try {
        $updateIndexes();
    } catch (\Throwable $error) {
        fwrite(STDERR, 'The products and settings are restored, but the indexes could not be updated: '
            . strtok($error->getMessage(), "\n") . "\n");
    }
    foreach (['config', 'full_page', 'qoliber_markdown_content'] as $type) {
        $types = $manager->get(TypeListInterface::class);
        if (array_key_exists($type, $types->getTypes())) {
            $types->cleanType($type);
        }
    }
    unlink($manifest);
    exit;
}

echo json_encode($ledger, JSON_THROW_ON_ERROR);
