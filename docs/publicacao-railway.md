# Publicação pelo GitHub Actions

O workflow CRM CI valida a API Rust em PostgreSQL descartável, o admin, o site, as jornadas Playwright e a Maria. O job validated depende de todos eles. A publicação não usa Jenkins.

## Produção

1. Grave RAILWAY_TOKEN como segredo do ambiente production no GitHub. Use um token de projeto do Railway limitado ao ambiente de produção. A regra desse ambiente no GitHub admite somente a branch main.
2. Aguarde o sucesso de CRM CI para o commit da main.
3. Execute Railway production em Actions, selecione main e o serviço. O InfinitePay faz parte do api-server-rust. Mantenha o checkout desativado enquanto a homologação estiver pendente.
4. Confira o registro da execução. O script identifica o deployment pela mensagem com SHA, número da execução e tentativa. Ele exige três verificações consecutivas de sucesso e consulta HTTP para API, admin e site.

## Compatibilidade com o Neon

O arquivo scripts/production-schema.json contém as versões e somas SHA-384 registradas no Neon quando a proteção foi criada. Não contém dados de hóspedes. O comando `node scripts/check-production-schema.mjs` compara o repositório com esse registro. A verificação é local e não substitui o controle de migrações do SQLx.

Para a primeira publicação conjunta, recupere os fontes da versão em produção, inclusive as migrações ausentes e os bytes originais das versões divergentes. Valide a transição em uma cópia isolada do esquema, incluindo a migração 200 e a 201, que foi instalada separadamente e registrada em infinitepay_schema_history. A 201 cria objetos e não pode ser executada duas vezes. Reconcilie o histórico com uma migração revisada, valide a reversão e atualize o registro a partir da base verificada. Preserve as somas originais registradas no banco.

Se o deployment falhar, confira o status da versão anterior e os logs do serviço. O workflow não faz rollback automático. Antes de restaurar a imagem anterior, confira a compatibilidade dela com o esquema atual.
