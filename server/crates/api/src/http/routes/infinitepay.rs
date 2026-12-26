//! Checkout hospedado. Somente o conciliador tem acesso à rotina de baixa.
use crate::http::{error::ApiError, middleware::IpRateLimit, state::AppState};
use axum::{
    extract::{Query, State},
    http::StatusCode as Code,
    middleware::from_fn_with_state,
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use clarituz_application::actor::Ator;
use clarituz_domain::DomainError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{FromRow, PgPool};
use std::time::Duration;
use uuid::Uuid;
type Reply = Result<Json<Value>, Code>;
const BAD: Code = Code::BAD_REQUEST;
const ERR: Code = Code::SERVICE_UNAVAILABLE;
const API: &str = "https://api.checkout.infinitepay.io";

pub fn routes() -> Router<AppState> {
    let limited = Router::new()
        .route("/api/v1/infinitepay/link", post(link))
        .route("/api/v1/publico/infinitepay/link", post(public_link))
        .route_layer(from_fn_with_state(
            IpRateLimit::novo(10, Duration::from_secs(60)),
            IpRateLimit::middleware,
        ));
    Router::new()
        .merge(limited)
        .route("/api/v1/infinitepay/config", get(config).put(save))
        .route("/api/v1/infinitepay/testar", post(test))
        .route("/api/v1/infinitepay", get(list))
        .route("/api/v1/infinitepay/comprovantes", get(receipts))
        .route("/api/v1/infinitepay/estorno", post(refund))
        .route("/api/v1/publico/infinitepay", get(options))
        .route(
            "/api/v1/publico/infinitepay/webhook",
            post(webhook).route_layer(from_fn_with_state(
                IpRateLimit::novo(120, Duration::from_secs(60)),
                IpRateLimit::middleware,
            )),
        )
        .route(
            "/api/v1/publico/infinitepay/status",
            post(status).route_layer(from_fn_with_state(
                IpRateLimit::novo(60, Duration::from_secs(60)),
                IpRateLimit::middleware,
            )),
        )
}

#[derive(Deserialize, Serialize, FromRow)]
struct Config {
    ativo: bool,
    handle: String,
    parcelas: i32,
    pix: bool,
    unico: bool,
    horas: i32,
    minutos: i32,
    conciliar: i32,
    #[serde(skip)]
    api_key_enc: Option<Vec<u8>>,
}
#[derive(Deserialize)]
struct Input {
    #[serde(flatten)]
    config: Config,
    api_key: Option<String>,
}
fn valid_key(k: &str) -> bool {
    k.starts_with("inchk_") && k.len() > 6 && k.bytes().all(|b| b.is_ascii_graphic())
}
fn key(s: &AppState, c: &Config) -> Result<String, Code> {
    let value = match &c.api_key_enc {
        Some(enc) => s
            .services
            .integracoes
            .as_ref()
            .ok_or(ERR)?
            .abrir_infinitepay(enc)
            .map_err(|_| ERR)?,
        None => std::env::var("INFINITEPAY_API_KEY").map_err(|_| ERR)?,
    };
    valid_key(&value).then_some(value).ok_or(ERR)
}
fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 160
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
fn valid(c: &Config) -> bool {
    valid_id(&c.handle)
        && !c.handle.starts_with("inchk_")
        && c.handle.len() <= 80
        && (0..=12).contains(&c.parcelas)
        && (1..=8760).contains(&c.horas)
        && (5..=1440).contains(&c.minutos)
        && (1..=60).contains(&c.conciliar)
}
fn ready(s: &AppState, c: &Config) -> bool {
    valid(c)
        && key(s, c).is_ok()
        && s.site_base.starts_with("https://")
        && s.api_base
            .as_deref()
            .is_some_and(|u| u.starts_with("https://"))
}
async fn read(pool: &PgPool) -> Result<Config, Code> {
    sqlx::query_as("select * from infinitepay_config")
        .fetch_one(pool)
        .await
        .map_err(|_| ERR)
}
pub async fn disponivel(s: &AppState) -> Result<(), ApiError> {
    if read(&s.pool).await.is_ok_and(|c| c.ativo && ready(s, &c)) {
        Ok(())
    } else {
        Err(DomainError::regra("InfinitePay indisponível.").into())
    }
}
async fn options(State(s): State<AppState>) -> Reply {
    let c = read(&s.pool).await?;
    Ok(Json(
        json!({"ativo":c.ativo&&ready(&s,&c),"pix":c.pix,"minutos":c.minutos}),
    ))
}
fn admin(a: &Ator) -> Result<(), Code> {
    a.exigir_admin().map_err(|_| Code::FORBIDDEN)
}
async fn config(State(s): State<AppState>, a: Ator) -> Reply {
    admin(&a)?;
    let c = read(&s.pool).await?;
    Ok(Json(json!({
        "config": c,
        "chave": key(&s, &c).is_ok(),
        "cofre": s.services.integracoes.is_some()
    })))
}
async fn prepare(s: &AppState, input: Input) -> Result<Config, Code> {
    let mut c = input.config;
    if let Some(k) = input
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
    {
        if !valid_key(k) || k.len() > 4096 {
            return Err(BAD);
        }
        let vault = s.services.integracoes.as_ref().ok_or(ERR)?;
        c.api_key_enc = Some(vault.selar_infinitepay(k).map_err(|_| ERR)?);
    } else {
        c.api_key_enc = read(&s.pool).await?.api_key_enc;
    }
    Ok(c)
}
async fn test(State(s): State<AppState>, a: Ator, Json(input): Json<Input>) -> Reply {
    admin(&a)?;
    let c = prepare(&s, input).await?;
    Ok(Json(json!({"ok":ready(&s,&c)})))
}
async fn save(State(s): State<AppState>, a: Ator, Json(input): Json<Input>) -> Reply {
    admin(&a)?;
    let replace = input.api_key.as_ref().is_some_and(|k| !k.trim().is_empty());
    let c = prepare(&s, input).await?;
    if !valid(&c) || (c.ativo && !ready(&s, &c)) {
        return Err(BAD);
    }
    sqlx::query(
        "update infinitepay_config set ativo=$1,handle=$2,parcelas=$3,pix=$4,unico=$5,
         horas=$6,minutos=$7,conciliar=$8,api_key_enc=coalesce($9,api_key_enc)",
    )
    .bind(c.ativo)
    .bind(c.handle)
    .bind(c.parcelas)
    .bind(c.pix)
    .bind(c.unico)
    .bind(c.horas)
    .bind(c.minutos)
    .bind(c.conciliar)
    .bind(if replace { c.api_key_enc } else { None })
    .execute(&s.pool)
    .await
    .map_err(|_| ERR)?;
    tracing::info!(ator = a.id, ativo = c.ativo, "InfinitePay configuração");
    Ok(Json(json!({"ok":true})))
}
#[derive(Default, Deserialize)]
struct ReceiptFilter {
    inicio: Option<chrono::NaiveDate>,
    fim: Option<chrono::NaiveDate>,
    metodo: Option<String>,
    status: Option<String>,
    busca: Option<String>,
    pagina: Option<u32>,
}

async fn receipts(State(s): State<AppState>, a: Ator, Query(q): Query<ReceiptFilter>) -> Reply {
    a.exigir_financeiro().map_err(|_| Code::FORBIDDEN)?;
    receipt_page(&s.pool, q).await
}

async fn receipt_page(pool: &PgPool, q: ReceiptFilter) -> Reply {
    if q.inicio.zip(q.fim).is_some_and(|(a, b)| a > b) || q.pagina == Some(0) {
        return Err(BAD);
    }
    let offset = i64::from(q.pagina.unwrap_or(1) - 1) * 25;
    let mut page: Value = sqlx::query_scalar(include_str!("infinitepay_comprovantes.sql"))
        .bind(q.inicio)
        .bind(q.fim)
        .bind(q.metodo)
        .bind(q.status)
        .bind(q.busca.as_deref().map(str::trim))
        .bind(offset)
        .fetch_one(pool)
        .await
        .map_err(|_| ERR)?;
    for item in page["itens"].as_array_mut().ok_or(ERR)? {
        if !item["recibo"].as_str().is_some_and(safe_url) {
            item["recibo"] = Value::Null;
        }
    }
    Ok(Json(page))
}

async fn list(State(s): State<AppState>, a: Ator) -> Reply {
    if a.nivel == clarituz_domain::enums::NivelAcesso::Contador && !a.financeiro {
        return Err(Code::FORBIDDEN);
    }
    let rows: Vec<Value> = sqlx::query_scalar(
        "select to_jsonb(c)-'handle' from infinitepay_cobranca c order by criada desc limit 500",
    )
    .fetch_all(&s.pool)
    .await
    .map_err(|_| ERR)?;
    let alerts: Vec<Value> = sqlx::query_scalar(
        "select to_jsonb(a) from infinitepay_alerta a order by data desc limit 100",
    )
    .fetch_all(&s.pool)
    .await
    .map_err(|_| ERR)?;
    Ok(Json(json!({"cobrancas":rows,"alertas":alerts})))
}
#[derive(Deserialize)]
struct Refund {
    ordem: String,
    protocolo: String,
}
async fn refund(State(s): State<AppState>, a: Ator, Json(r): Json<Refund>) -> Reply {
    a.exigir_financeiro().map_err(|_| Code::FORBIDDEN)?;
    if !valid_id(&r.protocolo) {
        return Err(BAD);
    }
    let registered: bool = sqlx::query_scalar("select infinitepay_estorno($1,$2,$3)")
        .bind(r.ordem)
        .bind(r.protocolo)
        .bind(a.id)
        .fetch_one(&s.pool)
        .await
        .map_err(|_| ERR)?;
    if !registered {
        return Err(Code::CONFLICT);
    }
    Ok(Json(json!({"ok":true})))
}
#[derive(Deserialize)]
struct Target {
    reserva: Option<i64>,
    comanda: Option<i64>,
}
async fn link(State(s): State<AppState>, a: Ator, Json(t): Json<Target>) -> Reply {
    if a.nivel == clarituz_domain::enums::NivelAcesso::Contador && !a.financeiro {
        return Err(Code::FORBIDDEN);
    }
    create(&s, t, Some(a.id), None, false).await
}
#[derive(Deserialize)]
struct Public {
    token: Uuid,
    #[serde(default)]
    recepcao: bool,
}
async fn public_link(State(s): State<AppState>, Json(p): Json<Public>) -> Reply {
    let id: i64 = sqlx::query_scalar(
        "select id from reserva where token_publico=$1 and pagamento_site='infinitepay'",
    )
    .bind(p.token)
    .fetch_optional(&s.pool)
    .await
    .map_err(|_| ERR)?
    .ok_or(BAD)?;
    create(
        &s,
        Target {
            reserva: Some(id),
            comanda: None,
        },
        None,
        Some(p.token),
        p.recepcao,
    )
    .await
}
fn safe_url(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str()
                .is_some_and(|h| h == "infinitepay.io" || h.ends_with(".infinitepay.io"))
    })
}
fn client() -> Result<reqwest::Client, Code> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| ERR)
}
#[derive(FromRow)]
struct Charge {
    ordem: String,
    descricao: String,
    centavos: i64,
    vence: DateTime<Utc>,
}
fn payload(c: &Config, x: &Charge, site: &str, base: &str) -> Value {
    let methods = if c.pix {
        vec!["credit_card", "pix"]
    } else {
        vec!["credit_card"]
    };
    json!({"handle":c.handle,"order_nsu":x.ordem,"items":[{"description":x.descricao,"price":x.centavos,"quantity":1}],
 "webhook":{"url":format!("{}/api/v1/publico/infinitepay/webhook",base.trim_end_matches('/').trim_end_matches("/api/v1")),"events":["created","paid","settled","canceled","refunded","payment_failed"]},
 "redirect_url":format!("{}/infinitepay",site.trim_end_matches('/')),
 "options":{"valid_until":x.vence.to_rfc3339(),"single_payment":c.unico,"assured_installments":c.parcelas,"payment_methods_enabled":methods}})
}
async fn send_link(api: &str, secret: &str, data: Value) -> Result<String, Code> {
    let response = client()?
        .post(format!("{api}/links"))
        .header("X-Api-Key", secret)
        .json(&data)
        .send()
        .await
        .map_err(|_| ERR)?;
    if response.status().is_client_error() {
        return Err(BAD);
    }
    let v: Value = response
        .error_for_status()
        .map_err(|_| ERR)?
        .json()
        .await
        .map_err(|_| ERR)?;
    v["url"]
        .as_str()
        .filter(|x| safe_url(x))
        .map(str::to_owned)
        .ok_or(ERR)
}
async fn create(
    s: &AppState,
    t: Target,
    operator: Option<i64>,
    token: Option<Uuid>,
    reception: bool,
) -> Reply {
    let c = read(&s.pool).await?;
    if !c.ativo || !ready(s, &c) {
        return Err(ERR);
    }
    issue(
        &s.pool,
        &c,
        t,
        operator,
        token,
        reception,
        Gateway {
            api: API,
            secret: &key(s, &c)?,
            site: &s.site_base,
            base: s.api_base.as_deref().ok_or(ERR)?,
            guaranteed: s.services.reservas.recepcao_garante_reserva(),
        },
    )
    .await
}
struct Gateway<'a> {
    api: &'a str,
    secret: &'a str,
    site: &'a str,
    base: &'a str,
    guaranteed: bool,
}
async fn issue(
    pool: &PgPool,
    c: &Config,
    t: Target,
    operator: Option<i64>,
    token: Option<Uuid>,
    reception: bool,
    g: Gateway<'_>,
) -> Reply {
    let (kind, id) = match (t.reserva, t.comanda) {
        (Some(id), None) => ("reserva", id),
        (None, Some(id)) => ("comanda", id),
        _ => return Err(BAD),
    };
    let site = token.is_some();
    let mut tx = pool.begin().await.map_err(|_| ERR)?;
    sqlx::query("select pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(format!("ip-{kind}-{id}"))
        .execute(&mut *tx)
        .await
        .map_err(|_| ERR)?;
    let old: Option<(String, Option<String>, bool)> = sqlx::query_as(
        "select c.ordem,c.url,c.vence>now() and exists(
         select from infinitepay_saldo z where (z.reserva=c.reserva or z.comanda=c.comanda)
         and z.centavos=c.centavos) from infinitepay_cobranca c
         where (c.reserva=$1 or c.comanda=$2) and c.status in ('criada','aguardando')",
    )
    .bind(t.reserva)
    .bind(t.comanda)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|_| ERR)?;
    if let Some((order, url, current)) = old {
        if reception || !current {
            return Err(Code::CONFLICT);
        }
        return Ok(Json(
            json!({"url":url.ok_or(Code::CONFLICT)?,"ordem":order}),
        ));
    }
    if site {
        let n=sqlx::query("update reserva r set status='p',expira_em=case when $3 and $5 then null when r.status='c' or $3 then now()+make_interval(mins=>$4) else r.expira_em end,
 pagamento_site=case when $3 then 'recepcao'::reserva_pagamento_site else pagamento_site end
 where r.id=$1 and token_publico=$2 and pagamento_site='infinitepay'
 and ((status='p' and expira_em>now()) or (status='c' and (select reabrir from infinitepay_cobranca where reserva=r.id and site order by criada desc limit 1)))
 and (not $3 or not exists(select from estabelecimento where not pagamento_recepcao_ativo))
 and not exists(select from pagamento where idreserva=r.id and status='pago')")
 .bind(id).bind(token).bind(reception).bind(c.minutos).bind(g.guaranteed).execute(&mut *tx).await.map_err(|_|Code::CONFLICT)?.rows_affected();
        if n == 0 {
            return Err(Code::CONFLICT);
        }
        if reception {
            tx.commit().await.map_err(|_| ERR)?;
            return Ok(Json(json!({"recepcao":true})));
        }
    }
    let order = format!("{kind}-{id}-{}", Uuid::new_v4().simple());
    let x:Charge=sqlx::query_as("insert into infinitepay_cobranca(ordem,handle,reserva,comanda,operador,site,descricao,centavos,vence)
 select $1,$2,z.reserva,z.comanda,$5,$6,z.descricao,z.centavos,least(now()+make_interval(mins=>$7),r.expira_em)
 from infinitepay_saldo z left join reserva r on r.id=z.reserva where (z.reserva=$3 or z.comanda=$4) and z.centavos>=100
 and not exists(select from pagamento p join pagamento_tentativa pt on pt.idpagamento=p.id
 where p.idreserva=z.reserva and p.status='pendente' and pt.status='aberta' and pt.expires_em>now())
 returning ordem,descricao,centavos,vence").bind(&order).bind(&c.handle).bind(t.reserva).bind(t.comanda).bind(operator).bind(site).bind(if site{c.minutos}else{c.horas*60})
 .fetch_optional(&mut *tx).await.map_err(|_|ERR)?.ok_or(Code::CONFLICT)?;
    tx.commit().await.map_err(|_| ERR)?;
    tracing::info!(ordem=%order,centavos=x.centavos,"InfinitePay criação");
    let data = payload(c, &x, g.site, g.base);
    let url = match send_link(g.api, g.secret, data).await {
        Ok(value) => value,
        Err(code) => {
            alert(
                pool,
                &order,
                "Erro ao gerar link. Verifique a configuração.",
            )
            .await?;
            if code == BAD {
                sqlx::query("with erro as (update infinitepay_cobranca set status='falhou',reabrir=site where ordem=$1 and status='criada' returning reserva,site)
 update reserva r set status='c',expira_em=now() from erro where erro.site and r.id=erro.reserva and r.status='p' and r.expira_em is not null
 and not exists(select from pagamento where idreserva=r.id and status='pago')
 and not exists(select from lancamento l join baixa_lancamento b on b.idlancamento=l.id where l.idreserva=r.id and l.tipo='receber')")
 .bind(&order).execute(pool).await.map_err(|_|ERR)?;
            }
            return Err(code);
        }
    };
    let slug = reqwest::Url::parse(&url)
        .ok()
        .and_then(|u| u.path_segments()?.next_back().map(str::to_owned));
    sqlx::query("update infinitepay_cobranca set url=$2,slug=$3,status=case when status='criada' then 'aguardando' else status end where ordem=$1")
 .bind(&order).bind(&url).bind(slug).execute(pool).await.map_err(|_|ERR)?;
    Ok(Json(json!({"url":url,"ordem":order})))
}

#[derive(Deserialize)]
struct Notice {
    order_nsu: String,
    #[serde(alias = "invoice_slug")]
    slug: Option<String>,
    transaction_nsu: Option<String>,
    receipt_url: Option<String>,
    event: Option<String>,
}
async fn alert(pool: &PgPool, order: &str, reason: &str) -> Result<(), Code> {
    tracing::warn!(ordem = order, motivo = reason, "InfinitePay divergência");
    sqlx::query("insert into infinitepay_alerta(ordem,motivo) values($1,$2) on conflict(ordem,motivo) do update set data=now()")
 .bind(order).bind(reason).execute(pool).await.map_err(|_|BAD)?;
    Ok(())
}
async fn enqueue(pool: &PgPool, n: &Notice, returning: bool) -> Result<(), Code> {
    if !valid_id(&n.order_nsu) {
        return Err(BAD);
    }
    let event = if returning {
        "paid"
    } else {
        n.event.as_deref().unwrap_or("paid")
    };
    if !matches!(
        event,
        "created" | "paid" | "settled" | "refunded" | "payment_failed" | "canceled"
    ) {
        return Err(BAD);
    }
    let exists: bool =
        sqlx::query_scalar("select exists(select from infinitepay_cobranca where ordem=$1)")
            .bind(&n.order_nsu)
            .fetch_one(pool)
            .await
            .map_err(|_| BAD)?;
    if !exists {
        alert(pool, "desconhecida", "Aviso de pedido desconhecido").await?;
        return Err(BAD);
    }
    let slug = n.slug.as_deref().unwrap_or_default();
    let t = n.transaction_nsu.as_deref().unwrap_or_default();
    if matches!(event, "paid" | "settled") && (!valid_id(slug) || !valid_id(t)) {
        return Err(BAD);
    }
    if slug.len() > 160 || t.len() > 160 {
        return Err(BAD);
    }
    let receipt = n
        .receipt_url
        .as_deref()
        .filter(|v| v.len() < 2048 && safe_url(v));
    sqlx::query("insert into infinitepay_evento(ordem,evento,transacao,slug,recibo) values($1,$2,$3,$4,$5)
 on conflict (ordem,transacao,evento) do update set recibo=excluded.recibo
 where infinitepay_evento.recibo is null and excluded.recibo is not null and infinitepay_evento.slug=excluded.slug")
 .bind(&n.order_nsu).bind(event).bind(t).bind(slug).bind(receipt).execute(pool).await.map_err(|_|BAD)?;
    tracing::info!(ordem=%n.order_nsu,evento=event,"InfinitePay aviso persistido");
    Ok(())
}
async fn webhook(
    State(s): State<AppState>,
    body: Result<Json<Notice>, axum::extract::rejection::JsonRejection>,
) -> Result<Code, Code> {
    let Json(n) = body.map_err(|_| BAD)?;
    enqueue(&s.pool, &n, false).await?;
    Ok(Code::OK)
}
async fn status(State(s): State<AppState>, Json(n): Json<Notice>) -> Reply {
    if !valid_id(&n.order_nsu) {
        return Err(BAD);
    }
    if n.transaction_nsu.is_some() {
        enqueue(&s.pool, &n, true).await?;
    }
    let row:Value=sqlx::query_scalar("select jsonb_build_object('status',status,'site',site,'centavos',centavos,'vence',vence) from infinitepay_cobranca where ordem=$1")
 .bind(n.order_nsu).fetch_optional(&s.pool).await.map_err(|_|ERR)?.ok_or(BAD)?;
    Ok(Json(row))
}
#[derive(FromRow)]
struct Event {
    ordem: String,
    transacao: String,
    slug: String,
    evento: String,
    recibo: Option<String>,
    handle: String,
    centavos: i64,
    reserva: Option<i64>,
    tentativas: i32,
}
async fn check(api: &str, e: &Event) -> Result<Value, Code> {
    let data =
        json!({"handle":e.handle,"order_nsu":e.ordem,"slug":e.slug,"transaction_nsu":e.transacao});
    client()?
        .post(format!("{api}/payment_check"))
        .json(&data)
        .send()
        .await
        .map_err(|_| ERR)?
        .error_for_status()
        .map_err(|_| ERR)?
        .json()
        .await
        .map_err(|_| ERR)
}
async fn process(pool: &PgPool, api: &str, e: &Event) -> Result<Option<i64>, Code> {
    if e.evento == "created" {
        return Ok(None);
    }
    if !matches!(e.evento.as_str(), "paid" | "settled") {
        alert(
            pool,
            &e.ordem,
            "Aviso sem assinatura de falha, cancelamento ou estorno. Conferir no app.",
        )
        .await?;
        return Ok(None);
    }
    let r = match check(api, e).await {
        Ok(r) => r,
        Err(code) => {
            alert(
                pool,
                &e.ordem,
                "Consulta indisponível ou transação inválida",
            )
            .await?;
            return Err(code);
        }
    };
    tracing::info!(ordem=%e.ordem,"InfinitePay payment_check");
    if r["success"] != true || r["paid"] != true {
        alert(pool, &e.ordem, "Pagamento sem confirmação positiva").await?;
        return Err(ERR);
    }
    if r["paid_amount"].as_i64() != Some(e.centavos) || r["amount"].as_i64() != Some(e.centavos) {
        alert(
            pool,
            &e.ordem,
            "Valor divergente. Verificar taxas e recebimento.",
        )
        .await?;
        return Ok(None);
    }
    let method = r["capture_method"].as_str().ok_or(BAD)?;
    let n = match r["installments"].as_i64() {
        Some(1..=12) => r["installments"].as_i64().ok_or(BAD)? as i32,
        _ if method == "pix" => 1,
        _ => return Err(BAD),
    };
    let paid: bool = sqlx::query_scalar("select infinitepay_baixar($1,$2,$3,$4,$5,$6,$7)")
        .bind(&e.ordem)
        .bind(&e.transacao)
        .bind(method)
        .bind(n)
        .bind(e.centavos)
        .bind(&e.slug)
        .bind(&e.recibo)
        .fetch_one(pool)
        .await
        .map_err(|_| ERR)?;
    tracing::info!(ordem=%e.ordem,paid,"InfinitePay baixa");
    Ok(if paid { e.reserva } else { None })
}
async fn tick(s: &AppState) -> Result<(), Code> {
    let pool = &s.pool;
    let c = read(pool).await?;
    // Links emitidos continuam conciliáveis após desligar novas vendas.
    let work = claim(pool).await?;
    for e in work {
        let outcome = process(pool, API, &e).await;
        // A baixa já enfileirou a intenção de confirmação na mesma transação.
        if outcome.is_err() && e.tentativas >= 3 {
            alert(pool, &e.ordem, "Conciliação pendente. Conferir no app.").await?;
        }
        sqlx::query("update infinitepay_evento set proxima=case when $4 then now()+make_interval(mins=>$5) else null end where ordem=$1 and evento=$2 and transacao=$3")
 .bind(e.ordem).bind(e.evento).bind(e.transacao).bind(outcome.is_err()&&e.tentativas<100).bind(c.conciliar).execute(pool).await.map_err(|_|ERR)?;
    }
    expire(pool).await?;
    // Lease recuperável após reinício. A outbox do CRM deduplica o template por reserva.
    let pending: Vec<(String, i64)> = sqlx::query_as(
        "with lote as (select ordem from infinitepay_cobranca where confirmar_em<=now()
         and status='paga' order by confirmar_em limit 20 for update skip locked)
         update infinitepay_cobranca c set confirmar_em=now()+interval '2 minutes'
         from lote where c.ordem=lote.ordem returning c.ordem,c.reserva",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| ERR)?;
    for (order, id) in pending {
        if s.services
            .comunicacao
            .sinalizar_reserva_confirmada(id)
            .await
            .is_ok()
        {
            sqlx::query("update infinitepay_cobranca set confirmar_em=null where ordem=$1")
                .bind(order)
                .execute(pool)
                .await
                .map_err(|_| ERR)?;
        } else {
            alert(pool, &order, "Falha ao agendar confirmação").await?;
        }
    }
    Ok(())
}
async fn expire(pool: &PgPool) -> Result<(), Code> {
    sqlx::query("with vencidas as (
 update infinitepay_cobranca set status='expirada',reabrir=site and exists(select from reserva r where r.id=infinitepay_cobranca.reserva and r.status='p' and r.expira_em<=now()) where vence<=now() and status in ('criada','aguardando') returning reserva,site)
 update reserva r set status='c',atualizado_em=now() from vencidas v where v.site and r.id=v.reserva and r.status='p' and r.expira_em<=now()
 and not exists(select from pagamento where idreserva=r.id and status='pago')
 and not exists(select from lancamento l join baixa_lancamento b on b.idlancamento=l.id where l.idreserva=r.id and l.tipo='receber' and l.status<>'cancelado')")
 .execute(pool).await.map_err(|_|ERR)?;
    Ok(())
}
pub fn spawn(s: AppState) {
    tokio::spawn(async move {
        loop {
            if tick(&s).await.is_err() {
                tracing::warn!("InfinitePay conciliação pendente");
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}
async fn claim(pool: &PgPool) -> Result<Vec<Event>, Code> {
    sqlx::query_as("with fila as (
 select ordem,evento,transacao from infinitepay_evento where proxima<=now() order by proxima limit 5 for update skip locked)
 update infinitepay_evento e set proxima=now()+interval '2 minutes',tentativas=e.tentativas+1
 from fila f join infinitepay_cobranca c using(ordem)
 where (e.ordem,e.evento,e.transacao)=(f.ordem,f.evento,f.transacao)
 returning e.*,c.handle,c.centavos,c.reserva").fetch_all(pool).await.map_err(|_|ERR)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chave_nao_aparece_na_configuracao() {
        let input: Input = serde_json::from_value(json!({
            "ativo":false,"handle":"teste","parcelas":0,"pix":true,"unico":true,
            "horas":24,"minutos":30,"conciliar":5,"api_key":"inchk_fixture"
        }))
        .unwrap();
        assert!(valid_key(input.api_key.as_deref().unwrap()));
        assert!(!valid_key("inchk_"));
        assert!(!valid_key("inchk_a b"));
        let mut c = input.config;
        c.api_key_enc = Some(vec![1, 2]);
        let output = serde_json::to_value(c).unwrap();
        assert!(output.get("api_key").is_none());
        assert!(output.get("api_key_enc").is_none());
    }

    async fn mock() -> String {
        let app=Router::new().route("/links",post(|headers:axum::http::HeaderMap,Json(body):Json<Value>|async move{
 if headers["x-api-key"]!="fixture"|| !matches!(body["items"][0]["price"].as_i64(),Some(70000|1000))||body["items"][0]["quantity"]!=1{return Err(BAD)}
 if body["handle"]=="reject"{return Err(BAD)}
 Ok(Json(json!({"url":"https://checkout.infinitepay.io/teste/link"})))
 })).route("/payment_check",post(|Json(body):Json<Value>|async move{
 let t=body["transaction_nsu"].as_str().unwrap();
 let amount=if t=="pdv"{1000}else{70000};
 Json(json!({"success":true,"paid":t!="false","amount":amount,"paid_amount":if t=="wrong"{70001}else{amount},"capture_method":"credit_card","installments":3}))
 }));
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", socket.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
        url
    }
    fn gateway(api: &str) -> Gateway<'_> {
        Gateway {
            api,
            secret: "fixture",
            site: "https://site.invalid",
            base: "https://api.invalid",
            guaranteed: false,
        }
    }
    async fn fixture(pool: &PgPool) -> (i64, Uuid) {
        sqlx::raw_sql("insert into acomodacao(capacidade,nome,numero,valor) values (2,'Duplo','10',350);
 insert into cliente(nome) values('Fixture');
 insert into reserva(entradaprevista,saidaprevista,idcliente,idacomodacao,quantidade_hospedes,valordiaria,pagamento_site)
 select current_date+20,current_date+22,cl.id,a.id,2,350,'infinitepay' from cliente cl,acomodacao a;
 insert into consumo(idreserva,valor_estadia) select id,700 from reserva;
 update infinitepay_config set ativo=true,handle='fixture';").execute(pool).await.unwrap();
        sqlx::query_as("select id,token_publico from reserva")
            .fetch_one(pool)
            .await
            .unwrap()
    }
    async fn event(pool: &PgPool, order: &str, t: &str) -> Event {
        let n = Notice {
            order_nsu: order.to_owned(),
            slug: Some("link".into()),
            transaction_nsu: Some(t.to_owned()),
            event: Some("paid".into()),
            receipt_url: None,
        };
        enqueue(pool, &n, false).await.unwrap();
        enqueue(pool, &n, false).await.unwrap();
        let mut events = claim(pool).await.unwrap();
        assert_eq!(events.len(), 1);
        events.remove(0)
    }
    async fn count(pool: &PgPool, table: &str) -> i64 {
        sqlx::query_scalar(&format!("select count(*) from {table}"))
            .fetch_one(pool)
            .await
            .unwrap()
    }
    #[sqlx::test(migrations = "../../migrations")]
    async fn reception_fallback(pool: PgPool) {
        let api = mock().await;
        let (id, token) = fixture(&pool).await;
        let mut c = read(&pool).await.unwrap();
        c.handle = "reject".into();
        let target = || Target {
            reserva: Some(id),
            comanda: None,
        };
        assert!(
            issue(&pool, &c, target(), None, Some(token), false, gateway(&api))
                .await
                .is_err()
        );
        let output = issue(&pool, &c, target(), None, Some(token), true, gateway(&api))
            .await
            .unwrap();
        assert_eq!(output.0["recepcao"], true);
        assert_eq!(
            count(
                &pool,
                "reserva where pagamento_site='recepcao' and status='p'"
            )
            .await,
            1
        );
        assert_eq!(count(&pool, "lancamento").await, 0);
    }
    #[sqlx::test(migrations = "../../migrations")]
    async fn checkout(pool: PgPool) {
        assert!(!read(&pool).await.unwrap().ativo);
        let api = mock().await;
        let (id, token) = fixture(&pool).await;
        let c = read(&pool).await.unwrap();
        let new = || {
            issue(
                &pool,
                &c,
                Target {
                    reserva: Some(id),
                    comanda: None,
                },
                None,
                Some(token),
                false,
                gateway(&api),
            )
        };
        let first = new().await.unwrap().0;
        assert_eq!(new().await.unwrap().0, first);
        let order = first["ordem"].as_str().unwrap();
        assert!(order.starts_with("reserva-"));
        let fake = event(&pool, order, "false").await;
        assert!(process(&pool, &api, &fake).await.is_err());
        let wrong = event(&pool, order, "wrong").await;
        assert_eq!(process(&pool, &api, &wrong).await.unwrap(), None);
        assert_eq!(count(&pool, "baixa_lancamento").await, 0);
        let ok = event(&pool, order, "ok").await;
        assert_eq!(process(&pool, &api, &ok).await.unwrap(), Some(id));
        assert_eq!(process(&pool, &api, &ok).await.unwrap(), None);
        for table in ["pagamento", "lancamento", "baixa_lancamento"] {
            assert_eq!(count(&pool, table).await, 1);
        }
        let page = receipt_page(&pool, ReceiptFilter::default())
            .await
            .unwrap()
            .0;
        assert_eq!(page["total"], 1);
        assert_eq!(page["pagos"], 70000);
        assert_eq!(page["itens"][0]["reserva"], id);
        assert!(page["itens"][0]["recibo"].is_null());
        assert!(new().await.is_err());
        assert_eq!(
            count(&pool, "infinitepay_cobranca where confirmar_em is not null").await,
            1
        );
        let actor:i64=sqlx::query_scalar("insert into funcionario(login,cargo_id,nome,senha_hash,nivel) select 'fixture',id,'Teste','x',1 from cargo where nivel=1 limit 1 returning id").fetch_one(&pool).await.unwrap();
        for expected in [true, false] {
            let changed: bool =
                sqlx::query_scalar("select infinitepay_estorno($1,'mock-refund',$2)")
                    .bind(order)
                    .bind(actor)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(changed, expected);
        }
        assert_eq!(
            count(&pool, "lancamento where tipo='pagar' and valor=700").await,
            1
        );
    }
    #[sqlx::test(migrations = "../../migrations")]
    async fn expiry_failure_retry(pool: PgPool) {
        let api = mock().await;
        let (id, token) = fixture(&pool).await;
        let mut c = read(&pool).await.unwrap();
        let target = || Target {
            reserva: Some(id),
            comanda: None,
        };
        c.handle = "reject".into();
        assert!(
            issue(&pool, &c, target(), None, Some(token), false, gateway(&api))
                .await
                .is_err()
        );
        assert_eq!(count(&pool, "reserva where status='c'").await, 1);
        c.handle = "fixture".into();
        let new = || issue(&pool, &c, target(), None, Some(token), false, gateway(&api));
        let first = new().await.unwrap().0;
        sqlx::raw_sql("update reserva set expira_em=now()-interval '1 second';update infinitepay_cobranca set vence=now()-interval '1 second'").execute(&pool).await.unwrap();
        expire(&pool).await.unwrap();
        assert_eq!(count(&pool, "reserva where status='c'").await, 1);
        assert_ne!(first["ordem"], new().await.unwrap().0["ordem"]);
        assert_eq!(count(&pool, "reserva").await, 1);
        assert_eq!(
            count(&pool, "infinitepay_cobranca where status='aguardando'").await,
            1
        );
    }
    #[sqlx::test(migrations = "../../migrations")]
    async fn pdv(pool: PgPool) {
        let api = mock().await;
        fixture(&pool).await;
        let c = read(&pool).await.unwrap();
        let id = sqlx::query_scalar(
            "insert into pdv_comanda(tipo,subtotal) values ('balcao',10) returning id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let link = issue(
            &pool,
            &c,
            Target {
                reserva: None,
                comanda: Some(id),
            },
            None,
            None,
            false,
            gateway(&api),
        )
        .await
        .unwrap()
        .0;
        let e = event(&pool, link["ordem"].as_str().unwrap(), "pdv").await;
        process(&pool, &api, &e).await.unwrap();
        process(&pool, &api, &e).await.unwrap();
        assert_eq!(count(&pool, "pdv_comanda where status='fechada'").await, 1);
        assert_eq!(count(&pool, "baixa_lancamento").await, 1);
    }
}
