use crate::http::error::ApiError as AppError;
use crate::http::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use base64::{engine::general_purpose::STANDARD, Engine};
use clarituz_application::actor::Ator;
use clarituz_application::dto::{
    AcomodacaoInput, AtivoInput, EnderecoInput, EstabelecimentoInput, FrigobarInput,
    ItemFrigobarInput, Mensagem, NomeInput, QuantidadeInput, QuartoInput, TarifaOcupacaoInput,
    TarifaPeriodoInput, VagaInput, VinculoAcomodacaoInput,
};
use clarituz_domain::entities::{
    Acomodacao, AlteracaoLogo, DadosIdentidadeVisual, EnderecoEstabelecimento, Estabelecimento,
    FormaPagamento, Frigobar, IdentidadeVisual, ItemFrigobar, Quarto, TarifaHistorico,
    TarifaOcupacao, TarifaPeriodo, TipoAcomodacao, VagaEstacionamento,
};
use clarituz_domain::queries::ItemFrigobarView;
use clarituz_domain::DomainError;
use clarituz_shared::{Page, PageParams};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct AtivosQuery {
    #[serde(default)]
    pub apenas_ativos: bool,
}

pub async fn listar_tipos(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<AtivosQuery>,
) -> Result<Json<Vec<TipoAcomodacao>>, AppError> {
    Ok(Json(
        s.services.acomodacoes.listar_tipos(q.apenas_ativos).await?,
    ))
}

pub async fn criar_tipo(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<NomeInput>,
) -> Result<(StatusCode, Json<TipoAcomodacao>), AppError> {
    let t = s.services.acomodacoes.criar_tipo(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(t)))
}

pub async fn atualizar_tipo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<NomeInput>,
) -> Result<Json<TipoAcomodacao>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .atualizar_tipo(&ator, id, body)
            .await?,
    ))
}

pub async fn tarifas_ocupacao(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<TarifaOcupacao>>, AppError> {
    Ok(Json(s.services.acomodacoes.tarifas_ocupacao(id).await?))
}

pub async fn salvar_tarifas_ocupacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<Vec<TarifaOcupacaoInput>>,
) -> Result<Json<Vec<TarifaOcupacao>>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .salvar_tarifas_ocupacao(&ator, id, body)
            .await?,
    ))
}

/// Diárias diferenciadas por data (fds, feriados, alta temporada) —
/// sobrepõem a tarifa por ocupação e a tarifa base nas noites cobertas.
pub async fn tarifas_periodo(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<TarifaPeriodo>>, AppError> {
    Ok(Json(s.services.acomodacoes.tarifas_periodo(id).await?))
}

pub async fn criar_tarifa_periodo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<TarifaPeriodoInput>,
) -> Result<(StatusCode, Json<TarifaPeriodo>), AppError> {
    let t = s
        .services
        .acomodacoes
        .criar_tarifa_periodo(&ator, id, body)
        .await?;
    Ok((StatusCode::CREATED, Json(t)))
}

pub async fn remover_tarifa_periodo(
    State(s): State<AppState>,
    ator: Ator,
    Path((_, id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    s.services
        .acomodacoes
        .remover_tarifa_periodo(&ator, id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn status_tipo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<TipoAcomodacao>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .status_tipo(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn remover_tipo(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.acomodacoes.remover_tipo(&ator, id).await?;
    Ok(Json(Mensagem::ok("Tipo de acomodação removido.")))
}

#[derive(Debug, Deserialize)]
pub struct AcomodacoesQuery {
    #[serde(flatten)]
    pub page: PageParams,
    #[serde(default)]
    pub apenas_ativas: bool,
}

pub async fn listar_acomodacoes(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<AcomodacoesQuery>,
) -> Result<Json<Page<Acomodacao>>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .listar(q.apenas_ativas, q.page)
            .await?,
    ))
}

pub async fn buscar_acomodacao(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Acomodacao>, AppError> {
    Ok(Json(s.services.acomodacoes.buscar(id).await?))
}

pub async fn criar_acomodacao(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<AcomodacaoInput>,
) -> Result<(StatusCode, Json<Acomodacao>), AppError> {
    let a = s.services.acomodacoes.criar(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(a)))
}

pub async fn atualizar_acomodacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AcomodacaoInput>,
) -> Result<Json<Acomodacao>, AppError> {
    Ok(Json(
        s.services.acomodacoes.atualizar(&ator, id, body).await?,
    ))
}

pub async fn status_acomodacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Acomodacao>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn tarifas_acomodacao(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<TarifaHistorico>>, AppError> {
    Ok(Json(s.services.acomodacoes.historico_tarifas(id).await?))
}

pub async fn remover_acomodacao(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    let chaves = s.services.acomodacoes.remover(&ator, id).await?;
    for k in chaves {
        s.store.delete(&k).await.ok();
    }
    Ok(Json(Mensagem::ok("Acomodação removida.")))
}

pub async fn listar_quartos(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<Quarto>>, AppError> {
    Ok(Json(s.services.acomodacoes.listar_quartos(id).await?))
}

pub async fn criar_quarto(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<QuartoInput>,
) -> Result<(StatusCode, Json<Quarto>), AppError> {
    let q = s.services.acomodacoes.criar_quarto(&ator, id, body).await?;
    Ok((StatusCode::CREATED, Json(q)))
}

pub async fn status_quarto(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Quarto>, AppError> {
    Ok(Json(
        s.services
            .acomodacoes
            .status_quarto(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn remover_quarto(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.acomodacoes.remover_quarto(&ator, id).await?;
    Ok(Json(Mensagem::ok("Quarto removido.")))
}

pub async fn listar_vagas(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<Vec<VagaEstacionamento>>, AppError> {
    Ok(Json(s.services.estacionamento.listar().await?))
}

pub async fn criar_vaga(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<VagaInput>,
) -> Result<(StatusCode, Json<VagaEstacionamento>), AppError> {
    let v = s.services.estacionamento.criar(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(v)))
}

pub async fn vincular_vaga(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<VinculoAcomodacaoInput>,
) -> Result<Json<VagaEstacionamento>, AppError> {
    Ok(Json(
        s.services.estacionamento.vincular(&ator, id, body).await?,
    ))
}

pub async fn status_vaga(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<VagaEstacionamento>, AppError> {
    Ok(Json(
        s.services
            .estacionamento
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn remover_vaga(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.estacionamento.remover(&ator, id).await?;
    Ok(Json(Mensagem::ok("Vaga removida.")))
}

pub async fn listar_frigobares(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<Vec<Frigobar>>, AppError> {
    Ok(Json(s.services.frigobar.listar().await?))
}

/// GET /estacionamento/painel — vagas + acomodações (para o vínculo) em
/// uma única chamada, resolvidas em paralelo no servidor.
pub async fn painel_estacionamento(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    let (vagas, acomodacoes) = tokio::join!(
        s.services.estacionamento.listar(),
        s.services.acomodacoes.listar(
            true,
            PageParams {
                page: 1,
                per_page: 200,
            },
        ),
    );
    Ok(Json(serde_json::json!({
        "vagas": vagas?,
        "acomodacoes": acomodacoes?.items,
    })))
}

/// GET /frigobares/painel — boot do Frigobar em uma única chamada:
/// unidades + acomodações + itens e categorias de estoque, resolvidos
/// em paralelo no servidor. O browser faz 1 request em vez de 4.
pub async fn painel_frigobares(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<serde_json::Value>, AppError> {
    let pag = PageParams {
        page: 1,
        per_page: 200,
    };
    let (frigobares, acomodacoes, itens, categorias) = tokio::join!(
        s.services.frigobar.listar(),
        s.services.acomodacoes.listar(true, pag),
        s.services.estoque.listar_itens(true, pag),
        s.services.estoque.listar_categorias(false),
    );
    Ok(Json(serde_json::json!({
        "frigobares": frigobares?,
        "acomodacoes": acomodacoes?.items,
        "itens": itens?.items,
        "categorias": categorias?,
    })))
}

pub async fn buscar_frigobar(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Frigobar>, AppError> {
    Ok(Json(s.services.frigobar.buscar(id).await?))
}

pub async fn criar_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<FrigobarInput>,
) -> Result<(StatusCode, Json<Frigobar>), AppError> {
    let f = s.services.frigobar.criar(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(f)))
}

pub async fn atualizar_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<FrigobarInput>,
) -> Result<Json<Frigobar>, AppError> {
    Ok(Json(s.services.frigobar.atualizar(&ator, id, body).await?))
}

pub async fn status_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Frigobar>, AppError> {
    Ok(Json(
        s.services
            .frigobar
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn itens_frigobar(
    State(s): State<AppState>,
    _ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Vec<ItemFrigobarView>>, AppError> {
    Ok(Json(s.services.frigobar.itens(id).await?))
}

pub async fn repor_item_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<ItemFrigobarInput>,
) -> Result<(StatusCode, Json<ItemFrigobar>), AppError> {
    let item = s.services.frigobar.repor_item(&ator, id, body).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub async fn atualizar_item_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<QuantidadeInput>,
) -> Result<Json<ItemFrigobar>, AppError> {
    Ok(Json(
        s.services.frigobar.ajustar_item(&ator, id, body).await?,
    ))
}

pub async fn status_item_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<Mensagem>, AppError> {
    s.services
        .frigobar
        .status_item(&ator, id, body.ativo)
        .await?;
    Ok(Json(Mensagem::ok("Status do item atualizado.")))
}

pub async fn remover_item_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.frigobar.remover_item(&ator, id).await?;
    Ok(Json(Mensagem::ok("Item removido do frigobar.")))
}

pub async fn remover_frigobar(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.frigobar.remover(&ator, id).await?;
    Ok(Json(Mensagem::ok("Frigobar removido.")))
}

pub async fn listar_pagamentos(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<AtivosQuery>,
) -> Result<Json<Vec<FormaPagamento>>, AppError> {
    Ok(Json(s.services.pagamentos.listar(q.apenas_ativos).await?))
}

pub async fn criar_pagamento(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<NomeInput>,
) -> Result<(StatusCode, Json<FormaPagamento>), AppError> {
    let f = s.services.pagamentos.criar(&ator, body).await?;
    Ok((StatusCode::CREATED, Json(f)))
}

pub async fn atualizar_pagamento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<NomeInput>,
) -> Result<Json<FormaPagamento>, AppError> {
    Ok(Json(
        s.services.pagamentos.atualizar(&ator, id, body).await?,
    ))
}

pub async fn status_pagamento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
    Json(body): Json<AtivoInput>,
) -> Result<Json<FormaPagamento>, AppError> {
    Ok(Json(
        s.services
            .pagamentos
            .definir_ativo(&ator, id, body.ativo)
            .await?,
    ))
}

pub async fn remover_pagamento(
    State(s): State<AppState>,
    ator: Ator,
    Path(id): Path<i64>,
) -> Result<Json<Mensagem>, AppError> {
    s.services.pagamentos.remover(&ator, id).await?;
    Ok(Json(Mensagem::ok("Forma de pagamento removida.")))
}

pub async fn obter_estabelecimento(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<Option<Estabelecimento>>, AppError> {
    Ok(Json(s.services.estabelecimento.obter().await?))
}

#[derive(Debug, Deserialize)]
pub struct PixQuery {
    /// Centavos — ausente = payload aberto (pagador digita o valor).
    pub valor_centavos: Option<i64>,
    /// Identificador no extrato do dono (ex.: RES42) — alfanumérico ≤25.
    pub txid: Option<String>,
}

/// GET /estabelecimento/pix — chave Pix de recebimento direto com
/// copia-e-cola BR Code + QR em SVG para o balcão. 404 sem chave
/// configurada — a UI esconde o bloco nesse caso.
pub async fn pix_estabelecimento(
    State(s): State<AppState>,
    _ator: Ator,
    Query(q): Query<PixQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let dados = s
        .services
        .pix
        .dados()
        .await?
        .ok_or_else(|| DomainError::nao_encontrado("Chave Pix não configurada."))?;
    let txid = q.txid.unwrap_or_else(|| {
        format!(
            "PIX{}",
            chrono::Utc::now().timestamp().unsigned_abs() % 1_000_000
        )
    });
    let copia = clarituz_application::services::pix::PixService::copia_cola(
        &dados,
        q.valor_centavos,
        &txid,
    )?;
    let qr = qrcode::QrCode::new(copia.as_bytes())
        .map_err(|e| DomainError::regra(format!("QR inválido: {e}")))?;
    let svg = qr
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(280, 280)
        .quiet_zone(true)
        .build();
    Ok(Json(serde_json::json!({
        "chave": dados.chave,
        "beneficiario": dados.beneficiario,
        "cidade": dados.cidade,
        "copia_cola": copia,
        "qr_svg": svg,
    })))
}

pub async fn obter_endereco(
    State(s): State<AppState>,
    _ator: Ator,
) -> Result<Json<Option<EnderecoEstabelecimento>>, AppError> {
    Ok(Json(s.services.estabelecimento.obter_endereco().await?))
}

pub async fn salvar_estabelecimento(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<EstabelecimentoInput>,
) -> Result<Json<Estabelecimento>, AppError> {
    Ok(Json(
        s.services.estabelecimento.salvar_dados(&ator, body).await?,
    ))
}

pub async fn salvar_endereco(
    State(s): State<AppState>,
    ator: Ator,
    Json(body): Json<EnderecoInput>,
) -> Result<Json<EnderecoEstabelecimento>, AppError> {
    Ok(Json(
        s.services
            .estabelecimento
            .salvar_endereco(&ator, body)
            .await?,
    ))
}

pub async fn upload_logo(
    State(s): State<AppState>,
    ator: Ator,
    headers: axum::http::HeaderMap,
    body: axum::body::Bytes,
) -> Result<StatusCode, AppError> {
    ator.exigir_admin()?;
    let content_type = headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let ext = match content_type {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        _ => {
            return Err(DomainError::validacao("Envie uma imagem (png, jpg, webp ou svg).").into())
        }
    };
    if body.is_empty() || body.len() > 2 * 1024 * 1024 {
        return Err(DomainError::validacao("Imagem vazia ou maior que 2 MB.").into());
    }
    let nome = format!("logo.{ext}");
    let key = format!("logo/{}.{ext}", uuid::Uuid::new_v4());

    s.store.put(&key, &body, content_type).await?;

    s.services
        .estabelecimento
        .definir_logo(&ator, &nome, &key)
        .await?;
    Ok(StatusCode::CREATED)
}

pub async fn obter_identidade(
    State(s): State<AppState>,
) -> Result<Json<IdentidadeVisual>, AppError> {
    Ok(Json(s.services.estabelecimento.identidade().await?))
}

#[derive(Deserialize)]
pub struct IdentidadeInput {
    #[serde(flatten)]
    dados: DadosIdentidadeVisual,
    logo: Option<LogoInput>,
    #[serde(default)]
    restaurar_logo: bool,
    icone: Option<LogoInput>,
    #[serde(default)]
    remover_icone: bool,
}

#[derive(Deserialize)]
struct LogoInput {
    mime: String,
    conteudo: String,
}

struct ImagemMarca {
    mime: String,
    bytes: Vec<u8>,
    ext: &'static str,
}

pub async fn salvar_identidade(
    State(s): State<AppState>,
    ator: Ator,
    Json(input): Json<IdentidadeInput>,
) -> Result<Json<IdentidadeVisual>, AppError> {
    ator.exigir_admin()?;
    let logo = validar_imagem_marca(input.logo, input.restaurar_logo, 2048)?;
    let icone = validar_imagem_marca(input.icone, input.remover_icone, 512)?;
    let logo = gravar_imagem_marca(&s, logo, input.restaurar_logo, "logo").await?;
    let icone = gravar_imagem_marca(&s, icone, input.remover_icone, "icone").await?;
    Ok(Json(
        s.services
            .estabelecimento
            .salvar_identidade(&ator, input.dados, logo, icone)
            .await?,
    ))
}

fn validar_imagem_marca(
    arquivo: Option<LogoInput>,
    remover: bool,
    limite_kb: usize,
) -> Result<Option<ImagemMarca>, AppError> {
    let Some(arquivo) = arquivo else {
        return Ok(None);
    };
    if remover {
        return Err(DomainError::validacao("Escolha entre substituir ou remover a imagem.").into());
    }
    let bytes = STANDARD
        .decode(arquivo.conteudo)
        .map_err(|_| DomainError::validacao("Não foi possível ler a imagem enviada."))?;
    if bytes.len() > limite_kb * 1024 {
        return Err(
            DomainError::validacao(format!("Envie uma imagem de até {limite_kb} KB.")).into(),
        );
    }
    let ext = match arquivo.mime.as_str() {
        "image/png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => "png",
        "image/jpeg" if bytes.starts_with(b"\xff\xd8\xff") => "jpg",
        "image/webp" if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => "webp",
        _ => {
            return Err(DomainError::validacao("Envie uma imagem PNG, JPG ou WebP válida.").into())
        }
    };
    Ok(Some(ImagemMarca {
        mime: arquivo.mime,
        bytes,
        ext,
    }))
}

async fn gravar_imagem_marca(
    s: &AppState,
    imagem: Option<ImagemMarca>,
    remover: bool,
    tipo: &str,
) -> Result<AlteracaoLogo, AppError> {
    let Some(ImagemMarca { mime, bytes, ext }) = imagem else {
        return Ok(if remover {
            AlteracaoLogo::Restaurar
        } else {
            AlteracaoLogo::Manter
        });
    };
    let caminho = format!("{tipo}/{}.{ext}", uuid::Uuid::new_v4());
    s.store.put(&caminho, &bytes, &mime).await?;
    Ok(AlteracaoLogo::Substituir {
        nome: format!("{tipo}.{ext}"),
        caminho,
    })
}

/// Serve a logo atual — `204 No Content` quando não configurada (o admin
/// consulta a cada abertura da tela; um 404 esperado viraria ruído de console).
pub async fn logo(State(s): State<AppState>) -> Result<axum::response::Response, AppError> {
    let caminho = s
        .services
        .estabelecimento
        .logo_atual()
        .await?
        .map(|(_, caminho)| caminho);
    servir_imagem_marca(&s, caminho).await
}

pub async fn icone_identidade(
    State(s): State<AppState>,
) -> Result<axum::response::Response, AppError> {
    let identidade = s.services.estabelecimento.identidade().await?;
    servir_imagem_marca(&s, identidade.icone_caminho).await
}

async fn servir_imagem_marca(
    s: &AppState,
    caminho: Option<String>,
) -> Result<axum::response::Response, AppError> {
    use axum::response::IntoResponse;
    let Some(caminho) = caminho else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    let bytes = s
        .store
        .get(&caminho)
        .await?
        .ok_or_else(|| DomainError::nao_encontrado("Imagem da marca não encontrada."))?;
    let mime = match caminho.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg") => "image/jpeg",
        Some("svg") => "image/svg+xml",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    };
    Ok((
        [
            (axum::http::header::CONTENT_TYPE, mime.to_string()),
            (axum::http::header::X_CONTENT_TYPE_OPTIONS, "nosniff".into()),
            (
                axum::http::header::CONTENT_SECURITY_POLICY,
                "sandbox; default-src 'none'; style-src 'unsafe-inline'".into(),
            ),
            (
                axum::http::header::CACHE_CONTROL,
                "public, max-age=300".into(),
            ),
        ],
        bytes,
    )
        .into_response())
}
