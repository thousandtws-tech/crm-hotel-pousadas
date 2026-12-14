const LOGIN_ENTRY = 'src/app/features/auth/login.component.ts';

function normalize(file) {
  return file.replaceAll('\\', '/').replace(/^\.\//, '');
}

/**
 * Mantém o shell/login íntegros antes do VERSION_READY, sem baixar
 * antecipadamente os chunks de rotas internas. Usa o grafo real do build.
 */
export function selectStartupAssets(manifest, outputs, bundle) {
  const group = manifest.assetGroups?.find((entry) => entry.name === 'app');
  if (!group || group.installMode !== 'prefetch' || !outputs) {
    throw new Error('O cache inicial requer o grupo app e as estatísticas do build browser');
  }
  const entries = new Map(Object.entries(outputs).map(([file, info]) => [normalize(file), info]));
  const loginEntries = [...entries].filter(([, info]) =>
    typeof info.entryPoint === 'string' && normalize(info.entryPoint) === LOGIN_ENTRY);
  if (loginEntries.length !== 1) throw new Error('Bundle de login não identificado no build browser');

  const eager = new Set();
  function visit(file) {
    if (eager.has('/' + file)) return;
    const info = entries.get(file);
    if (!info || !group.urls.includes('/' + file) || !manifest.hashTable?.['/' + file]) {
      throw new Error('Dependência inicial ausente do manifesto Angular: ' + file);
    }
    eager.add('/' + file);
    for (const dep of info.imports ?? []) {
      if (dep.kind === 'import-statement' && !dep.external) visit(normalize(dep.path));
    }
  }
  visit(bundle);
  visit(loginEntries[0][0]);
  for (const url of group.urls) {
    if (/^\/polyfills-[a-z0-9_-]+\.js$/i.test(url)) visit(url.slice(1));
  }

  const lazy = group.urls.filter((url) => url.endsWith('.js') && !eager.has(url));
  if (lazy.length === 0) return manifest;
  const deferred = new Set(lazy);
  return {
    ...manifest,
    assetGroups: manifest.assetGroups.flatMap((entry) => entry === group
      ? [
          { ...entry, urls: entry.urls.filter((url) => !deferred.has(url)) },
          { name: 'route-code', installMode: 'lazy', updateMode: 'lazy',
            cacheQueryOptions: { ...entry.cacheQueryOptions }, urls: lazy, patterns: [] },
        ]
      : [entry]),
  };
}
