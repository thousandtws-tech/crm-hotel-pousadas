# Estoque por quarto

Na área administrativa, abra **Suprimentos → Estoque por quarto**. A lista usa as acomodações ativas do cadastro, sem criar quartos novos. A gerência configura a quantidade esperada de cada item do catálogo por quarto. O saldo físico inicia em zero; use a conferência com justificativa para registrar a contagem inicial.

- **Reposição, consumo e perda:** alteram só o quarto selecionado.
- **Transferência:** configure o mesmo item no destino antes de transferir. Os dois saldos e o histórico são gravados na mesma transação.
- **Conferência:** informe o total contado, não a diferença. O histórico registra a diferença, a justificativa, o horário e o funcionário.
- **Alerta:** aparece no quarto quando o saldo está abaixo da quantidade esperada.

O módulo não altera o estoque central nem lança cobranças no frigobar. Se uma movimentação ficar sem confirmação, use **Tentar novamente** na mesma tela; ela reutiliza a identificação da operação em vez de criar outra.

A migração `0094_estoque_quarto.sql` deve ser aplicada ao banco do ambiente em que o módulo será usado. Para validar o comportamento, aplique as migrações em um banco descartável e execute `server/scripts/test-estoque-quartos.sql` com `psql -v ON_ERROR_STOP=1`. O teste do painel em `client/e2e/admin-estoque-quarto.spec.ts` usa uma API simulada.
