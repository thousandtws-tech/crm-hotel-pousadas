//! Relatório LGPD legível (art. 18, §5º — formato acessível) do export
//! do titular. PDF mínimo gerado à mão — Helvetica/WinAnsi (latin-1
//! cobre pt-BR), zero dependência de fonte embutida ou de sistema.
//! Só campos amigáveis entram no PDF: chaves internas nunca aparecem.

use std::fmt::Write as _;

use serde_json::Value;

use crate::error::AppResult;
use clarituz_domain::error::DomainError;

/// Campos do titular exibidos — ordem é a ordem do relatório.
const CAMPOS_CLIENTE: &[(&str, &str)] = &[
    ("nome", "Nome completo"),
    ("email", "E-mail"),
    ("telefone", "Telefone"),
    ("cpf", "CPF"),
    ("data_nascimento", "Data de nascimento"),
    ("nacionalidade", "Nacionalidade"),
    ("naturalidade", "Naturalidade"),
    ("profissao", "Profissão"),
    ("logradouro", "Logradouro"),
    ("numero", "Número"),
    ("complemento", "Complemento"),
    ("bairro", "Bairro"),
    ("cidade", "Cidade"),
    ("estado", "Estado"),
    ("cep", "CEP"),
    ("pais", "País"),
];

const CONSENTIMENTOS: &[(&str, &str)] = &[
    ("whatsapp_optin", "Receber avisos da estadia no WhatsApp"),
    ("consent_marketing", "Receber ofertas e novidades"),
    ("lgpd_opt_out", "Descadastro de marketing"),
];

const CAMPOS_RESERVA: &[(&str, &str)] = &[
    ("entradaprevista", "Check-in"),
    ("saidaprevista", "Check-out"),
    ("status", "Situação"),
    ("valortotal", "Valor total"),
    ("valor_total", "Valor total"),
];

const CAMPOS_AVALIACAO: &[(&str, &str)] = &[
    ("nota_geral", "Nota"),
    ("comentario", "Comentário"),
    ("resposta", "Resposta da pousada"),
];

const CAMPOS_SOLICITACAO: &[(&str, &str)] = &[
    ("tipo", "Tipo"),
    ("status", "Situação"),
    ("criado_em", "Aberta em"),
    ("respondida_em", "Respondida em"),
];

fn formatar_data_iso(s: &str) -> String {
    let bytes = s.as_bytes();
    if bytes.len() >= 10 && bytes[4] == b'-' && bytes[7] == b'-' {
        let ano = &s[0..4];
        let mes = &s[5..7];
        let dia = &s[8..10];
        if ano.chars().all(|c| c.is_ascii_digit())
            && mes.chars().all(|c| c.is_ascii_digit())
            && dia.chars().all(|c| c.is_ascii_digit())
        {
            if bytes.len() >= 16 && (bytes[10] == b'T' || bytes[10] == b' ') && bytes[13] == b':' {
                let hora = &s[11..16];
                return format!("{dia}/{mes}/{ano} às {hora}");
            }
            return format!("{dia}/{mes}/{ano}");
        }
    }
    s.to_string()
}

fn formatar_cpf(s: &str) -> String {
    let dig: String = s.chars().filter(char::is_ascii_digit).collect();
    if dig.len() == 11 {
        return format!(
            "{}.{}.{}-{}",
            &dig[0..3],
            &dig[3..6],
            &dig[6..9],
            &dig[9..11]
        );
    }
    s.to_string()
}

fn formatar_telefone(s: &str) -> String {
    let dig: String = s.chars().filter(char::is_ascii_digit).collect();
    match dig.len() {
        13 if dig.starts_with("55") => {
            format!("+55 ({}) {}-{}", &dig[2..4], &dig[4..9], &dig[9..13])
        }
        12 if dig.starts_with("55") => {
            format!("+55 ({}) {}-{}", &dig[2..4], &dig[4..8], &dig[8..12])
        }
        11 => format!("({}) {}-{}", &dig[0..2], &dig[2..7], &dig[7..11]),
        10 => format!("({}) {}-{}", &dig[0..2], &dig[2..6], &dig[6..10]),
        _ => s.to_string(),
    }
}

fn formatar_status(s: &str) -> String {
    match s.trim().to_ascii_lowercase().as_str() {
        "p" | "pendente" | "confirmada" => "Confirmada".into(),
        "i" | "iniciada" => "Hospedado (Check-in realizado)".into(),
        "c" | "cancelada" => "Cancelada".into(),
        "f" | "finalizada" => "Concluída (Check-out realizado)".into(),
        "aberta" => "Em análise".into(),
        "concluida" | "respondida" => "Respondida".into(),
        _ => s.to_string(),
    }
}

fn formatar_moeda(n: f64) -> String {
    let centavos = (n * 100.0).round() as i64;
    let inteiro = (centavos / 100).abs();
    let frac = (centavos % 100).abs();
    let s = inteiro.to_string();
    let mut milhar = String::new();
    for (i, c) in s.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            milhar.push('.');
        }
        milhar.push(c);
    }
    let formatado: String = milhar.chars().rev().collect();
    format!("R$ {formatado},{frac:02}")
}

fn valor_str(v: &Value, chave: &str) -> Option<String> {
    let bruto = match &v[chave] {
        Value::String(s) if !s.is_empty() => s.clone(),
        Value::Number(n) => {
            if matches!(chave, "valortotal" | "valor_total") {
                if let Some(f) = n.as_f64() {
                    return Some(formatar_moeda(f));
                }
            }
            n.to_string()
        }
        Value::Bool(b) => return Some(if *b { "Sim" } else { "Não" }.into()),
        _ => return None,
    };
    let fmt = match chave {
        "cpf" => formatar_cpf(&bruto),
        "telefone" => formatar_telefone(&bruto),
        "status" => formatar_status(&bruto),
        "data_nascimento" | "entradaprevista" | "saidaprevista" | "criado_em" | "respondida_em"
        | "exportado_em" => formatar_data_iso(&bruto),
        _ => bruto,
    };
    Some(fmt)
}

/// Uma linha de texto a ser impressa: tamanho da fonte + negrito + texto.
enum Linha {
    Titulo { pousada: String, gerado_em: String },
    Secao(String),
    Campo { rotulo: String, valor: String },
    Subtitulo(String),
    Corpo(String),
    Espaco,
}

/// Operador gráfico renderizado numa página PDF.
type Cmd = String;

/// Bloco de seção listada no relatório — título, rótulo singular do item,
/// chave da lista no export e campos exibidos (chave → rótulo).
type Bloco = (
    &'static str,
    &'static str,
    &'static str,
    &'static [(&'static str, &'static str)],
);

/// Acumula os comandos gráficos do relatório e pagina em A4.
struct Paginas<'a> {
    prontas: Vec<Vec<Cmd>>,
    corrente: Vec<Cmd>,
    y: i32,
    marca: &'a super::marca_pdf::MarcaPdf,
}

const MARGEM_X: i32 = 48;
const LARGURA_UTIL: i32 = 499; // 595 - 2*48
const TOPO_Y: i32 = 790;
const RODAPE_Y: i32 = 64;
const CORPO_FONTE: u16 = 10;

impl<'a> Paginas<'a> {
    fn novo(marca: &'a super::marca_pdf::MarcaPdf) -> Self {
        Self {
            prontas: Vec::new(),
            corrente: Vec::new(),
            y: TOPO_Y,
            marca,
        }
    }

    fn quebrar(&mut self) {
        if !self.corrente.is_empty() {
            self.prontas.push(std::mem::take(&mut self.corrente));
        }
        self.y = TOPO_Y;
    }

    fn push(&mut self, l: Linha) {
        match l {
            Linha::Titulo { pousada, gerado_em } => {
                let box_h = 74;
                let box_y = self.y - box_h + 18;
                self.corrente.push(format!(
                    "{} rg {MARGEM_X} {box_y} {LARGURA_UTIL} {box_h} re f",
                    self.marca.primaria,
                ));
                self.corrente.push(format!(
                    "{} rg {MARGEM_X} {box_y} {LARGURA_UTIL} 2 re f",
                    self.marca.destaque,
                ));
                let logo_x = MARGEM_X + LARGURA_UTIL - 81;
                self.corrente
                    .push(format!("1 1 1 rg {logo_x} {} 66 48 re f", box_y + 13));
                self.corrente.push(self.marca.desenhar_logo(
                    logo_x as f32 + 4.0,
                    box_y as f32 + 17.0,
                    58.0,
                    40.0,
                ));
                let tx = MARGEM_X + 20;
                let y_eye = box_y + box_h - 20;
                let y_tit = box_y + box_h - 42;
                let y_sub = box_y + 14;
                self.corrente.push(format!(
                    "1 1 1 rg BT /F2 8 Tf {tx} {y_eye} Td ({}) Tj ET",
                    esc("PORTAL DE PRIVACIDADE  ·  RELATÓRIO DO TITULAR (LGPD ART. 18)")
                ));
                let titulo = format!("Meus dados — {pousada}");
                let tamanho = 16.0_f32.min(385.0 / (titulo.chars().count() as f32 * 0.65));
                self.corrente.push(format!(
                    "1 1 1 rg BT /F2 {tamanho:.1} Tf {tx} {y_tit} Td ({}) Tj ET",
                    esc(&titulo)
                ));
                self.corrente.push(format!(
                    "1 1 1 rg BT /F1 9 Tf {tx} {y_sub} Td ({}) Tj ET",
                    esc(&format!("Documento emitido em {gerado_em}"))
                ));
                self.y = box_y - 10;
            }
            Linha::Secao(t) => {
                if self.y - 34 < RODAPE_Y {
                    self.quebrar();
                }
                self.y -= 22;
                self.corrente.push(format!(
                    "{} rg BT /F2 11 Tf {MARGEM_X} {} Td ({}) Tj ET",
                    self.marca.primaria,
                    self.y,
                    esc(&t)
                ));
                self.y -= 6;
                self.corrente.push(format!(
                    "{} RG 0.8 w {MARGEM_X} {} m {} {} l S",
                    self.marca.borda,
                    self.y,
                    MARGEM_X + LARGURA_UTIL,
                    self.y
                ));
                self.y -= 4;
            }
            Linha::Subtitulo(t) => {
                if self.y - 18 < RODAPE_Y {
                    self.quebrar();
                }
                self.y -= 16;
                self.corrente.push(format!(
                    "{} rg BT /F2 10 Tf {MARGEM_X} {} Td ({}) Tj ET",
                    self.marca.secundaria,
                    self.y,
                    esc(&t)
                ));
            }
            Linha::Campo { rotulo, valor } => {
                if self.y - 16 < RODAPE_Y {
                    self.quebrar();
                }
                self.y -= 15;
                let x_val = MARGEM_X + 199;
                self.corrente.push(format!(
                    "0.325 0.420 0.451 rg BT /F1 {CORPO_FONTE} Tf {MARGEM_X} {} Td ({}) Tj ET",
                    self.y,
                    esc(&rotulo)
                ));
                self.corrente.push(format!(
                    "0.05 0.12 0.16 rg BT /F2 {CORPO_FONTE} Tf {x_val} {} Td ({}) Tj ET",
                    self.y,
                    esc(&valor)
                ));
            }
            Linha::Corpo(t) => {
                if self.y - 15 < RODAPE_Y {
                    self.quebrar();
                }
                self.y -= 14;
                self.corrente.push(format!(
                    "0.20 0.27 0.30 rg BT /F1 {CORPO_FONTE} Tf {MARGEM_X} {} Td ({}) Tj ET",
                    self.y,
                    esc(&t)
                ));
            }
            Linha::Espaco => {
                self.y -= 6;
            }
        }
    }

    fn terminar(mut self) -> Vec<Vec<Cmd>> {
        self.quebrar();
        let total = self.prontas.len().max(1);
        for (idx, cmds) in self.prontas.iter_mut().enumerate() {
            cmds.push(format!(
                "{} RG 0.6 w {MARGEM_X} 48 m {} 48 l S",
                self.marca.borda,
                MARGEM_X + LARGURA_UTIL
            ));
            cmds.push(format!(
                "0.45 0.52 0.55 rg BT /F1 8 Tf {MARGEM_X} 34 Td ({}) Tj ET",
                esc("Relatório oficial de privacidade · Lei Geral de Proteção de Dados (Lei 13.709/2018)")
            ));
            let pag_label = format!("Página {} de {}", idx + 1, total);
            let x_pag = MARGEM_X + LARGURA_UTIL - 58;
            cmds.push(format!(
                "0.45 0.52 0.55 rg BT /F1 8 Tf {x_pag} 34 Td ({}) Tj ET",
                esc(&pag_label)
            ));
        }
        self.prontas
    }
}

/// Converte um char Unicode para o byte correspondente em WinAnsiEncoding (CP1252 / Latin-1).
pub(crate) fn char_winansi(c: char) -> Option<u8> {
    let u = c as u32;
    match u {
        0x20..=0x7E | 0xA0..=0xFF => Some(u as u8),
        0x2013 => Some(0x96),          // – en-dash
        0x2014 => Some(0x97),          // — em-dash
        0x2018 | 0x2019 => Some(0x92), // ' '
        0x201C | 0x201D => Some(0x93), // " "
        0x2022 => Some(0x95),          // • bullet
        0x2026 => Some(0x85),          // … reticências
        0x20AC => Some(0x80),          // €
        _ => None,
    }
}

/// Escapa caracteres do literal PDF e codifica acentos/pontuação em octal WinAnsi (`\ddd`),
/// mantendo o stream 100% ASCII para que `/Length` e `xref` sejam exatos em bytes.
pub(crate) fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    for c in s.chars() {
        match c {
            '(' | ')' | '\\' => {
                out.push('\\');
                out.push(c);
            }
            c if c.is_ascii_graphic() || c == ' ' => out.push(c),
            c => match char_winansi(c) {
                Some(b) => {
                    let _ = write!(out, "\\{b:03o}");
                }
                None => out.push('?'),
            },
        }
    }
    out
}

/// Serializa as páginas num PDF válido — xref + trailer corretos.
/// `montar` + imagem JPEG opcional exposta como `/Im1` em todas as páginas
/// (dimensões em pixels — o posicionamento fica no `cm`/`Do` do conteúdo).
pub(crate) fn montar_com(paginas: &[Vec<Cmd>], jpeg: Option<(&[u8], u32, u32)>) -> Vec<u8> {
    // Objetos: 1=Catalog, 2=Pages, 3..=2+N*2 alternam Page/Contents,
    // depois as fontes /F1 (Helvetica), /F2 (Helvetica-Bold),
    // /F3 (Helvetica-Oblique) e, por último, a imagem /Im1 (se houver).
    let n_pag = paginas.len().max(1);
    let id_fonte1 = 3 + n_pag * 2;
    let id_fonte2 = id_fonte1 + 1;
    let id_fonte3 = id_fonte2 + 1;
    let id_img = id_fonte3 + 1;
    let ultimo = if jpeg.is_some() { id_img } else { id_fonte3 };

    let mut out: Vec<u8> = b"%PDF-1.4\n".to_vec();
    let mut offsets: Vec<usize> = Vec::with_capacity(id_fonte2 + 1);
    let mut obj = |buf: &mut Vec<u8>, id: usize, corpo: &[u8]| {
        while offsets.len() <= id {
            offsets.push(0);
        }
        offsets[id] = buf.len();
        buf.extend(format!("{id} 0 obj\n").as_bytes());
        buf.extend(corpo);
        buf.extend(b"\nendobj\n");
    };

    obj(&mut out, 1, b"<< /Type /Catalog /Pages 2 0 R >>");

    let mut kids = String::new();
    for i in 0..n_pag {
        let _ = write!(kids, "{} 0 R ", 3 + i * 2);
    }
    obj(
        &mut out,
        2,
        format!("<< /Type /Pages /Kids [ {kids}] /Count {n_pag} >>").as_bytes(),
    );

    for (i, cmds) in paginas.iter().enumerate().take(n_pag) {
        let id_page = 3 + i * 2;
        let id_contents = id_page + 1;
        let xobject = if jpeg.is_some() {
            format!(" /XObject << /Im1 {id_img} 0 R >>")
        } else {
            String::new()
        };
        obj(
            &mut out,
            id_page,
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] \
                 /Resources << /Font << /F1 {id_fonte1} 0 R /F2 {id_fonte2} 0 R \
                 /F3 {id_fonte3} 0 R >>{xobject} >> /Contents {id_contents} 0 R >>"
            )
            .as_bytes(),
        );
        let stream = cmds.join("\n");
        obj(
            &mut out,
            id_contents,
            format!(
                "<< /Length {} >>\nstream\n{stream}\nendstream",
                stream.len()
            )
            .as_bytes(),
        );
    }
    if paginas.is_empty() {
        obj(
            &mut out,
            3,
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> >>",
        );
        obj(&mut out, 4, b"<< /Length 0 >>\nstream\n\nendstream");
    }

    for (id, nome) in [
        (id_fonte1, "Helvetica"),
        (id_fonte2, "Helvetica-Bold"),
        (id_fonte3, "Helvetica-Oblique"),
    ] {
        obj(
            &mut out,
            id,
            format!(
                "<< /Type /Font /Subtype /Type1 /BaseFont /{nome} \
                 /Encoding /WinAnsiEncoding >>"
            )
            .as_bytes(),
        );
    }

    if let Some((bytes, w, h)) = jpeg {
        let mut corpo = format!(
            "<< /Type /XObject /Subtype /Image /Width {w} /Height {h} \
             /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode \
             /Length {} >>\nstream\n",
            bytes.len()
        )
        .into_bytes();
        corpo.extend(bytes);
        corpo.extend(b"\nendstream");
        obj(&mut out, id_img, &corpo);
    }

    let xref = out.len();
    out.extend(format!("xref\n0 {}\n", ultimo + 1).as_bytes());
    out.extend(b"0000000000 65535 f \n");
    for &off in offsets.iter().take(ultimo + 1).skip(1) {
        out.extend(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            ultimo + 1
        )
        .as_bytes(),
    );
    out
}

fn secoes(export: &Value, pousada: &str) -> Vec<Linha> {
    let gerado_em = valor_str(export, "exportado_em").unwrap_or_else(|| "—".into());
    let mut linhas = vec![
        Linha::Titulo {
            pousada: pousada.to_string(),
            gerado_em,
        },
        Linha::Secao("Dados pessoais".into()),
    ];

    let cli = &export["cliente"];
    let mut algum = false;
    for (chave, rotulo) in CAMPOS_CLIENTE {
        if let Some(v) = valor_str(cli, chave) {
            linhas.push(Linha::Campo {
                rotulo: (*rotulo).into(),
                valor: v,
            });
            algum = true;
        }
    }
    if !algum {
        linhas.push(Linha::Corpo("Nenhum registro encontrado.".into()));
    }

    linhas.push(Linha::Secao("Preferências e consentimentos".into()));
    for (chave, rotulo) in CONSENTIMENTOS {
        let v = valor_str(cli, chave).unwrap_or_else(|| "Não".into());
        linhas.push(Linha::Campo {
            rotulo: (*rotulo).into(),
            valor: v,
        });
    }

    let blocos: [Bloco; 3] = [
        (
            "Histórico de reservas",
            "Reserva",
            "reservas",
            CAMPOS_RESERVA,
        ),
        (
            "Avaliações registradas",
            "Avaliação",
            "avaliacoes",
            CAMPOS_AVALIACAO,
        ),
        (
            "Solicitações de privacidade (LGPD)",
            "Solicitação",
            "solicitacoes",
            CAMPOS_SOLICITACAO,
        ),
    ];
    for (titulo, singular, lista, campos) in blocos {
        linhas.push(Linha::Secao(titulo.into()));
        let itens = export[lista].as_array();
        if itens.is_none_or(std::vec::Vec::is_empty) {
            linhas.push(Linha::Corpo("Nenhum registro encontrado.".into()));
            continue;
        }
        for (i, item) in itens.unwrap().iter().enumerate() {
            linhas.push(Linha::Subtitulo(format!("{singular} #{}", i + 1)));
            let mut algum = false;
            for (chave, rotulo) in campos {
                if let Some(v) = valor_str(item, chave) {
                    linhas.push(Linha::Campo {
                        rotulo: (*rotulo).into(),
                        valor: v,
                    });
                    algum = true;
                }
            }
            if !algum {
                linhas.push(Linha::Corpo("(sem dados adicionais)".into()));
            }
            linhas.push(Linha::Espaco);
        }
    }

    linhas.push(Linha::Secao("Seus direitos como titular".into()));
    linhas.push(Linha::Corpo(
        "Dúvidas, correções ou exclusão? Fale com a recepção da pousada ou use o Portal do Hóspede.".into(),
    ));
    linhas.push(Linha::Corpo(
        "Seus direitos de titular estão garantidos pelo art. 18 da LGPD (Lei 13.709/2018).".into(),
    ));
    linhas
}

/// Renderiza o export do titular (`exportar_cliente`) em PDF.
pub fn render_export(export: &Value, marca: &super::marca_pdf::MarcaPdf) -> AppResult<Vec<u8>> {
    let mut pag = Paginas::novo(marca);
    for linha in secoes(export, &marca.nome) {
        pag.push(linha);
    }
    let paginas = pag.terminar();
    if paginas.is_empty() {
        tracing::error!("lgpd pdf: export sem conteúdo");
        return Err(DomainError::Infra.into());
    }
    Ok(montar_com(&paginas, Some(marca.jpeg())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn export_fake() -> Value {
        json!({
            "cliente": {
                "nome": "Maria da Glória (Silva)",
                "email": "maria@teste.com",
                "cpf": "123.456.789-00",
                "whatsapp_optin": true,
                "consent_marketing": false,
                "lgpd_opt_out": false
            },
            "reservas": [
                {"entradaprevista": "2025-12-01", "saidaprevista": "2025-12-05",
                 "status": "confirmada", "valortotal": 1200.50}
            ],
            "avaliacoes": [],
            "solicitacoes": [],
            "exportado_em": "2025-11-18T19:00:00Z"
        })
    }

    #[test]
    fn pdf_valido_e_legivel() {
        let marca = super::super::marca_pdf::MarcaPdf::nova(None, "Pousada Espírito do Mar");
        let pdf = render_export(&export_fake(), &marca).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.starts_with("%PDF-1.4"), "cabeçalho PDF");
        assert!(s.contains("trailer"), "trailer presente");
        assert!(s.contains("startxref"), "xref presente");
        assert!(
            s.contains("Maria da Gl\\363ria \\(Silva\\)"),
            "parênteses escapados e acento codificado em WinAnsi octal"
        );
        assert!(
            s.contains("Meus dados \\227 Pousada Esp\\355rito do Mar"),
            "travessão e acento em WinAnsi sem mojibake"
        );
        assert!(
            s.contains("Receber ofertas e novidades") && s.contains("N\\343o"),
            "consentimento"
        );
        assert!(s.contains("01/12/2025"), "data formatada em pt-BR");
        assert!(s.contains("R$ 1.200,50"), "moeda formatada em BRL");
        assert!(!s.contains("idcliente"), "sem campos internos");
    }

    #[test]
    fn pagina_quando_conteudo_excede() {
        let mut e = export_fake();
        let reservas: Vec<Value> = (0..60)
            .map(|_| json!({"entradaprevista": "2025-12-01"}))
            .collect();
        e["reservas"] = json!(reservas);
        let marca = super::super::marca_pdf::MarcaPdf::nova(None, "Pousada");
        let pdf = render_export(&e, &marca).unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.matches("/Type /Page ").count() >= 2, "mais de uma página");
    }
}
