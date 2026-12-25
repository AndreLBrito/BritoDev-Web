import dev from './dev-pages.json';
import media from './media-pages.json';
import pages from './image-pages.json';
import voice from './teleprompter.json';
import type { SupportedLanguage } from './language.service';
const labels = {
  'pt-BR': { media: 'Áudio e vídeo', images: 'Imagens', all: 'Todas as ferramentas' },
  en: { media: 'Audio and video', images: 'Images', all: 'All tools' },
  es: { media: 'Audio y vídeo', images: 'Imágenes', all: 'Todas las herramientas' },
};
export function toolNavigation(lang: SupportedLanguage) {
  return {
    ...labels[lang],
    devGroups: [
      {
        label: { 'pt-BR': 'Desenvolvedores', en: 'Developers', es: 'Desarrolladores' }[lang],
        items: [dev.json, dev.base64, dev.uuid].map((p) => p[lang]),
      },
      {
        label: lang === 'en' ? 'Brazil' : 'Brasil',
        items: [dev.cpf, dev.cnpj, dev.cep].map((p) => p[lang]),
      },
    ],
    catalog: pages.catalog[lang],
    tele: voice[lang],
    mediaTools: [media.screen, media.audio, media.video, media.convertVideo, media.subtitles].map(
      (p) => p[lang],
    ),
    editor: pages.editor[lang],
    actions: [pages.compress, pages.convert, pages.resize, pages.crop, pages.rotate].map(
      (p) => p[lang],
    ),
  };
}
