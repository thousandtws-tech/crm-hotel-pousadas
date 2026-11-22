//! Catálogo dos conectores Google — 16 serviços em 3 grupos (Hub de
//! Integrações). Scopes oficiais mínimos por conector: nunca se pede a
//! conta Google inteira de uma vez (consentimento incremental).
use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConectorGoogle {
    pub id: &'static str,
    pub nome: &'static str,
    pub grupo: &'static str, // "marketing" | "maps" | "produtividade"
    pub descricao: &'static str,
    /// Scopes OAuth mínimos do conector (docs oficiais).
    pub scopes: &'static [&'static str],
    /// `true` quando as operações da API já estão implementadas —
    /// `false` = conector catalogado aguardando implantação (não é fake).
    pub implementado: bool,
}

const BASE: &[&str] = &["openid", "email", "profile"];
const GA4: &[&str] = &["https://www.googleapis.com/auth/analytics.readonly"];
const SC: &[&str] = &["https://www.googleapis.com/auth/webmasters.readonly"];
const ADS: &[&str] = &["https://www.googleapis.com/auth/adwords"];
const GTM_R: &[&str] = &["https://www.googleapis.com/auth/tagmanager.readonly"];
const GBP: &[&str] = &["https://www.googleapis.com/auth/business.manage"];
const MC: &[&str] = &["https://www.googleapis.com/auth/content"];
const DRIVE: &[&str] = &["https://www.googleapis.com/auth/drive.file"];
const SHEETS: &[&str] = &["https://www.googleapis.com/auth/spreadsheets"];
const CAL: &[&str] = &["https://www.googleapis.com/auth/calendar"];
const DOCS: &[&str] = &["https://www.googleapis.com/auth/documents"];
const PEOPLE: &[&str] = &["https://www.googleapis.com/auth/contacts"];

/// Os 16 conectores do Hub — Maps usam API Key (sem OAuth), por isso
/// `scopes` vazio: a credencial é a `api_key` do cofre, restrita por API.
pub const CONECTORES: &[ConectorGoogle] = &[
    // ---- marketing --------------------------------------------------------
    ConectorGoogle {
        id: "google-ads",
        nome: "Google Ads",
        grupo: "marketing",
        descricao: "Campanhas, custo, cliques, conversões e ROAS.",
        scopes: ADS,
        implementado: false,
    },
    ConectorGoogle {
        id: "ga4",
        nome: "Google Analytics 4",
        grupo: "marketing",
        descricao: "Sessões, usuários, canais e eventos da propriedade.",
        scopes: GA4,
        implementado: false,
    },
    ConectorGoogle {
        id: "search-console",
        nome: "Search Console",
        grupo: "marketing",
        descricao: "Cliques, impressões, CTR e posição média de busca.",
        scopes: SC,
        implementado: false,
    },
    ConectorGoogle {
        id: "tag-manager",
        nome: "Tag Manager",
        grupo: "marketing",
        descricao: "Containers, tags, triggers e versões publicadas.",
        scopes: GTM_R,
        implementado: false,
    },
    ConectorGoogle {
        id: "business-profile",
        nome: "Business Profile",
        grupo: "marketing",
        descricao: "Ficha do estabelecimento, avaliações e respostas.",
        scopes: GBP,
        implementado: false,
    },
    ConectorGoogle {
        id: "merchant-center",
        nome: "Merchant Center",
        grupo: "marketing",
        descricao: "Catálogo de produtos, preços e diagnósticos.",
        scopes: MC,
        implementado: false,
    },
    // ---- maps -------------------------------------------------------------
    ConectorGoogle {
        id: "maps",
        nome: "Google Maps",
        grupo: "maps",
        descricao: "Mapa interativo, marcadores e localização da pousada.",
        scopes: &[],
        implementado: false,
    },
    ConectorGoogle {
        id: "places",
        nome: "Places",
        grupo: "maps",
        descricao: "Autocomplete e detalhes de estabelecimentos.",
        scopes: &[],
        implementado: false,
    },
    ConectorGoogle {
        id: "routes",
        nome: "Routes",
        grupo: "maps",
        descricao: "Rotas, distância e duração entre origem e destino.",
        scopes: &[],
        implementado: false,
    },
    ConectorGoogle {
        id: "geocoding",
        nome: "Geocoding",
        grupo: "maps",
        descricao: "Endereço ⇄ coordenadas com normalização.",
        scopes: &[],
        implementado: false,
    },
    ConectorGoogle {
        id: "address-validation",
        nome: "Address Validation",
        grupo: "maps",
        descricao: "Validação e correção de endereços postais.",
        scopes: &[],
        implementado: false,
    },
    // ---- produtividade -----------------------------------------------------
    ConectorGoogle {
        id: "drive",
        nome: "Drive",
        grupo: "produtividade",
        descricao: "Pastas, upload e compartilhamento de documentos.",
        scopes: DRIVE,
        implementado: false,
    },
    ConectorGoogle {
        id: "sheets",
        nome: "Sheets",
        grupo: "produtividade",
        descricao: "Leitura/escrita de planilhas e exportações.",
        scopes: SHEETS,
        implementado: false,
    },
    ConectorGoogle {
        id: "calendar",
        nome: "Calendar",
        grupo: "produtividade",
        descricao: "Eventos, participantes e sincronização incremental.",
        scopes: CAL,
        implementado: false,
    },
    ConectorGoogle {
        id: "docs",
        nome: "Docs",
        grupo: "produtividade",
        descricao: "Criação e edição de documentos com templates.",
        scopes: DOCS,
        implementado: false,
    },
    ConectorGoogle {
        id: "contacts",
        nome: "Contacts",
        grupo: "produtividade",
        descricao: "People API — contatos, grupos e sync bidirecional.",
        scopes: PEOPLE,
        implementado: false,
    },
];

/// Scopes base + os do conector pedido — consentimento incremental
/// (`include_granted_scopes` no lado do Google soma os já dados).
pub fn scopes_de(ids: &[&str]) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = BASE.to_vec();
    for id in ids {
        if let Some(c) = CONECTORES.iter().find(|c| &c.id == id) {
            for s in c.scopes {
                if !out.contains(s) {
                    out.push(s);
                }
            }
        }
    }
    out
}
