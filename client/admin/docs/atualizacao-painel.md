# Atualizações do painel

O navegador e o desktop Online carregam o mesmo painel. Um push sozinho não exibe um aviso. O marcador de versão só é servido quando a nova imagem do admin está disponível. O Dockerfile gera `/release-version.json` e inclui a mesma informação no manifesto do Angular Service Worker.

- Com Service Worker ativo, o modal aguarda `VERSION_READY` para os arquivos essenciais da nova versão já baixados no dispositivo.
- Sem Service Worker controlando a aba, o painel compara o bundle carregado com o marcador da mesma origem, sem cache. A consulta ocorre ao abrir, ao voltar à aba ou reconectar, com limite de 15 segundos entre chamadas e varredura a cada três minutos.
- O modal espera a recepção terminar os formulários e fechar os diálogos. “Agora não” deixa o aviso disponível sem reabrir sozinho na mesma aba para aquela versão. Uma recarga só começa após confirmação e nova checagem de trabalho em andamento.
- Para uma nota curta da versão, passe `APP_RELEASE_SUMMARY` como argumento no build do admin. O valor vira texto público (máximo de 160 caracteres); não inclua segredos, identificadores de hóspedes ou dados internos.
- Depois do deploy, confira `/release-version.json?ngsw-bypass=true` e verifique que o bundle anunciado é o mesmo referenciado pelo `index.html`. O primeiro deploy instala a lógica para os próximos avisos; as abas que ainda executam código anterior precisam recarregar uma vez.

O instalador Windows e o laboratório offline têm um ciclo de versão separado. Não há download nem execução automática de binários. Antes de adicionar essa função, exigir um canal HTTPS controlado e verificação de assinatura e versão do pacote, e preservar o banco local durante atualização, teste de interrupção e retorno.

## Verificação em desenvolvimento

Compile o admin em modo produção e rode `node tools/write-release-version.mjs` no diretório do admin. O caso Playwright `admin-app-update.spec.ts` recebe `APP_UPDATE_DIST` apontando para `dist/admin/browser`; usa um domínio sintético, bloqueia rede externa e não toca na API real. 
## Cache inicial (admin online)
 
O build em Docker usa `npm run build -- --stats-json` e `node tools/write-release-version.mjs dist/admin/browser dist/admin/browser-stats.json`. O manifesto pré-carrega o login, as dependências estáticas, os estilos e o shell. O JavaScript de cada rota interna fica sob demanda. A lista de arquivos e seus hashes continuam no manifesto para garantir consistência. O arquivo de estatísticas fica fora da pasta pública.
 
`VERSION_READY` confirma que o conjunto inicial está pronto; não significa que todas as telas internas estejam disponíveis sem rede. O laboratório offline mantém build próprio, sem esse passo opcional. Para testar a divisão de cache, rode `node --test tools/startup-cache.test.mjs`.
