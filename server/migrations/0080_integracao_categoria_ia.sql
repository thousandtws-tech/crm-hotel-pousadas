-- 0080: AI Integration Hub — a CHECK de `integracao.categoria` ficou
-- presa nas 5 categorias originais e nunca foi ampliada quando
-- `governo` (serpro) e `google` entraram — e `ia` agora falharia com
-- 23514 (→ 422 RegraNegocio) no INSERT de `garantir`.
-- Amplia para o conjunto completo retornado por ProvedorIntegracao::categoria().

ALTER TABLE integracao DROP CONSTRAINT integracao_categoria_check;
ALTER TABLE integracao ADD CONSTRAINT integracao_categoria_check
  CHECK (categoria IN (
    'pagamento', 'comunicacao', 'fiscal', 'seguranca',
    'distribuicao', 'governo', 'google', 'ia'
  ));
