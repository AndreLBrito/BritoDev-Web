import creator from './creator-pages.json' with { type: 'json' };
import dev from './dev-pages.json' with { type: 'json' };
import media from './media-pages.json' with { type: 'json' };
import pages from './image-pages.json' with { type: 'json' };
import voice from './teleprompter.json' with { type: 'json' };
import type { SupportedLanguage } from './language.service';
const labels = {
  'pt-BR': { media: 'Áudio e vídeo', images: 'Imagens', all: 'Todas as ferramentas' },
  en: { media: 'Audio and video', images: 'Images', all: 'All tools' },
  es: { media: 'Audio y vídeo', images: 'Imágenes', all: 'Todas las herramientas' },
};
export function toolNavigation(lang: SupportedLanguage) {
  return {
    ...labels[lang],
    creators: { 'pt-BR': 'Criadores', en: 'Creators', es: 'Creadores' }[lang],
    manager: creator.manager[lang],
    publisher: creator.publisher[lang],
    devGroups: [
      {
        label: { 'pt-BR': 'Desenvolvedores', en: 'Developers', es: 'Desarrolladores' }[lang],
        items: [
          dev.json,
          dev.base64,
          dev.uuid,
          dev.data,
          dev.format,
          dev.code,
          dev.db,
          dev.compare,
          dev.codec,
          dev.files,
          dev.time,
          dev.text,
        ].map((p) => p[lang]),
      },
      {
        label: lang === 'en' ? 'Brazil' : 'Brasil',
        items: [
          dev.cpf,
          dev.cnpj,
          dev.cep,
          dev.lookup,
          dev.docs,
          dev.mock,
          dev.fiscal,
          dev.tables,
        ].map((p) => p[lang]),
      },
    ],
    catalog: pages.catalog[lang],
    tele: { ...voice[lang], label: 'Teleprompter' },
    mediaTools: [
      media.screen,
      media.record,
      media.audio,
      media.trimAudio,
      media.silence,
      media.convertAudio,
      media.video,
      media.trimVideo,
      media.convertVideo,
      media.extract,
      media.gif,
      media.subtitles,
    ].map((p) => p[lang]),
    editor: pages.editor[lang],
    actions: [pages.compress, pages.convert, pages.resize, pages.crop, pages.rotate].map(
      (p) => p[lang],
    ),
  };
}
