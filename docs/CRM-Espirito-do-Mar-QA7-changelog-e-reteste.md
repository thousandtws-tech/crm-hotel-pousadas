# CRM Espírito do Mar: publicação da 7ª rodada e roteiro da 8ª

**09/12/2026, 19h31min34s (Brasília).** Painel **FTGJS6KG**. A API entrou no ar às 19h30min41s. Não houve migração, alteração de registros reais nem envio de e-mail. No CRM, o identificador aparece em **Menu do usuário → Versão desta aba**; o horário ao lado é o da compilação.

## Mudanças da 7ª rodada

| Item | Alteração | Validação |
| --- | --- | --- |
| P5 | **Recepção → Detalhe → Revisar check-in antecipado**: mostra data original, nova entrada, saída mantida, diárias adicionais, acréscimo e motivo obrigatório. A antecipação autorizada mantém a cobrança calculada. | Testes de tela e PostgreSQL isolado: abrir não altera; valor, conflito e permissão conferidos. |
| 10 | **Recepção → Reservas**, detalhe e **PDV → Quartos** usam o consumo lançado na conta. Na lista, o selo permanece em reserva finalizada com consumo válido. | Testes de navegador nas três telas e PostgreSQL: diária sozinha, comanda aberta e conta cancelada ou reembolsada não contam. |
| 14 | **Comunicação → Envios** identifica nova recusa de chave do Resend sem expor dados. O histórico foi preservado. | Três respostas simuladas: sucesso, chave rejeitada e limite. Entrega real não validada: ainda falta uma chave válida. |
| 17 | Mapa, pop-up, agenda e lista preservam a grafia cadastrada. A busca continua aceitando diferenças de caixa e acentos. | Testes com QA 01 e Ana McKay na renderização e nos nomes acessíveis. |
| 18 | Novos avisos de reserva, check-in, check-out e cancelamento identificam o hóspede. O operador permanece na auditoria, e o público dos avisos não mudou. | Ciclo completo com hóspede e operador distintos no PostgreSQL isolado. |
| Versão | **Menu do usuário → Versão desta aba** mostra a versão que está carregada e o horário de Brasília. | Adiar a atualização mantém a versão antiga; confirmar carrega a nova. |



Use um ambiente isolado com a mesma versão do painel e da API, envio externo desativado e dados sintéticos. Não apague dados nem repita cenários financeiros em produção. Registre **Menu do usuário → Versão desta aba** antes de testar; não use o texto do aviso de atualização como prova da versão carregada.

## Roteiro

1. **PDV / balcão:** inicialize o estoque de **TESTE PDV - Café** em 10, a R$ 10,00. Abra uma comanda, lance um café e cancele a comanda sem receber. Estoque volta a 10; caixa não muda.
2. **Hospedagem / antecipação:** fixe a data de negócio do ambiente em 09/12/2026 e crie uma reserva sintética para Standard nº 1, de 22 a 24/12, por R$ 700,00. Abra a revisão de antecipação. Confira entrada original em 22/12, nova entrada em 09/12, saída em 24/12, 13 diárias a mais e acréscimo de R$ 4.550,00. Verifique que o motivo é obrigatório e não confirme a mudança. Ao fechar, a reserva permanece pendente, sem pagamento nem mudança de data. Cancele apenas a reserva sintética. Se precisar usar outras datas, mantenha o intervalo de 13 dias.
3. **Simulação integral:** cadastre QA 01, QA 02 e QA 03 e reserve Standard nº 2, 3 e 4 de 09 a 11/12, R$ 700,00 cada. Faça check-in, lance um café por quarto no PDV e confira **Com consumo** em **PDV → Quartos**, no detalhe e na aba **Recepção → Reservas**. Uma reserva com só diárias não ganha selo.
4. **Check-out e caixa:** finalize cada reserva em **Dinheiro** apenas como registro interno, sem envio. O comprovante deve separar R$ 700,00 de estadia e R$ 10,00 de consumo. Delta no caixa: R$ 710,00 por reserva e R$ 2.130,00 no total, sem duplicação; estoque termina em 7. Confira o selo também nas três reservas finalizadas. **Na casa** e o mapa atualizam sem F5. Fechar o detalhe volta para a origem.
5. **Nomes e notificações:** cadastre os nomes exatamente como escritos, inclusive **QA 01** e **Ana McKay**. Confira mapa, pop-up, lista e detalhe. Use um operador de teste com outro nome; avisos de criação, check-in e check-out devem identificar o hóspede. Auditoria continua indicando quem operou. Confira o número da acomodação e **Carregar mais** no sino.
6. **Resend:** não reenvie lembretes antigos. Sem credencial válida, marque entrega como pendente. Só valide a integração depois de configurar uma nova chave e com destinatário simulado, sem dados de hóspedes; não confunda simulação com entrega real.
7. **Regressões rápidas:** valide busca por nome sem distinção de caixa/acentos, CPF duplicado preservando o formulário, edição mantendo nascimento, valor correto em **Registrar recebimento** e telas sem zeros provisórios enquanto carregam.
