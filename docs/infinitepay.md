# Checkout InfinitePay da Pousada Espírito do Mar

## Escopo de homologação

O módulo começa desligado. A migração 0201_infinitepay.sql foi preparada na árvore local. Antes de publicar, compare a sequência e os checksums das migrações com a versão da API que está no Railway. A árvore local não contém todas as migrações da API publicada. Não execute o servidor desta árvore apontando para produção para testar. O servidor roda migrações ao iniciar e pode ler .env.local de um diretório pai.

Use uma base descartável sem dados reais, URLs de homologação e serviços externos desabilitados. Os testes Rust usam PostgreSQL com btree_gist e criam bancos separados. Os testes do checkout iniciam um servidor HTTP em loopback com respostas simuladas. Não é preciso fornecer a chave para executar os testes. Não há modo sandbox no checkout real.

## Configuração da pousada

1. Na Conta Web ou app da pousada, abra as configurações de Checkout e habilite o checkout integrado. Copie a InfiniteTag sem o cifrão.
2. Gere uma chave de API da própria conta da pousada. Armazene a chave no gerenciador de segredos da API Rust com o nome INFINITEPAY_API_KEY. Não use chave de desenvolvedor. Não cole a chave no CRM, em um arquivo Angular, no repositório ou nos logs.
3. Configure SITE_BASE com a origem HTTPS do site e PUBLIC_API_URL com a origem HTTPS da API. O endpoint de retorno é /infinitepay no site. O endpoint do webhook é /api/v1/publico/infinitepay/webhook na API.
4. No CRM, entre como administrador em Pagamentos e abra InfinitePay. Informe a tag, a quantidade de parcelas com taxas assumidas pela pousada, a disponibilidade de Pix, a validade das cobranças avulsas em horas, o prazo das reservas em minutos e o intervalo de conciliação. Mantenha pagamento único ligado para evitar pagamentos adicionais.
5. Testar configuração valida somente o formato local, os limites dos campos, a presença da chave em formato esperado e os prefixos HTTPS. Não prova que a conta é a titular da chave. Salve com a opção de ativação desmarcada. Ativar em um servidor com chave válida gera links reais.

O site envia apenas o token da reserva ao pedir o link. A recepção informa a origem e o identificador. A API monta a descrição e o valor usando o banco. Não são enviados nome, telefone, CPF, endereço nem e-mail ao provedor. Os dados de cartão permanecem na página hospedada.

## Operação

- Reserva pública → pré-reserva com prazo padrão de 30 minutos → link → checkout hospedado → webhook ou retorno → fila PostgreSQL → payment_check → pagamento, recebível e baixa na mesma transação → comunicação existente de confirmação → portal e voucher.
- Reserva do CRM ou comanda aberta → Gerar link InfinitePay → copiar ou abrir o WhatsApp por ação explícita → mesma conciliação. Uma comanda quitada fecha, gera o recebível e a comissão quando aplicável. O pagamento online entra na primeira conta bancária ativa, com a mesma preferência do espelho online legado. Não movimenta dinheiro físico.
- O webhook só recebe 200 após gravar o evento ou reconhecer repetição. A chave de deduplicação inclui pedido, transação e evento. A baixa exige success, paid e ambos os valores em centavos iguais ao esperado. Revalida o saldo sob bloqueio. Um segundo evento settled não duplica uma baixa feita por paid.
- A rotina consulta a fila a cada cinco segundos. As falhas de consulta ficam para nova tentativa no intervalo configurado, até 100 tentativas. Sem slug e transaction_nsu a consulta não é possível. A rotina de expiração continua independente do recebimento de webhook.
- Se o provedor rejeitar a criação com erro HTTP 4xx, a tentativa falha e a reserva pública não paga é liberada. Em timeout ou erro ambíguo, a tentativa aguarda até o vencimento, evitando emitir outro link quando o primeiro pode existir. No vencimento, o CRM libera a vaga se não houver baixa. Nova tentativa reabre a mesma reserva somente se a restrição de disponibilidade permitir. A alternativa de pagamento na recepção respeita a opção comercial da pousada.
- Avisos de falha, cancelamento e estorno não são assinados. Geram alertas de conferência, sem cancelar uma reserva por conta própria. A consulta documentada informa pagamento e não atesta a causa da ausência de pagamento. O prazo do link continua valendo. O mesmo cuidado se aplica a valores divergentes e pagamentos tardios. Confira o app antes de qualquer lançamento manual.
- Em Pagamentos, atualize a lista para ver alertas, método, parcelas, datas, recibo quando fornecido por domínio InfinitePay e links. A consulta mostra as 500 últimas cobranças e os 100 últimos alertas. A lista não é um extrato completo.
- Estorno integral exige permissão financeira, devolução já concluída no app e protocolo. O registro local gera a contrapartida de saída e atualiza o pagamento da reserva. Não transmite instrução de estorno. Devoluções parciais devem ser conciliadas manualmente fora desse botão. Política Pix antes da entrada: mais de 15 dias, 100%. De 7 até 15 dias, 50%. Abaixo de 7 dias ou não comparecimento, zero. Para cartão, confira método, parcelas e regras aplicáveis no app.
- Desligar a integração impede a geração de novos links. Mantenha as URLs anteriores acessíveis para links em circulação. Um link emitido não pode ser cancelado por API.

## Testes locais

Use DATABASE_URL apontando explicitamente para PostgreSQL de teste. Na pasta server, execute cargo test --workspace --no-fail-fast. Para o recorte específico, execute cargo test -p clarituz-api infinitepay e cargo test -p clarituz-infrastructure --test qa_pagamento_publico --test qa_conciliacao_caixa. Na raiz, execute npm run build, npm --prefix client/admin test -- --watch=false e npm --prefix client/web test -- --watch=false.

A reserva de referência usa duas diárias de R$ 350,00. O item agregado é uma estadia com quantity 1 e price 70000. O simulador também cobre R$ 10,00 no balcão, retorno negativo, divergência de um centavo, repetição, expiração, reabertura e registro duplicado de estorno.

## Contrato externo

[Documentação do Checkout Integrado](https://www.infinitepay.io/checkout-documentacao). O cartão continua disponível em até 12 parcelas. Assumir taxas só até uma parcela específica não limita as opções do comprador. Se houver taxas repassadas, paid_amount pode exceder amount. Por decisão de conciliação estrita, o CRM sinaliza a divergência e não baixa automaticamente. O módulo exige chave mesmo para Pix porque sempre define validade e opções. Não há QR Pix embutido, consulta por pedido isolado nem estorno por API.

