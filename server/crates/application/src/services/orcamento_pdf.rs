//! PDF do orçamento de hospedagem — proposta comercial da recepção.
//! Mesma técnica do `lgpd_pdf`: operadores PDF escritos à mão,
//! Helvetica/WinAnsi, zero dependência externa.
//!
//! Layout de referência (proposta de grupo): emblema + título, card
//! de datas, tabela navy de acomodações, card navy de totais,
//! café da manhã, condições e rodapé paginado.

use std::fmt::Write as _;

use chrono::NaiveDate;
use rust_decimal::Decimal;

use super::lgpd_pdf::{esc, montar_com};
use crate::error::AppResult;
use clarituz_domain::entities::{Orcamento, OrcamentoItem};
use clarituz_shared::money;

type Cmd = String;

/// Logo oficial rasterizada (JPEG) — embutida via XObject `/Im1`.
const LOGO: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/assets/logo-pousada.jpg"
));
const LOGO_PX: (u32, u32) = (900, 537);

const MX: f32 = 56.0; // margem esquerda
const LARG: f32 = 483.0; // largura útil (595 - 2*56)
const TOPO: f32 = 800.0;

// Paleta da marca
const NAVY: &str = "0.020 0.251 0.329"; // #054054
const NAVY_DARK: &str = "0.012 0.169 0.220"; // #032B38
const GOLD: &str = "0.867 0.647 0.329"; // #DDA554
const INK: &str = "0.10 0.14 0.16";
const GRAY: &str = "0.42 0.49 0.52";
const LIGHT_BG: &str = "0.941 0.957 0.965"; // #F0F4F6

fn fmt_brl(v: Decimal) -> String {
    let centavos = (v * Decimal::from(100)).round().mantissa() as i64;
    let reais = centavos / 100;
    let cent = centavos % 100;
    let s = reais.to_string();
    let mut mil = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            mil.push('.');
        }
        mil.push(c);
    }
    format!("R$ {mil},{cent:02}")
}

fn fmt_data(d: NaiveDate) -> String {
    d.format("%d/%m/%Y").to_string()
}

fn txt(cmds: &mut Vec<Cmd>, cor: &str, fonte: &str, size: f32, x: f32, y: f32, s: &str) {
    cmds.push(format!(
        "{cor} rg BT /{fonte} {size:.1} Tf {x:.1} {y:.1} Td ({}) Tj ET",
        esc(s)
    ));
}

fn linha_cinza(cmds: &mut Vec<Cmd>, y: f32) {
    cmds.push(format!(
        "0.875 0.895 0.910 RG 0.6 w {MX:.1} {y:.1} m {:.1} {y:.1} l S",
        MX + LARG
    ));
}

/// Retângulo preenchido (os cards do layout).
fn rect(cmds: &mut Vec<Cmd>, cor: &str, x: f32, y: f32, w: f32, h: f32) {
    cmds.push(format!("{cor} rg {x:.1} {y:.1} {w:.1} {h:.1} re f"));
}

/// Retângulo de cantos arredondados (aproximação Bézier, k=0.5523).
fn rrect(cmds: &mut Vec<Cmd>, cor: &str, x: f32, y: f32, larg: f32, alt: f32, raio: f32) {
    let kap = raio * 0.5523;
    cmds.push(format!(
        "{cor} rg \
         {xr:.1} {y:.1} m {xwr:.1} {y:.1} l \
         {xwrk:.1} {y:.1} {xw:.1} {yrk:.1} {xw:.1} {yr:.1} c \
         {xw:.1} {yhr:.1} l \
         {xw:.1} {yhrk:.1} {xwrk:.1} {yh:.1} {xwr:.1} {yh:.1} c \
         {xr:.1} {yh:.1} l \
         {xrk:.1} {yh:.1} {x:.1} {yhrk:.1} {x:.1} {yhr:.1} c \
         {x:.1} {yr:.1} l \
         {x:.1} {yrk:.1} {xrk:.1} {y:.1} {xr:.1} {y:.1} c f",
        xr = x + raio,
        xwr = x + larg - raio,
        xwrk = x + larg - raio + kap,
        xw = x + larg,
        yr = y + raio,
        yrk = y + raio - kap,
        yhr = y + alt - raio,
        yhrk = y + alt - raio + kap,
        yh = y + alt,
        xrk = x + raio - kap,
    ));
}

/// Logo oficial — `/Im1` (JPEG embutido) desenhado em (x, y) com largura w.
fn logo(cmds: &mut Vec<Cmd>, x: f32, y: f32, w: f32) {
    let h = w * LOGO_PX.1 as f32 / LOGO_PX.0 as f32;
    cmds.push(format!("q {w:.1} 0 0 {h:.1} {x:.1} {y:.1} cm /Im1 Do Q"));
}

/// Número por extenso em pt-BR no feminino ("cinco manhãs", "uma noite").
/// Fora de 1..=99 devolve os dígitos.
fn por_extenso(n: i32) -> String {
    const UNIDADES: [&str; 10] = [
        "", "uma", "duas", "três", "quatro", "cinco", "seis", "sete", "oito", "nove",
    ];
    const DEZ_A_19: [&str; 10] = [
        "dez",
        "onze",
        "doze",
        "treze",
        "catorze",
        "quinze",
        "dezesseis",
        "dezessete",
        "dezoito",
        "dezenove",
    ];
    const DEZENAS: [&str; 10] = [
        "",
        "",
        "vinte",
        "trinta",
        "quarenta",
        "cinquenta",
        "sessenta",
        "setenta",
        "oitenta",
        "noventa",
    ];
    match n {
        1..=9 => UNIDADES[n as usize].into(),
        10..=19 => DEZ_A_19[n as usize - 10].into(),
        20..=99 => {
            let d = n as usize / 10;
            let u = n as usize % 10;
            if u == 0 {
                DEZENAS[d].into()
            } else {
                format!("{} e {}", DEZENAS[d], UNIDADES[u])
            }
        }
        _ => n.to_string(),
    }
}

fn largura_texto(s: &str, size: f32) -> f32 {
    // Estimativa simples p/ centralizar: ~0.52em por char em Helvetica-Bold.
    s.chars().count() as f32 * size * 0.52
}

/// Renderiza a proposta em A4. Uma página basta para a configuração
/// típica; itens além do espaço quebram para página seguinte.
pub fn orcamento_pdf(o: &Orcamento, itens: &[OrcamentoItem]) -> AppResult<Vec<u8>> {
    let mut p: Vec<Cmd> = Vec::new();
    let mut y = TOPO;

    // ---------- Cabeçalho: logo à esquerda, título à direita ----------
    logo(&mut p, MX, y - 96.0, 168.0);
    let tx = MX + 185.0;
    txt(
        &mut p,
        NAVY,
        "F2",
        8.0,
        tx,
        y - 24.0,
        "ORÇAMENTO DE HOSPEDAGEM",
    );
    // Título grande (encolhe se passar de ~36 chars)
    let tsize = if o.titulo.chars().count() > 34 {
        20.0
    } else {
        24.0
    };
    txt(&mut p, NAVY_DARK, "F2", tsize, tx, y - 48.0, &o.titulo);
    if let Some(dest) = &o.destinatario {
        txt(
            &mut p,
            NAVY,
            "F2",
            10.0,
            tx,
            y - 68.0,
            &format!("Para: {dest}"),
        );
    }
    txt(
        &mut p,
        GRAY,
        "F1",
        9.0,
        tx,
        y - 84.0,
        "Pousada Espírito do Mar",
    );
    // Divisor dourado
    rect(&mut p, GOLD, MX, y - 104.0, LARG, 1.6);
    y -= 118.0;

    // ---------- Card de datas (3 colunas, cantos arredondados) ----------
    rrect(&mut p, LIGHT_BG, MX, y - 44.0, LARG, 44.0, 9.0);
    let col_w = LARG / 3.0;
    let cols: [(&str, String); 3] = [
        ("ENTRADA", fmt_data(o.inicio)),
        ("SAÍDA", fmt_data(o.fim)),
        ("DURAÇÃO", format!("{} noites", o.noites)),
    ];
    for (i, (rot, val)) in cols.iter().enumerate() {
        let cx = MX + i as f32 * col_w + 20.0;
        txt(&mut p, GRAY, "F2", 6.5, cx, y - 16.0, rot);
        txt(&mut p, NAVY_DARK, "F2", 13.0, cx, y - 34.0, val);
    }
    y -= 58.0;

    // ---------- Linha resumo ----------
    let mut resumo = format!(
        "{} hóspedes | {} quartos",
        o.hospedes_total, o.quartos_total
    );
    if let Some(pav) = &o.pavimento {
        let _ = write!(resumo, " | {pav}");
    }
    txt(&mut p, INK, "F2", 10.0, MX, y - 8.0, &resumo);
    y -= 26.0;

    // ---------- Acomodações do grupo ----------
    let por_unidade = o.modo_preco == "por_unidade";
    txt(&mut p, NAVY, "F2", 9.0, MX, y, "ACOMODAÇÕES DO GRUPO");
    y -= 10.0;
    // header da tabela — barra navy de cantos arredondados
    rrect(&mut p, NAVY, MX, y - 20.0, LARG, 20.0, 6.0);
    txt(
        &mut p,
        "1 1 1",
        "F2",
        8.0,
        MX + 14.0,
        y - 13.5,
        if por_unidade {
            "Acomodação"
        } else {
            "Categoria e ocupação"
        },
    );
    if por_unidade {
        txt(
            &mut p,
            "1 1 1",
            "F2",
            8.0,
            MX + LARG - 250.0,
            y - 13.5,
            "Pessoas",
        );
        txt(
            &mut p,
            "1 1 1",
            "F2",
            8.0,
            MX + LARG - 168.0,
            y - 13.5,
            "Diária",
        );
        txt(
            &mut p,
            "1 1 1",
            "F2",
            8.0,
            MX + LARG - 78.0,
            y - 13.5,
            "Total",
        );
    } else {
        txt(
            &mut p,
            "1 1 1",
            "F2",
            8.0,
            MX + LARG - 168.0,
            y - 13.5,
            "Quartos",
        );
        txt(
            &mut p,
            "1 1 1",
            "F2",
            8.0,
            MX + LARG - 78.0,
            y - 13.5,
            "Pessoas",
        );
    }
    y -= 20.0;
    // Guarda de página única: acima de 12 linhas o resto vira resumo.
    let max_linhas = 12;
    for it in itens.iter().take(max_linhas) {
        let label = match &it.ocupacao {
            Some(oc) if !oc.is_empty() => format!("{} - {}", it.categoria, oc),
            _ => it.categoria.clone(),
        };
        txt(&mut p, INK, "F1", 9.5, MX + 14.0, y - 14.0, &label);
        let pe = it.pessoas.to_string();
        if por_unidade {
            let diaria = it
                .valor
                .map_or(Decimal::ZERO, |v| v / Decimal::from(o.noites.max(1)));
            txt(
                &mut p,
                INK,
                "F1",
                9.0,
                MX + LARG - 250.0 + 24.0 - largura_texto(&pe, 9.0) / 2.0,
                y - 14.0,
                &pe,
            );
            txt(
                &mut p,
                INK,
                "F1",
                9.0,
                MX + LARG - 168.0,
                y - 14.0,
                &fmt_brl(money::round2(diaria)),
            );
            let total_it = it.valor.unwrap_or(Decimal::ZERO);
            txt(
                &mut p,
                INK,
                "F1",
                9.0,
                MX + LARG - 78.0,
                y - 14.0,
                &fmt_brl(total_it),
            );
        } else {
            let q = it.quantidade.to_string();
            txt(
                &mut p,
                INK,
                "F1",
                9.0,
                MX + LARG - 168.0 + 24.0 - largura_texto(&q, 9.0) / 2.0,
                y - 14.0,
                &q,
            );
            txt(
                &mut p,
                INK,
                "F1",
                9.0,
                MX + LARG - 78.0 + 24.0 - largura_texto(&pe, 9.0) / 2.0,
                y - 14.0,
                &pe,
            );
        }
        linha_cinza(&mut p, y - 21.0);
        y -= 22.0;
    }
    if itens.len() > max_linhas {
        let rest = itens.len() - max_linhas;
        txt(
            &mut p,
            GRAY,
            "F3",
            8.5,
            MX + 14.0,
            y - 12.0,
            &format!("… e mais {rest} configurações de acomodação."),
        );
        y -= 20.0;
    }
    if let Some(nota) = &o.nota_acomodacoes {
        if !nota.trim().is_empty() {
            y -= 2.0;
            txt(&mut p, GRAY, "F3", 8.5, MX + 14.0, y - 10.0, nota);
            y -= 18.0;
        }
    }
    y -= 8.0;

    // ---------- Card navy de totais ----------
    let card_h = 92.0;
    rrect(&mut p, NAVY, MX, y - card_h, LARG, card_h, 10.0);
    let (rot_esq, rot_dir) = match o.modo_preco.as_str() {
        "quarto_noite" => ("VALOR POR QUARTO / NOITE", "TOTAL DA PROPOSTA"),
        "por_unidade" => ("SOMA DAS DIÁRIAS / NOITE", "TOTAL DA PROPOSTA"),
        _ => ("VALOR POR PESSOA / NOITE", "TOTAL DO GRUPO"),
    };
    txt(
        &mut p,
        "0.70 0.82 0.86",
        "F2",
        7.0,
        MX + 22.0,
        y - 20.0,
        rot_esq,
    );
    txt(
        &mut p,
        "1 1 1",
        "F2",
        20.0,
        MX + 22.0,
        y - 44.0,
        &fmt_brl(o.valor_unitario),
    );
    let sub_esq = match o.modo_preco.as_str() {
        "quarto_noite" => format!("Por quarto, pelas {} noites", o.noites),
        "por_unidade" => format!("Todas as acomodações, pelas {} noites", o.noites),
        _ => format!("Por pessoa, pelas {} noites", o.noites),
    };
    txt(
        &mut p,
        "0.70 0.82 0.86",
        "F1",
        8.0,
        MX + 22.0,
        y - 60.0,
        &sub_esq,
    );
    let parcial = o.valor_unitario * Decimal::from(o.noites);
    txt(
        &mut p,
        "1 1 1",
        "F2",
        13.0,
        MX + 22.0,
        y - 77.0,
        &fmt_brl(parcial),
    );

    // Divisor vertical
    p.push(format!(
        "0.25 0.42 0.49 RG 0.8 w {:.1} {:.1} m {:.1} {:.1} l S",
        MX + LARG / 2.0,
        y - 12.0,
        MX + LARG / 2.0,
        y - card_h + 12.0
    ));
    let rx = MX + LARG / 2.0 + 22.0;
    txt(&mut p, "0.70 0.82 0.86", "F2", 7.0, rx, y - 20.0, rot_dir);
    txt(&mut p, "1 1 1", "F2", 22.0, rx, y - 46.0, &fmt_brl(o.total));
    let formula = match o.modo_preco.as_str() {
        "quarto_noite" => format!("{} quartos × {} noites", o.quartos_total, o.noites),
        "por_unidade" => format!("{} acomodações × {} noites", o.quartos_total, o.noites),
        _ => format!(
            "{} pessoas × {} noites × {}",
            o.hospedes_total,
            o.noites,
            fmt_brl(o.valor_unitario)
        ),
    };
    txt(&mut p, "0.70 0.82 0.86", "F1", 8.0, rx, y - 62.0, &formula);
    txt(
        &mut p,
        "0.70 0.82 0.86",
        "F1",
        8.0,
        rx,
        y - 76.0,
        "Condição comercial do grupo incluída.",
    );
    y -= card_h + 26.0;

    // ---------- Café da manhã ----------
    if o.inclui_cafe {
        txt(&mut p, NAVY, "F2", 9.0, MX, y, "CAFÉ DA MANHÃ INCLUÍDO");
        txt(
            &mut p,
            GRAY,
            "F1",
            9.0,
            MX,
            y - 15.0,
            &format!(
                "Para os {} hóspedes, nas {} manhãs de {} a {}.",
                o.hospedes_total,
                por_extenso(o.noites),
                fmt_data(o.inicio + chrono::Duration::days(1)),
                fmt_data(o.fim)
            ),
        );
        y -= 36.0;
    }

    // ---------- Condições ----------
    txt(&mut p, NAVY, "F2", 9.0, MX, y, "CONDIÇÕES DA PROPOSTA");
    y -= 16.0;
    let condicoes = o.condicoes.clone().unwrap_or_else(|| {
        format!(
            "Valor válido para {} pessoas na configuração apresentada. \
             Forma de pagamento e condições de cancelamento a combinar.",
            o.hospedes_total
        )
    });
    for linha in quebrar_texto(&condicoes, 100) {
        txt(&mut p, GRAY, "F1", 8.5, MX, y, &linha);
        y -= 12.0;
    }

    // ---------- Rodapé ----------
    linha_cinza(&mut p, 76.0);
    txt(&mut p, NAVY, "F2", 7.5, MX, 62.0, "POUSADA ESPÍRITO DO MAR");
    let pg = "Orçamento de hospedagem | 1/1".to_string();
    txt(
        &mut p,
        GRAY,
        "F1",
        7.0,
        MX + LARG - largura_texto(&pg, 7.0) - 4.0,
        62.0,
        &pg,
    );

    Ok(montar_com(&[p], Some((LOGO, LOGO_PX.0, LOGO_PX.1))))
}

/// Quebra simples por palavras — ~N chars por linha.
fn quebrar_texto(t: &str, max: usize) -> Vec<String> {
    let mut linhas = Vec::new();
    let mut atual = String::new();
    for palavra in t.split_whitespace() {
        if atual.len() + palavra.len() + 1 > max && !atual.is_empty() {
            linhas.push(std::mem::take(&mut atual));
        }
        if !atual.is_empty() {
            atual.push(' ');
        }
        atual.push_str(palavra);
    }
    if !atual.is_empty() {
        linhas.push(atual);
    }
    linhas
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    pub(super) fn orc_fake(modo: &str) -> Orcamento {
        Orcamento {
            id: 7,
            numero: 12,
            titulo: "Réveillon 2026/2027".into(),
            destinatario: Some("Agência Horizonte".into()),
            inicio: NaiveDate::from_ymd_opt(2026, 12, 28).unwrap(),
            fim: NaiveDate::from_ymd_opt(2027, 1, 2).unwrap(),
            noites: 5,
            hospedes_total: 30,
            quartos_total: 10,
            pavimento: Some("Pavimento superior".into()),
            modo_preco: modo.into(),
            valor_unitario: Decimal::new(30_000, 2),
            total: Decimal::new(4_500_000, 2),
            inclui_cafe: true,
            condicoes: None,
            nota_acomodacoes: Some(
                "Camas de casal, solteiro e beliches, conforme distribuição combinada".into(),
            ),
            valido_ate: Some(NaiveDate::from_ymd_opt(2025, 12, 20).unwrap()),
            status: "rascunho".into(),
            usuario_id: Some(1),
            criado_em: Utc::now(),
            atualizado_em: Utc::now(),
            version: 1,
        }
    }

    pub(super) fn itens_fake() -> Vec<OrcamentoItem> {
        vec![
            OrcamentoItem {
                id: 1,
                orcamento_id: 7,
                tipo_acomodacao_id: Some(1),
                categoria: "Standard".into(),
                ocupacao: Some("triplo".into()),
                quantidade: 7,
                pessoas: 21,
                ordem: 0,
                idacomodacao: None,
                valor: None,
            },
            OrcamentoItem {
                id: 2,
                orcamento_id: 7,
                tipo_acomodacao_id: Some(2),
                categoria: "Família".into(),
                ocupacao: Some("quádruplo".into()),
                quantidade: 3,
                pessoas: 9,
                ordem: 1,
                idacomodacao: None,
                valor: None,
            },
        ]
    }

    #[test]
    fn pdf_layout_grupo_valido() {
        let pdf = orcamento_pdf(&orc_fake("pessoa_noite"), &itens_fake()).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.starts_with("%PDF-1.4"), "cabeçalho PDF");
        assert!(s.contains("trailer") && s.contains("startxref"), "xref ok");
        // Blocos do layout de referência
        for trecho in [
            "OR",
            "AMENTO DE HOSPEDAGEM",
            "ENTRADA",
            "SA",
            "DURA",
            "ACOMODA",
            "VALOR POR PESSOA / NOITE",
            "TOTAL DO GRUPO",
            "CAF",
            "POUSADA ESP",
        ] {
            assert!(s.contains(trecho), "faltou bloco: {trecho}");
        }
        // Valores BRL formatados
        assert!(s.contains("R$ 300,00"), "valor unitário");
        assert!(s.contains("R$ 45.000,00"), "total do grupo");
        assert!(s.contains("R$ 1.500,00"), "parcial pessoa×noites");
        assert!(s.contains("30 pessoas"), "fórmula");
        assert!(
            s.contains("28/12/2026") && s.contains("02/01/2027"),
            "datas pt-BR"
        );
        assert!(s.contains("Standard - triplo"), "linha da tabela");
        assert!(s.contains("cinco manh"), "café da manhã por extenso");
        assert!(s.contains("/F3"), "itálico na nota de acomodações");
        // Logo real embutido como XObject JPEG
        assert!(s.contains("/Im1"), "referência à imagem do logo");
        assert!(
            s.contains("/DCTDecode") && s.contains("/Subtype /Image"),
            "XObject JPEG do logo"
        );
    }

    #[test]
    fn por_extenso_pt_br() {
        for (n, esperado) in [
            (1, "uma"),
            (2, "duas"),
            (5, "cinco"),
            (11, "onze"),
            (19, "dezenove"),
            (20, "vinte"),
            (21, "vinte e uma"),
            (45, "quarenta e cinco"),
            (99, "noventa e nove"),
        ] {
            assert_eq!(super::por_extenso(n), esperado, "n={n}");
        }
        assert_eq!(super::por_extenso(100), "100", "fora da faixa → dígitos");
    }

    #[test]
    fn pdf_modo_quarto_noite() {
        let mut o = orc_fake("quarto_noite");
        o.inclui_cafe = false;
        let pdf = orcamento_pdf(&o, &itens_fake()).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.contains("VALOR POR QUARTO / NOITE"));
        assert!(s.contains("TOTAL DA PROPOSTA"));
        assert!(s.contains("10 quartos"), "fórmula por quarto");
        assert!(!s.contains("CAF"), "sem seção de café quando desmarcado");
    }

    #[test]
    fn pdf_modo_por_unidade() {
        let mut o = orc_fake("por_unidade");
        o.valor_unitario = Decimal::new(82_000, 2); // soma das diárias/noite
        o.total = Decimal::new(410_000, 2);
        o.hospedes_total = 6;
        o.quartos_total = 2;
        let itens = vec![
            OrcamentoItem {
                id: 1,
                orcamento_id: 7,
                tipo_acomodacao_id: Some(1),
                categoria: "Quarto 02".into(),
                ocupacao: Some("Suíte Casal".into()),
                quantidade: 1,
                pessoas: 2,
                ordem: 0,
                idacomodacao: Some(42),
                valor: Some(Decimal::new(205_000, 2)),
            },
            OrcamentoItem {
                id: 2,
                orcamento_id: 7,
                tipo_acomodacao_id: Some(2),
                categoria: "Chalé 04".into(),
                ocupacao: Some("Família".into()),
                quantidade: 1,
                pessoas: 4,
                ordem: 1,
                idacomodacao: Some(43),
                valor: Some(Decimal::new(205_000, 2)),
            },
        ];
        let pdf = orcamento_pdf(&o, &itens).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.contains("SOMA DAS DI"), "rótulo diárias/noite");
        assert!(s.contains("acomoda"), "fórmula por acomodações");
        assert!(s.contains("Quarto 02 - Su"), "linha da unidade");
        assert!(s.contains("R$ 2.050,00"), "total da linha");
        assert!(s.contains("R$ 410,00"), "diária da linha");
    }

    #[test]
    fn pdf_muitos_itens_trunca() {
        let mut itens = itens_fake();
        for i in 0..15 {
            let mut it = itens[0].clone();
            it.id = 10 + i;
            itens.push(it);
        }
        let pdf = orcamento_pdf(&orc_fake("pessoa_noite"), &itens).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.contains("configura"), "linha de resumo dos excedentes");
        assert_eq!(s.matches("/Type /Page ").count(), 1, "página única");
    }

    #[test]
    fn fmt_brl_milhares() {
        assert_eq!(fmt_brl(Decimal::ZERO), "R$ 0,00");
        assert_eq!(fmt_brl(Decimal::new(150_050, 2)), "R$ 1.500,50");
        assert_eq!(fmt_brl(Decimal::new(45_000, 0)), "R$ 45.000,00");
        assert_eq!(fmt_brl(Decimal::new(123_456_789, 2)), "R$ 1.234.567,89");
    }

    #[test]
    fn quebrar_texto_respeita_limite() {
        let linhas = quebrar_texto(&"palavra ".repeat(40), 30);
        assert!(linhas.len() > 1);
        assert!(linhas.iter().all(|l| l.len() <= 30));
    }
}
