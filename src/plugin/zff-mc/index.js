/**
 * ZFF MC DSH plugin entry.
 *
 * Implementation lives in src/plugin/main.mjs (lifecycle/UI/prompts/CLI/tool policy). This
 * entry stays tiny so cordis can load the plugin without a 1,800-line module.
 */
export * from './src/plugin/config.mjs'
export * from './src/plugin/main.mjs'
