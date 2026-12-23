# Publicação pelo GitHub Actions

O workflow CRM CI valida a API Rust em PostgreSQL descartável, o admin, o site, as jornadas Playwright e a Maria. O job validated depende de todos eles. A publicação não usa Jenkins.

## Produção

1. Grave RAILWAY_TOKEN como segredo do ambiente production no GitHub. Use um token de projeto do Railway limitado ao ambiente de produção. A regra desse ambiente no GitHub admite somente a branch main.
2. Aguarde o sucesso de CRM CI para o commit da main.
3. Execute Railway production em Actions, selecione main e o serviço. O InfinitePay faz parte do api-server-rust. Mantenha o checkout desativado enquanto a homologação estiver pendente.
4. Confira o registro da execução. O script identifica o deployment pela mensagem com SHA, número da execução e tentativa. Ele exige três verificações consecutivas de sucesso e consulta HTTP para API, admin e site.

## Compatibilidade com o Neon

O manifesto server/migrations/production-schema.json fixa separadamente os 110 registros SQLx do Neon, os arquivos SQL do repositório e as extensões 200 e 201. A API antiga continua validando seu histórico original. Bancos novos usam o migrador normal.

- Rode `node scripts/check-production-schema.mjs` para verificar os arquivos locais.
- Para conferir o Neon, defina DATABASE_URL_UNPOOLED e EXPECTED_NEON_HOST no ambiente seguro e use `node scripts/check-production-schema.mjs --check-db`. O comando usa uma transação somente leitura.
- Para a transição inicial da base com 201 já registrada, use `--apply-200` no lugar de `--check-db`. A operação usa trava, verifica o histórico e executa a 200 uma vez. O registro adicional fica em infinitepay_schema_history. Não edite _sqlx_migrations.
- No api-server-rust ligado a essa base, configure CRM_SCHEMA_MODE=neon-v1. Nesse modo a API verifica os dois históricos e a estrutura ao iniciar. Não executa DDL. Novas migrações exigem revisão do manifesto, ensaio em uma branch temporária e aplicação explícita antes da troca da imagem.
- A compatibilidade de banco não garante que a versão do código preserve os recursos da imagem anterior. Verifique especialmente Drive, exportações, reservas e idiomas antes do deploy.

Se o deployment falhar, confira o status da versão anterior e os logs. O workflow não faz rollback automático.
