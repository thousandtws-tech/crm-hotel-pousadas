use std::{io::Cursor, sync::Arc, time::Duration};

use clarituz_domain::{
    entities::IdentidadeVisual,
    ports::{EstabelecimentoRepository, ObjectStore},
};
use image::{codecs::jpeg::JpegEncoder, ImageReader, Limits};

const LOGO_OFICIAL: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/assets/logo-pousada.jpg"
));

pub struct MarcaPdfService {
    estabelecimento: Arc<dyn EstabelecimentoRepository>,
    storage: Arc<dyn ObjectStore>,
}

impl MarcaPdfService {
    pub fn new(
        estabelecimento: Arc<dyn EstabelecimentoRepository>,
        storage: Arc<dyn ObjectStore>,
    ) -> Self {
        Self {
            estabelecimento,
            storage,
        }
    }

    pub async fn carregar(&self, nome_padrao: &str) -> MarcaPdf {
        let identidade = self.estabelecimento.identidade().await.ok();
        let mut marca = MarcaPdf::nova(identidade.as_ref(), nome_padrao);
        if identidade.and_then(|i| i.logo_versao).is_some() {
            let arquivo = async {
                let (_, caminho) = self.estabelecimento.logo_atual().await.ok()??;
                self.storage.get(&caminho).await.ok()?
            };
            if let Ok(Some(bytes)) = tokio::time::timeout(Duration::from_secs(3), arquivo).await {
                marca.logo = tokio::task::spawn_blocking(move || preparar_logo(bytes))
                    .await
                    .ok()
                    .flatten();
            }
        }
        marca
    }
}

pub struct MarcaPdf {
    pub nome: String,
    pub primaria: String,
    pub secundaria: String,
    pub destaque: String,
    pub superficie: String,
    pub borda: String,
    logo: Option<(Vec<u8>, u32, u32)>,
}

impl MarcaPdf {
    pub(crate) fn nova(identidade: Option<&IdentidadeVisual>, nome_padrao: &str) -> Self {
        let aparencia = identidade.map(|i| &i.aparencia);
        Self {
            nome: identidade
                .and_then(|i| i.nome.clone())
                .unwrap_or_else(|| nome_padrao.into()),
            primaria: cor_pdf(
                identidade.and_then(|i| i.primaria.as_deref()),
                "0.020 0.251 0.329",
                1.0,
            ),
            secundaria: cor_pdf(
                identidade.and_then(|i| i.secundaria.as_deref()),
                "0.102 0.435 0.541",
                1.0,
            ),
            destaque: cor_pdf(
                identidade.and_then(|i| i.destaque.as_deref()),
                "0.937 0.765 0.447",
                1.0,
            ),
            superficie: cor_pdf(
                aparencia.and_then(|a| a.fundo_cartoes.as_deref()),
                "0.941 0.957 0.965",
                0.13,
            ),
            borda: cor_pdf(
                aparencia.and_then(|a| a.borda_cartoes.as_deref()),
                "0.875 0.895 0.910",
                1.0,
            ),
            logo: None,
        }
    }

    pub(crate) fn jpeg(&self) -> (&[u8], u32, u32) {
        match &self.logo {
            Some((bytes, largura, altura)) => (bytes, *largura, *altura),
            None => (LOGO_OFICIAL, 900, 537),
        }
    }

    pub(crate) fn desenhar_logo(&self, x: f32, y: f32, largura: f32, altura: f32) -> String {
        let (_, px, py) = self.jpeg();
        let escala = (largura / px as f32).min(altura / py as f32);
        let w = px as f32 * escala;
        let h = py as f32 * escala;
        let left = x + (largura - w) / 2.0;
        let bottom = y + (altura - h) / 2.0;
        format!("q {w:.1} 0 0 {h:.1} {left:.1} {bottom:.1} cm /Im1 Do Q")
    }
}

fn cor_pdf(cor: Option<&str>, fallback: &str, intensidade: f32) -> String {
    let Some(hex) = cor
        .and_then(|v| v.strip_prefix('#'))
        .filter(|v| v.len() == 6)
    else {
        return fallback.into();
    };
    let Ok(valor) = u32::from_str_radix(hex, 16) else {
        return fallback.into();
    };
    let canal = |deslocamento| {
        let rgb = ((valor >> deslocamento) & 255_u32) as f32 / 255.0;
        1.0 - (1.0 - rgb) * intensidade
    };
    format!("{:.4} {:.4} {:.4}", canal(16), canal(8), canal(0))
}

fn preparar_logo(bytes: Vec<u8>) -> Option<(Vec<u8>, u32, u32)> {
    if bytes.len() > 2 * 1024 * 1024 {
        return None;
    }
    let mut leitor = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limites = Limits::default();
    limites.max_image_width = Some(4096);
    limites.max_image_height = Some(4096);
    limites.max_alloc = Some(80 * 1024 * 1024);
    leitor.limits(limites);
    let rgba = leitor.decode().ok()?.thumbnail(720, 720).into_rgba8();
    let rgb = image::RgbImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let [r, g, b, alpha] = rgba.get_pixel(x, y).0;
        let alpha = u16::from(alpha);
        let branco = |canal| ((u16::from(canal) * alpha + 255 * (255 - alpha) + 127) / 255) as u8;
        image::Rgb([branco(r), branco(g), branco(b)])
    });
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 88)
        .encode_image(&rgb)
        .ok()?;
    Some((jpeg, rgb.width(), rgb.height()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converte_logo_transparente_em_jpeg_para_pdf() {
        let logo = image::RgbaImage::from_pixel(1000, 200, image::Rgba([17, 20, 24, 0]));
        let mut arquivo = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(logo)
            .write_to(&mut arquivo, image::ImageFormat::Png)
            .unwrap();
        let (jpeg, largura, altura) = preparar_logo(arquivo.into_inner()).unwrap();
        assert_eq!((largura, altura), (720, 144));
        let imagem = image::load_from_memory(&jpeg).unwrap().into_rgb8();
        assert_eq!(imagem.get_pixel(0, 0).0, [255, 255, 255]);
        assert!(preparar_logo(vec![0; 8]).is_none());
    }
}
