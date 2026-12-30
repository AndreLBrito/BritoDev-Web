import creator from './creator-pages.json';
import dev from './dev-pages.json';
import media from './media-pages.json';
import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import pages from './image-pages.json';
import tools from './teleprompter.json';

export type SupportedLanguage = 'pt-BR' | 'es' | 'en';
type Page =
  | 'home'
  | 'notFound'
  | 'teleprompter'
  | keyof typeof pages
  | keyof typeof media
  | keyof typeof dev
  | keyof typeof creator;

const siteOrigin = 'https://britodev.com.br';
const languagePaths: Record<SupportedLanguage, string> = {
  'pt-BR': '/pt-br/',
  es: '/es/',
  en: '/en/',
};

const portuguese = {
  'language.label': 'Selecionar idioma',
  'language.portuguese': 'Português',
  'language.spanish': 'Español',
  'language.english': 'English',
  'nav.skip': 'Ir para o conteúdo',
  'nav.open': 'Abrir menu',
  'nav.close': 'Fechar menu',
  'nav.main': 'Navegação principal',
  'nav.services': 'Serviços',
  'nav.process': 'Como trabalho',
  'nav.projects': 'Projetos',
  'nav.about': 'Sobre',
  'nav.contact': 'Contato profissional',
  'hero.availability': 'Atendimento a projetos sob demanda',
  'hero.eyebrow': 'Desenvolvimento sob demanda em C#/.NET e web',
  'hero.title': 'Sistemas, APIs e integrações',
  'hero.titleAccent': 'sob medida para destravar sua operação.',
  'hero.description':
    'Ajudo empresas e times de tecnologia a criar sistemas, conectar ferramentas e evoluir software legado sem travar a operação.',
  'hero.primaryAction': 'Solicitar uma avaliação',
  'hero.secondaryAction': 'Examinar projetos técnicos',
  'hero.professionalInfo': 'Informações profissionais',
  'hero.location': 'Espírito Santo · trabalho remoto',
  'hero.audience': 'Empresas e times de tecnologia',
  'hero.visualLabel': 'Foto de André Brito e tecnologias principais',
  'hero.photoAlt': 'André Brito, desenvolvedor de software e fundador da BritoDev',
  'hero.status': 'status: disponível para novos projetos e parcerias_',
  'hero.summaryLabel': 'Resumo de atuação',
  'hero.proofExperienceTitle': 'Desde 2017',
  'hero.proofExperienceText': 'experiência profissional',
  'hero.proofSystemsTitle': 'ERP e APIs',
  'hero.proofSystemsText': 'sistemas e integrações de negócio',
  'hero.proofDemandTitle': 'Sob demanda',
  'hero.proofDemandText': 'análise, entrega e manutenção',
  'services.eyebrow': 'Escopo de atuação',
  'services.title': 'Soluções digitais com responsabilidade técnica.',
  'services.webTitle': 'Sites institucionais e aplicações web',
  'services.webDescription':
    'Interfaces responsivas para apresentação institucional, captação de oportunidades e apoio a processos internos.',
  'services.webItem1': 'Navegação responsiva e acessível',
  'services.webItem2': 'Estrutura preparada para manutenção',
  'services.apiTitle': 'APIs e sistemas de negócio',
  'services.apiDescription':
    'Centralize regras comerciais e dados críticos em APIs e sistemas projetados para preservar segurança, consistência e rastreabilidade.',
  'services.apiItem1': 'Regras de negócio e integrações',
  'services.apiItem2': 'Bancos relacionais e autenticação',
  'services.automationTitle': 'Automação e integração de processos',
  'services.automationDescription':
    'Conecte ERP, e-commerce e ferramentas internas para reduzir digitação manual, retrabalho e falhas operacionais.',
  'services.automationItem1': 'Processos conectados',
  'services.automationItem2': 'Execução controlada e rastreável',
  'services.maintenanceTitle': 'Manutenção e evolução de sistemas',
  'services.maintenanceDescription':
    'Modernize sistemas em Delphi, Lazarus e .NET de forma gradual, preservando a continuidade da operação.',
  'services.maintenanceItem1': 'Correção e refatoração de código legado',
  'services.maintenanceItem2': 'Testes e evolução incremental',
  'services.audiencesLabel': 'Públicos atendidos',
  'services.businessTag': 'Para negócios',
  'services.businessTitle': 'Pequenas empresas e profissionais',
  'services.businessText':
    'Troco planilhas dispersas e sistemas defasados por sistemas simples de usar, conectados às ferramentas da empresa. Você registra informações uma única vez, acompanha o trabalho da equipe em um lugar só e reduz retrabalho no dia a dia.',
  'services.techTag': 'Para parceiros tech',
  'services.techTitle': 'Software houses e agências',
  'services.techText':
    'Amplie sua capacidade de entrega sem ampliar a equipe fixa. Atuo sob demanda em APIs, integrações complexas e evolução de sistemas .NET, com código revisável, testes aplicáveis e decisões registradas.',
  'process.eyebrow': 'Como trabalho',
  'process.title': 'Um processo objetivo, com decisões verificáveis.',
  'process.lead':
    'O trabalho começa pela compreensão do problema, das restrições e dos critérios de aceite. Tecnologia e arquitetura são definidas a partir desse contexto.',
  'process.diagnoseTitle': 'Diagnosticar',
  'process.diagnoseText':
    'Contexto, objetivo, sistemas existentes, restrições e critérios de aceite.',
  'process.planTitle': 'Planejar',
  'process.planText':
    'Escopo, prioridades, riscos, escolhas técnicas e etapas de execução documentadas.',
  'process.implementTitle': 'Implementar',
  'process.implementText':
    'Desenvolvimento incremental, código revisável, testes aplicáveis e validação contínua.',
  'process.evolveTitle': 'Evoluir',
  'process.evolveText':
    'Entrega documentada, acompanhamento técnico e manutenção orientada por prioridade.',
  'process.note':
    'Escopo, decisões e andamento são comunicados de forma direta, com registro do que influencia prazo, custo e manutenção.',
  'projects.eyebrow': 'Projetos selecionados',
  'projects.title': 'Evidência técnica em repositórios públicos.',
  'projects.description':
    'Implementações que demonstram decisões de arquitetura, segurança, testes, observabilidade e experiência de uso.',
  'projects.all': 'Todos no GitHub',
  'projects.taskflowTag': 'Full stack · Kanban colaborativo',
  'projects.problem': 'Problema',
  'projects.solution': 'Solução',
  'projects.decisions': 'Decisões técnicas',
  'projects.delivery': 'Entrega',
  'projects.taskflowImageAlt': 'Quadro Kanban do sistema TaskFlow',
  'projects.taskflowProblem':
    'Equipes perdiam tempo coordenando tarefas em ferramentas separadas, sem controle fino de quem podia ver e alterar cada item.',
  'projects.taskflowSolution':
    'Sistema corporativo de Kanban colaborativo com permissões granulares, trilha de auditoria, métricas operacionais e notificações em tempo real.',
  'projects.taskflowDecisions':
    '.NET 10 no back-end, Angular 22 no front-end, PostgreSQL como banco principal e OpenTelemetry para observabilidade.',
  'projects.taskflowDelivery':
    'Aplicação full stack funcional, com repositório público disponível para inspeção.',
  'projects.pricewiseImageAlt': 'Tela de acesso da plataforma PriceWise Web',
  'projects.pricewiseProblem':
    'Acompanhar preços em várias fontes exigia consulta manual repetitiva e demorada.',
  'projects.pricewiseSolution':
    'Plataforma de monitoramento de preços com consulta, administração, histórico e configuração de alertas em uma única interface.',
  'projects.pricewiseDecisions':
    'API em .NET 10 com cache em Redis e processamento agendado, interface web em React, PostgreSQL como banco principal.',
  'projects.pricewiseDelivery':
    'Web e API em repositórios públicos separados, prontos para inspeção.',
  'projects.taskflowText':
    'Sistema corporativo colaborativo com controle granular de permissões, trilha de auditoria, métricas e observabilidade — uma arquitetura preparada para ambientes multiusuário exigentes.',
  'projects.taskflowTech': 'Tecnologias do TaskFlow',
  'projects.exploreRepository': 'Explorar repositório',
  'projects.pricewiseTag': 'Full stack · Monitoramento de preços',
  'projects.webExperience': 'Interface e experiência de uso',
  'projects.webFeatures': 'Produtos · lojas · histórico · alertas',
  'projects.apiProcessing': 'Regras, segurança e processamento',
  'projects.apiFeatures': 'Autenticação · preços · notificações',
  'projects.pricewiseText':
    'A interface web e a API têm responsabilidades separadas para reduzir acoplamento, facilitar a manutenção e permitir evolução independente. Essa arquitetura favorece resiliência e protege o tempo de vida do software.',
  'projects.frontend': 'Front-end',
  'projects.frontendText':
    'Interface React focada em consulta, administração, histórico e configuração de alertas.',
  'projects.backend': 'Back-end',
  'projects.backendText':
    'API .NET que centraliza dados, segurança, cache e processamento agendado.',
  'projects.pricewiseTech': 'Tecnologias da solução PriceWise',
  'projects.pricewiseRepos': 'Repositórios da solução PriceWise',
  'projects.webRepository': 'Repositório Web',
  'projects.apiRepository': 'Repositório API',
  'projects.otherLabel': 'Outros experimentos públicos',
  'projects.otherTag': 'Repositórios complementares',
  'projects.otherTitle': 'Exemplos em Lazarus e outros experimentos',
  'projects.otherText':
    'Exemplos e experimentos usados para registrar soluções, validar abordagens e manter referências técnicas.',
  'projects.viewExamples': 'Ver exemplos',
  'about.eyebrow': 'Experiência profissional',
  'about.title': 'Atuação em sistemas de negócio e back-end .NET.',
  'about.lead':
    'Sou André Lucas de Brito, desenvolvedor back-end em Cariacica, Espírito Santo. Atuo profissionalmente desde 2017, com experiência em sistemas ERP, APIs REST, regras de negócio, integrações e bancos de dados relacionais.',
  'about.text':
    'Trabalhei com Pascal e Lazarus entre 2017 e 2020 e com C#/.NET entre 2020 e 2025 na Tecnobyte. Desde 2026, também desenvolvo projetos independentes sob demanda. A BritoDev reúne essa experiência para atender negócios e equipes de tecnologia com comunicação direta e critérios técnicos claros.',
  'about.cardLabel': 'Resumo técnico de André Brito',
  'about.codeLabel': 'Resumo profissional em formato de código',
  'about.codeClarity': 'clareza',
  'about.codeTests': 'testes',
  'about.codeObservability': 'observabilidade',
  'about.stackLabel': 'Tecnologias principais',
  'contact.eyebrow': 'Contato profissional',
  'contact.title': 'Descreva a necessidade técnica ou operacional.',
  'contact.text':
    'Compartilhe o contexto do projeto para uma avaliação inicial de escopo, riscos e próximos passos.',
  'contact.channel': 'Canal principal',
  'contact.emailAction': 'Enviar e-mail',
  'contact.linkedinAction': 'Falar pelo LinkedIn',
  'contact.location': 'Espírito Santo · atendimento remoto',
  'contact.briefLabel': 'Informações úteis para iniciar uma conversa',
  'contact.briefTag': 'Informações para avaliação',
  'contact.briefTitle': 'Inclua, se possível:',
  'contact.briefItem1': 'Qual é o problema ou objetivo principal?',
  'contact.briefItem2': 'Qual sistema ou stack está envolvido?',
  'contact.briefItem3': 'Existe prazo ou restrição crítica?',
  'contact.formName': 'Nome',
  'contact.formEmail': 'E-mail',
  'contact.formDemandType': 'Tipo de demanda',
  'contact.formSelect': 'Selecione uma opção',
  'contact.formDemandNew': 'Novo site ou sistema',
  'contact.formDemandIntegration': 'Integração ou automação',
  'contact.formDemandMaintenance': 'Manutenção ou evolução',
  'contact.formDemandPartnership': 'Parceria técnica',
  'contact.formProblem': 'Descrição do problema',
  'contact.formDeadline': 'Prazo (opcional)',
  'contact.formSubmit': 'Enviar mensagem',
  'contact.formSending': 'Enviando...',
  'contact.formSuccess': 'Mensagem enviada com sucesso.',
  'contact.formError': 'Não foi possível enviar agora. Tente novamente ou use o e-mail.',
  'contact.formPrivacy':
    'Os dados são usados apenas para responder ao contato profissional e enviados ao e-mail da BritoDev.',
  'contact.emailSubject': 'Contato pelo site BritoDev',
  'footer.copy': 'Copiar',
  'footer.copied': 'Copiado!',
  'footer.copyError': 'Selecione o endereço e copie manualmente.',
  'footer.message': 'Enviar uma mensagem',
  'footer.mailApp': 'Abrir aplicativo de e-mail',
  'footer.close': 'Fechar',
  'footer.navLabel': 'Contato e redes profissionais',
  'footer.privacyTitle': 'Política de privacidade',
  'footer.privacyText':
    'O teleprompter guarda roteiros, preferências e modelos de voz no navegador. O microfone só é usado com permissão. O reconhecimento é local e as gravações opcionais ficam na memória da aba. Baixe os áudios antes de sair. Roteiro, voz e transcrição não são enviados ao site nem aos eventos de navegação. Para apagar os dados locais, limpe os dados do site no navegador. Nome, e-mail e informações da demanda enviados pelo formulário são usados somente para responder ao contato profissional. A entrega da mensagem utiliza a infraestrutura da Cloudflare e o serviço ShipMyForm. Nenhum dado do formulário é incluído nos eventos de navegação. Para solicitar correção ou exclusão, escreva para contato@britodev.com.br.',
  'footer.credit': 'Desenvolvido por André Brito.',
  'footer.backToTop': 'Voltar ao topo',
  'notFound.title': 'Página não encontrada',
  'notFound.text': 'O endereço informado não corresponde a uma página disponível.',
  'notFound.action': 'Voltar para a página inicial',
  'meta.homeTitle': 'BritoDev | Desenvolvimento de software e integrações',
  'meta.notFoundTitle': 'Página não encontrada | BritoDev',
  'meta.description':
    'Desenvolvimento de sites, sistemas, APIs, automações e integrações com experiência em C#/.NET, Delphi e Lazarus.',
  'meta.socialDescription':
    'Desenvolvimento de software para empresas, profissionais, software houses e agências.',
  'meta.organizationDescription':
    'Desenvolvimento de sites, sistemas, APIs, automações e integrações.',
  'meta.jobTitle': 'Desenvolvedor de software',
  'meta.integrations': 'Integrações',
} as const;

export type TranslationKey = keyof typeof portuguese;
type TranslationDictionary = Record<TranslationKey, string>;

const spanish: TranslationDictionary = {
  'language.label': 'Seleccionar idioma',
  'language.portuguese': 'Português',
  'language.spanish': 'Español',
  'language.english': 'English',
  'nav.skip': 'Ir al contenido',
  'nav.open': 'Abrir menú',
  'nav.close': 'Cerrar menú',
  'nav.main': 'Navegación principal',
  'nav.services': 'Servicios',
  'nav.process': 'Cómo trabajo',
  'nav.projects': 'Proyectos',
  'nav.about': 'Sobre mí',
  'nav.contact': 'Contacto profesional',
  'hero.availability': 'Atención a proyectos bajo demanda',
  'hero.eyebrow': 'Desarrollo bajo demanda en C#/.NET y web',
  'hero.title': 'Sistemas, API e integraciones',
  'hero.titleAccent': 'a medida para desbloquear su operación.',
  'hero.description':
    'Ayudo a empresas y equipos de tecnología a crear sistemas, conectar herramientas y evolucionar software heredado sin detener la operación.',
  'hero.primaryAction': 'Solicitar una evaluación',
  'hero.secondaryAction': 'Examinar proyectos técnicos',
  'hero.professionalInfo': 'Información profesional',
  'hero.location': 'Espírito Santo · trabajo remoto',
  'hero.audience': 'Empresas y equipos de tecnología',
  'hero.visualLabel': 'Foto de André Brito y tecnologías principales',
  'hero.photoAlt': 'André Brito, desarrollador de software y fundador de BritoDev',
  'hero.status': 'estado: disponible para nuevos proyectos y alianzas_',
  'hero.summaryLabel': 'Resumen de experiencia',
  'hero.proofExperienceTitle': 'Desde 2017',
  'hero.proofExperienceText': 'experiencia profesional',
  'hero.proofSystemsTitle': 'ERP y API',
  'hero.proofSystemsText': 'sistemas e integraciones de negocio',
  'hero.proofDemandTitle': 'Bajo demanda',
  'hero.proofDemandText': 'análisis, entrega y mantenimiento',
  'services.eyebrow': 'Ámbito de actuación',
  'services.title': 'Soluciones digitales con responsabilidad técnica.',
  'services.webTitle': 'Sitios institucionales y aplicaciones web',
  'services.webDescription':
    'Interfaces adaptables para presentación institucional, captación de oportunidades y apoyo a procesos internos.',
  'services.webItem1': 'Navegación adaptable y accesible',
  'services.webItem2': 'Estructura preparada para mantenimiento',
  'services.apiTitle': 'API y sistemas de negocio',
  'services.apiDescription':
    'Centralice reglas comerciales y datos críticos en API y sistemas diseñados para preservar la seguridad, consistencia y trazabilidad.',
  'services.apiItem1': 'Reglas de negocio e integraciones',
  'services.apiItem2': 'Bases de datos relacionales y autenticación',
  'services.automationTitle': 'Automatización e integración de procesos',
  'services.automationDescription':
    'Conecte su ERP, comercio electrónico y herramientas internas para reducir la entrada manual, el retrabajo y los fallos operativos.',
  'services.automationItem1': 'Procesos conectados',
  'services.automationItem2': 'Ejecución controlada y trazable',
  'services.maintenanceTitle': 'Mantenimiento y evolución de sistemas',
  'services.maintenanceDescription':
    'Modernice sistemas en Delphi, Lazarus y .NET de forma gradual, preservando la continuidad de la operación.',
  'services.maintenanceItem1': 'Corrección y refactorización de código heredado',
  'services.maintenanceItem2': 'Pruebas y evolución incremental',
  'services.audiencesLabel': 'Públicos atendidos',
  'services.businessTag': 'Para negocios',
  'services.businessTitle': 'Pequeñas empresas y profesionales',
  'services.businessText':
    'Sustituyo hojas de cálculo dispersas y sistemas desactualizados por sistemas fáciles de usar, conectados con las herramientas de la empresa. La información se registra una sola vez, el trabajo del equipo se acompaña en un único lugar y se reduce el retrabajo diario.',
  'services.techTag': 'Para socios tecnológicos',
  'services.techTitle': 'Empresas de software y agencias',
  'services.techText':
    'Amplíe su capacidad de entrega sin aumentar el equipo fijo. Trabajo bajo demanda en API, integraciones complejas y evolución de sistemas .NET, con código revisable, pruebas aplicables y decisiones registradas.',
  'process.eyebrow': 'Cómo trabajo',
  'process.title': 'Un proceso objetivo, con decisiones verificables.',
  'process.lead':
    'El trabajo comienza con la comprensión del problema, las restricciones y los criterios de aceptación. La tecnología y la arquitectura se definen a partir de ese contexto.',
  'process.diagnoseTitle': 'Diagnosticar',
  'process.diagnoseText':
    'Contexto, objetivo, sistemas existentes, restricciones y criterios de aceptación.',
  'process.planTitle': 'Planificar',
  'process.planText':
    'Alcance, prioridades, riesgos, decisiones técnicas y etapas de ejecución documentadas.',
  'process.implementTitle': 'Implementar',
  'process.implementText':
    'Desarrollo incremental, código revisable, pruebas aplicables y validación continua.',
  'process.evolveTitle': 'Evolucionar',
  'process.evolveText':
    'Entrega documentada, seguimiento técnico y mantenimiento orientado por prioridades.',
  'process.note':
    'El alcance, las decisiones y el progreso se comunican de forma directa, registrando lo que influye en el plazo, el costo y el mantenimiento.',
  'projects.eyebrow': 'Proyectos seleccionados',
  'projects.title': 'Evidencia técnica en repositorios públicos.',
  'projects.description':
    'Implementaciones que demuestran decisiones de arquitectura, seguridad, pruebas, observabilidad y experiencia de uso.',
  'projects.all': 'Todos en GitHub',
  'projects.taskflowTag': 'Full stack · Kanban colaborativo',
  'projects.problem': 'Problema',
  'projects.solution': 'Solución',
  'projects.decisions': 'Decisiones técnicas',
  'projects.delivery': 'Entrega',
  'projects.taskflowImageAlt': 'Tablero Kanban del sistema TaskFlow',
  'projects.taskflowProblem':
    'Los equipos perdían tiempo coordinando tareas en herramientas separadas, sin un control preciso de quién podía ver y modificar cada elemento.',
  'projects.taskflowSolution':
    'Sistema corporativo de Kanban colaborativo con permisos granulares, registro de auditoría, métricas operativas y notificaciones en tiempo real.',
  'projects.taskflowDecisions':
    '.NET 10 en el back-end, Angular 22 en el front-end, PostgreSQL como base principal y OpenTelemetry para observabilidad.',
  'projects.taskflowDelivery':
    'Aplicación full stack funcional, con repositorio público disponible para inspección.',
  'projects.pricewiseImageAlt': 'Pantalla de acceso de la plataforma PriceWise Web',
  'projects.pricewiseProblem':
    'Seguir precios en varias fuentes exigía consultas manuales repetitivas y demoradas.',
  'projects.pricewiseSolution':
    'Plataforma de seguimiento de precios con consulta, administración, historial y configuración de alertas en una única interfaz.',
  'projects.pricewiseDecisions':
    'API en .NET 10 con caché Redis y procesamiento programado, interfaz web en React y PostgreSQL como base principal.',
  'projects.pricewiseDelivery':
    'Web y API en repositorios públicos separados, listos para inspección.',
  'projects.taskflowText':
    'Sistema corporativo colaborativo con control granular de permisos, registro de auditoría, métricas y observabilidad: una arquitectura preparada para entornos multiusuario exigentes.',
  'projects.taskflowTech': 'Tecnologías de TaskFlow',
  'projects.exploreRepository': 'Explorar repositorio',
  'projects.pricewiseTag': 'Full stack · Monitoreo de precios',
  'projects.webExperience': 'Interfaz y experiencia de uso',
  'projects.webFeatures': 'Productos · tiendas · historial · alertas',
  'projects.apiProcessing': 'Reglas, seguridad y procesamiento',
  'projects.apiFeatures': 'Autenticación · precios · notificaciones',
  'projects.pricewiseText':
    'La interfaz web y la API tienen responsabilidades separadas para reducir el acoplamiento, facilitar el mantenimiento y permitir una evolución independiente. Esta arquitectura favorece la resiliencia y protege la vida útil del software.',
  'projects.frontend': 'Front-end',
  'projects.frontendText':
    'Interfaz React centrada en consulta, administración, historial y configuración de alertas.',
  'projects.backend': 'Back-end',
  'projects.backendText':
    'API .NET que centraliza datos, seguridad, caché y procesamiento programado.',
  'projects.pricewiseTech': 'Tecnologías de la solución PriceWise',
  'projects.pricewiseRepos': 'Repositorios de la solución PriceWise',
  'projects.webRepository': 'Repositorio Web',
  'projects.apiRepository': 'Repositorio API',
  'projects.otherLabel': 'Otros experimentos públicos',
  'projects.otherTag': 'Repositorios complementarios',
  'projects.otherTitle': 'Ejemplos en Lazarus y otros experimentos',
  'projects.otherText':
    'Ejemplos y experimentos utilizados para registrar soluciones, validar enfoques y mantener referencias técnicas.',
  'projects.viewExamples': 'Ver ejemplos',
  'about.eyebrow': 'Experiencia profesional',
  'about.title': 'Experiencia en sistemas de negocio y back-end .NET.',
  'about.lead':
    'Soy André Lucas de Brito, desarrollador back-end en Cariacica, Espírito Santo. Trabajo profesionalmente desde 2017, con experiencia en sistemas ERP, API REST, reglas de negocio, integraciones y bases de datos relacionales.',
  'about.text':
    'Trabajé con Pascal y Lazarus entre 2017 y 2020 y con C#/.NET entre 2020 y 2025 en Tecnobyte. Desde 2026, también desarrollo proyectos independientes bajo demanda. BritoDev reúne esta experiencia para atender a negocios y equipos tecnológicos con comunicación directa y criterios técnicos claros.',
  'about.cardLabel': 'Resumen técnico de André Brito',
  'about.codeLabel': 'Resumen profesional en formato de código',
  'about.codeClarity': 'claridad',
  'about.codeTests': 'pruebas',
  'about.codeObservability': 'observabilidad',
  'about.stackLabel': 'Tecnologías principales',
  'contact.eyebrow': 'Contacto profesional',
  'contact.title': 'Describa la necesidad técnica u operativa.',
  'contact.text':
    'Comparta el contexto del proyecto para una evaluación inicial del alcance, los riesgos y los próximos pasos.',
  'contact.channel': 'Canal principal',
  'contact.emailAction': 'Enviar correo',
  'contact.linkedinAction': 'Hablar por LinkedIn',
  'contact.location': 'Espírito Santo · atención remota',
  'contact.briefLabel': 'Información útil para iniciar una conversación',
  'contact.briefTag': 'Información para evaluación',
  'contact.briefTitle': 'Incluya, si es posible:',
  'contact.briefItem1': '¿Cuál es el problema u objetivo principal?',
  'contact.briefItem2': '¿Qué sistema o stack está involucrado?',
  'contact.briefItem3': '¿Existe un plazo o una restricción crítica?',
  'contact.formName': 'Nombre',
  'contact.formEmail': 'Correo electrónico',
  'contact.formDemandType': 'Tipo de solicitud',
  'contact.formSelect': 'Seleccione una opción',
  'contact.formDemandNew': 'Nuevo sitio o sistema',
  'contact.formDemandIntegration': 'Integración o automatización',
  'contact.formDemandMaintenance': 'Mantenimiento o evolución',
  'contact.formDemandPartnership': 'Alianza técnica',
  'contact.formProblem': 'Descripción del problema',
  'contact.formDeadline': 'Plazo (opcional)',
  'contact.formSubmit': 'Enviar mensaje',
  'contact.formSending': 'Enviando...',
  'contact.formSuccess': 'Mensaje enviado con éxito.',
  'contact.formError': 'No se pudo enviar ahora. Inténtelo de nuevo o use el correo electrónico.',
  'contact.formPrivacy':
    'Los datos se utilizan únicamente para responder al contacto profesional y se envían al correo de BritoDev.',
  'contact.emailSubject': 'Contacto desde el sitio BritoDev',
  'footer.copy': 'Copiar',
  'footer.copied': '¡Copiado!',
  'footer.copyError': 'Selecciona la dirección y cópiala manualmente.',
  'footer.message': 'Enviar un mensaje',
  'footer.mailApp': 'Abrir aplicación de correo',
  'footer.close': 'Cerrar',
  'footer.navLabel': 'Contacto y redes profesionales',
  'footer.privacyTitle': 'Política de privacidad',
  'footer.privacyText':
    'El teleprompter guarda guiones, preferencias y modelos de voz en el navegador. El micrófono requiere permiso. El reconocimiento es local y las grabaciones opcionales se conservan en la memoria de la pestaña. Descárgalas antes de salir. El guion, la voz y la transcripción no se envían al sitio ni a los eventos de navegación. Para eliminarlos, borra los datos del sitio en el navegador. El nombre, correo electrónico y la información de la solicitud enviados por el formulario se usan únicamente para responder al contacto profesional. La entrega utiliza la infraestructura de Cloudflare y el servicio ShipMyForm. Ningún dato del formulario se incluye en los eventos de navegación. Para solicitar corrección o eliminación, escriba a contato@britodev.com.br.',
  'footer.credit': 'Desarrollado por André Brito.',
  'footer.backToTop': 'Volver arriba',
  'notFound.title': 'Página no encontrada',
  'notFound.text': 'La dirección indicada no corresponde a una página disponible.',
  'notFound.action': 'Volver a la página de inicio',
  'meta.homeTitle': 'BritoDev | Desarrollo de software e integraciones',
  'meta.notFoundTitle': 'Página no encontrada | BritoDev',
  'meta.description':
    'Desarrollo de sitios, sistemas, API, automatizaciones e integraciones con experiencia en C#/.NET, Delphi y Lazarus.',
  'meta.socialDescription':
    'Desarrollo de software para empresas, profesionales, empresas de software y agencias.',
  'meta.organizationDescription':
    'Desarrollo de sitios, sistemas, API, automatizaciones e integraciones.',
  'meta.jobTitle': 'Desarrollador de software',
  'meta.integrations': 'Integraciones',
};

const english: TranslationDictionary = {
  'language.label': 'Select language',
  'language.portuguese': 'Português',
  'language.spanish': 'Español',
  'language.english': 'English',
  'nav.skip': 'Skip to content',
  'nav.open': 'Open menu',
  'nav.close': 'Close menu',
  'nav.main': 'Main navigation',
  'nav.services': 'Services',
  'nav.process': 'How I work',
  'nav.projects': 'Projects',
  'nav.about': 'About',
  'nav.contact': 'Professional contact',
  'hero.availability': 'Available for on-demand projects',
  'hero.eyebrow': 'On-demand C#/.NET and web development',
  'hero.title': 'Custom systems, APIs, and integrations',
  'hero.titleAccent': 'built to unlock your operation.',
  'hero.description':
    'I help companies and technology teams build systems, connect tools, and evolve legacy software without disrupting operations.',
  'hero.primaryAction': 'Request an assessment',
  'hero.secondaryAction': 'Explore technical projects',
  'hero.professionalInfo': 'Professional information',
  'hero.location': 'Espírito Santo · remote work',
  'hero.audience': 'Companies and technology teams',
  'hero.visualLabel': 'Photo of André Brito and main technologies',
  'hero.photoAlt': 'André Brito, software developer and founder of BritoDev',
  'hero.status': 'status: available for new projects and partnerships_',
  'hero.summaryLabel': 'Experience summary',
  'hero.proofExperienceTitle': 'Since 2017',
  'hero.proofExperienceText': 'professional experience',
  'hero.proofSystemsTitle': 'ERP and APIs',
  'hero.proofSystemsText': 'business systems and integrations',
  'hero.proofDemandTitle': 'On demand',
  'hero.proofDemandText': 'analysis, delivery, and maintenance',
  'services.eyebrow': 'Areas of expertise',
  'services.title': 'Digital solutions with technical accountability.',
  'services.webTitle': 'Business websites and web applications',
  'services.webDescription':
    'Responsive interfaces for company presentation, lead generation, and internal process support.',
  'services.webItem1': 'Responsive and accessible navigation',
  'services.webItem2': 'Maintainable structure',
  'services.apiTitle': 'APIs and business systems',
  'services.apiDescription':
    'Centralize business rules and critical data in APIs and systems designed for security, consistency, and traceability.',
  'services.apiItem1': 'Business rules and integrations',
  'services.apiItem2': 'Relational databases and authentication',
  'services.automationTitle': 'Process automation and integration',
  'services.automationDescription':
    'Connect your ERP, e-commerce platform, and internal tools to reduce manual entry, rework, and operational errors.',
  'services.automationItem1': 'Connected processes',
  'services.automationItem2': 'Controlled and traceable execution',
  'services.maintenanceTitle': 'System maintenance and evolution',
  'services.maintenanceDescription':
    'Modernize Delphi, Lazarus, and .NET systems gradually while preserving operational continuity.',
  'services.maintenanceItem1': 'Legacy code fixes and refactoring',
  'services.maintenanceItem2': 'Testing and incremental evolution',
  'services.audiencesLabel': 'Clients served',
  'services.businessTag': 'For businesses',
  'services.businessTitle': 'Small businesses and professionals',
  'services.businessText':
    'I replace scattered spreadsheets and outdated systems with easy-to-use systems connected to the company’s tools. Information is entered once, the team’s work is tracked in one place, and daily rework is reduced.',
  'services.techTag': 'For technology partners',
  'services.techTitle': 'Software companies and agencies',
  'services.techText':
    'Expand delivery capacity without expanding your permanent team. I work on demand with APIs, complex integrations, and .NET system evolution, using reviewable code, appropriate tests, and documented decisions.',
  'process.eyebrow': 'How I work',
  'process.title': 'An objective process with verifiable decisions.',
  'process.lead':
    'The work starts by understanding the problem, constraints, and acceptance criteria. Technology and architecture are defined from that context.',
  'process.diagnoseTitle': 'Diagnose',
  'process.diagnoseText': 'Context, goals, existing systems, constraints, and acceptance criteria.',
  'process.planTitle': 'Plan',
  'process.planText':
    'Documented scope, priorities, risks, technical choices, and execution stages.',
  'process.implementTitle': 'Implement',
  'process.implementText':
    'Incremental development, reviewable code, appropriate tests, and continuous validation.',
  'process.evolveTitle': 'Evolve',
  'process.evolveText':
    'Documented delivery, technical follow-up, and priority-driven maintenance.',
  'process.note':
    'Scope, decisions, and progress are communicated directly, with a record of what affects schedule, cost, and maintenance.',
  'projects.eyebrow': 'Selected projects',
  'projects.title': 'Technical evidence in public repositories.',
  'projects.description':
    'Implementations that demonstrate architecture, security, testing, observability, and user experience decisions.',
  'projects.all': 'View all on GitHub',
  'projects.taskflowTag': 'Full stack · Collaborative Kanban',
  'projects.problem': 'Problem',
  'projects.solution': 'Solution',
  'projects.decisions': 'Technical decisions',
  'projects.delivery': 'Delivery',
  'projects.taskflowImageAlt': 'TaskFlow system Kanban board',
  'projects.taskflowProblem':
    'Teams lost time coordinating tasks across separate tools, without fine-grained control over who could view and change each item.',
  'projects.taskflowSolution':
    'A collaborative corporate Kanban system with granular permissions, an audit trail, operational metrics, and real-time notifications.',
  'projects.taskflowDecisions':
    '.NET 10 on the back end, Angular 22 on the front end, PostgreSQL as the primary database, and OpenTelemetry for observability.',
  'projects.taskflowDelivery':
    'A functional full-stack application with a public repository available for inspection.',
  'projects.pricewiseImageAlt': 'PriceWise Web platform sign-in screen',
  'projects.pricewiseProblem':
    'Tracking prices across multiple sources required repetitive and time-consuming manual checks.',
  'projects.pricewiseSolution':
    'A price monitoring platform with browsing, administration, history, and alert configuration in a single interface.',
  'projects.pricewiseDecisions':
    '.NET 10 API with Redis caching and scheduled processing, a React web interface, and PostgreSQL as the primary database.',
  'projects.pricewiseDelivery':
    'Web and API in separate public repositories, ready for inspection.',
  'projects.taskflowText':
    'A collaborative business system with granular permission controls, an audit trail, metrics, and observability—an architecture prepared for demanding multi-user environments.',
  'projects.taskflowTech': 'TaskFlow technologies',
  'projects.exploreRepository': 'Explore repository',
  'projects.pricewiseTag': 'Full stack · Price tracking',
  'projects.webExperience': 'Interface and user experience',
  'projects.webFeatures': 'Products · stores · history · alerts',
  'projects.apiProcessing': 'Rules, security, and processing',
  'projects.apiFeatures': 'Authentication · prices · notifications',
  'projects.pricewiseText':
    'The web interface and API have separate responsibilities to reduce coupling, simplify maintenance, and enable independent evolution. This architecture supports resilience and protects the software’s useful life.',
  'projects.frontend': 'Front-end',
  'projects.frontendText':
    'React interface focused on browsing, administration, history, and alert configuration.',
  'projects.backend': 'Back-end',
  'projects.backendText':
    '.NET API that centralizes data, security, caching, and scheduled processing.',
  'projects.pricewiseTech': 'PriceWise solution technologies',
  'projects.pricewiseRepos': 'PriceWise solution repositories',
  'projects.webRepository': 'Web repository',
  'projects.apiRepository': 'API repository',
  'projects.otherLabel': 'Other public experiments',
  'projects.otherTag': 'Additional repositories',
  'projects.otherTitle': 'Lazarus examples and other experiments',
  'projects.otherText':
    'Examples and experiments used to document solutions, validate approaches, and maintain technical references.',
  'projects.viewExamples': 'View examples',
  'about.eyebrow': 'Professional experience',
  'about.title': 'Experience in business systems and .NET back-end development.',
  'about.lead':
    'I am André Lucas de Brito, a back-end developer based in Cariacica, Espírito Santo. I have worked professionally since 2017, with experience in ERP systems, REST APIs, business rules, integrations, and relational databases.',
  'about.text':
    'I worked with Pascal and Lazarus from 2017 to 2020 and with C#/.NET from 2020 to 2025 at Tecnobyte. Since 2026, I have also developed independent projects on demand. BritoDev brings this experience together to serve businesses and technology teams with direct communication and clear technical criteria.',
  'about.cardLabel': 'Technical summary of André Brito',
  'about.codeLabel': 'Professional summary in code format',
  'about.codeClarity': 'clarity',
  'about.codeTests': 'testing',
  'about.codeObservability': 'observability',
  'about.stackLabel': 'Main technologies',
  'contact.eyebrow': 'Professional contact',
  'contact.title': 'Describe your technical or operational need.',
  'contact.text':
    'Share the project context for an initial assessment of scope, risks, and next steps.',
  'contact.channel': 'Primary channel',
  'contact.emailAction': 'Send an email',
  'contact.linkedinAction': 'Talk on LinkedIn',
  'contact.location': 'Espírito Santo · remote service',
  'contact.briefLabel': 'Useful information to start a conversation',
  'contact.briefTag': 'Assessment information',
  'contact.briefTitle': 'If possible, include:',
  'contact.briefItem1': 'What is the main problem or goal?',
  'contact.briefItem2': 'Which system or stack is involved?',
  'contact.briefItem3': 'Is there a critical deadline or constraint?',
  'contact.formName': 'Name',
  'contact.formEmail': 'Email',
  'contact.formDemandType': 'Request type',
  'contact.formSelect': 'Select an option',
  'contact.formDemandNew': 'New website or system',
  'contact.formDemandIntegration': 'Integration or automation',
  'contact.formDemandMaintenance': 'Maintenance or evolution',
  'contact.formDemandPartnership': 'Technical partnership',
  'contact.formProblem': 'Problem description',
  'contact.formDeadline': 'Deadline (optional)',
  'contact.formSubmit': 'Send message',
  'contact.formSending': 'Sending...',
  'contact.formSuccess': 'Message sent successfully.',
  'contact.formError': 'The message could not be sent. Try again or use email.',
  'contact.formPrivacy':
    'The data is used only to reply to the professional inquiry and is sent to BritoDev’s email.',
  'contact.emailSubject': 'Contact from the BritoDev website',
  'footer.copy': 'Copy',
  'footer.copied': 'Copied!',
  'footer.copyError': 'Select the address and copy it manually.',
  'footer.message': 'Send a message',
  'footer.mailApp': 'Open email app',
  'footer.close': 'Close',
  'footer.navLabel': 'Contact and professional networks',
  'footer.privacyTitle': 'Privacy policy',
  'footer.privacyText':
    'The teleprompter stores scripts, preferences and speech models in your browser. Microphone use requires permission. Recognition runs locally and optional recordings stay in tab memory. Download recordings before leaving. Scripts, voice and transcripts are not sent to the site or analytics. Clear site data in your browser to remove local data. The name, email, and request details submitted through the form are used only to reply to the professional inquiry. Message delivery uses Cloudflare infrastructure and the ShipMyForm service. No form data is included in navigation events. To request correction or deletion, email contato@britodev.com.br.',
  'footer.credit': 'Developed by André Brito.',
  'footer.backToTop': 'Back to top',
  'notFound.title': 'Page not found',
  'notFound.text': 'The address provided does not match an available page.',
  'notFound.action': 'Return to the home page',
  'meta.homeTitle': 'BritoDev | Software development and integrations',
  'meta.notFoundTitle': 'Page not found | BritoDev',
  'meta.description':
    'Websites, systems, APIs, automations, and integrations backed by experience in C#/.NET, Delphi, and Lazarus.',
  'meta.socialDescription':
    'Software development for companies, professionals, software firms, and agencies.',
  'meta.organizationDescription': 'Websites, systems, APIs, automations, and integrations.',
  'meta.jobTitle': 'Software developer',
  'meta.integrations': 'Integrations',
};

const dictionaries: Record<SupportedLanguage, TranslationDictionary> = {
  'pt-BR': portuguese,
  es: spanish,
  en: english,
};

const languageStorageKey = 'britodev-language';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly document = inject(DOCUMENT);
  private readonly meta = inject(Meta);
  private readonly title = inject(Title);
  private readonly currentPage = signal<Page>('home');
  private readonly selectedLanguage = signal<SupportedLanguage>(this.getInitialLanguage());

  readonly language = this.selectedLanguage.asReadonly();

  constructor() {
    effect(() => {
      const language = this.selectedLanguage();
      const page = this.currentPage();
      this.applyDocumentLanguage(language, page);
    });
  }

  t(key: TranslationKey): string {
    return dictionaries[this.selectedLanguage()][key];
  }

  setLanguage(language: SupportedLanguage): void {
    this.selectedLanguage.set(language);
    try {
      localStorage.setItem(languageStorageKey, language);
    } catch {
      // The language still changes when storage is unavailable.
    }
  }

  pathForLanguage(language: SupportedLanguage): string {
    const tool = this.toolInfo(language);
    return tool ? '/' + tool.path + '/' : languagePaths[language];
  }

  toolPath(language = this.language()): string {
    return '/' + pages.catalog[language].path + '/';
  }

  toolsLabel(): string {
    return tools[this.language()].label;
  }

  isTool(): boolean {
    return !!this.toolInfo(this.language());
  }
  readonly page = this.currentPage.asReadonly();

  private toolInfo(language: SupportedLanguage) {
    const page = this.currentPage();
    if (page === 'home' || page === 'notFound') return null;
    return page === 'teleprompter'
      ? tools[language]
      : { ...pages, ...media, ...creator, ...dev }[page][language];
  }

  currentPath(): string {
    return languagePaths[this.language()];
  }

  localizedAnchor(fragment: string): string {
    return `${this.currentPath()}#${fragment}`;
  }

  languageFromPath(path: string): SupportedLanguage | null {
    const firstSegment = path.split(/[?#]/, 1)[0].split('/').filter(Boolean)[0]?.toLowerCase();
    if (firstSegment === 'pt-br') return 'pt-BR';
    if (firstSegment === 'es') return 'es';
    if (firstSegment === 'en') return 'en';
    return null;
  }

  setPage(page: Page): void {
    this.currentPage.set(page);
  }

  emailHref(): string {
    return `mailto:contato@britodev.com.br?subject=${encodeURIComponent(this.t('contact.emailSubject'))}`;
  }

  private getInitialLanguage(): SupportedLanguage {
    try {
      const savedLanguage = localStorage.getItem(languageStorageKey);
      if (this.isSupportedLanguage(savedLanguage)) {
        return savedLanguage;
      }
    } catch {
      // Fall back to browser language detection.
    }

    const browserLanguages =
      typeof navigator === 'undefined'
        ? []
        : navigator.languages.length > 0
          ? navigator.languages
          : [navigator.language];
    for (const language of browserLanguages) {
      const normalizedLanguage = language.toLowerCase();
      if (normalizedLanguage.startsWith('pt')) return 'pt-BR';
      if (normalizedLanguage.startsWith('es')) return 'es';
      if (normalizedLanguage.startsWith('en')) return 'en';
    }

    return 'en';
  }

  private isSupportedLanguage(language: string | null): language is SupportedLanguage {
    return language === 'pt-BR' || language === 'es' || language === 'en';
  }

  private applyDocumentLanguage(language: SupportedLanguage, page: Page): void {
    const canonicalUrl = `${siteOrigin}${this.pathForLanguage(language)}`;
    this.document.documentElement.lang = language;
    const tool = this.toolInfo(language);
    this.title.setTitle(
      tool
        ? 'title' in tool && typeof tool.title === 'string'
          ? tool.title
          : tool.label + ' | BritoDev'
        : this.t(page === 'home' ? 'meta.homeTitle' : 'meta.notFoundTitle'),
    );

    const description = tool
      ? tool.description
      : page === 'home'
        ? this.t('meta.description')
        : this.t('notFound.text');
    this.meta.updateTag({ content: description, name: 'description' });
    this.meta.updateTag({
      content: this.isTool() ? description : this.t('meta.socialDescription'),
      property: 'og:description',
    });
    this.meta.updateTag({ content: this.title.getTitle(), property: 'og:title' });
    this.meta.updateTag({ content: canonicalUrl, property: 'og:url' });
    this.meta.updateTag({ content: this.getOpenGraphLocale(language), property: 'og:locale' });
    this.meta.updateTag({ content: this.t('hero.photoAlt'), property: 'og:image:alt' });
    this.meta.updateTag({
      content: this.isTool() ? description : this.t('meta.socialDescription'),
      name: 'twitter:description',
    });
    this.meta.updateTag({ content: this.title.getTitle(), name: 'twitter:title' });
    this.meta.updateTag({ content: this.t('hero.photoAlt'), name: 'twitter:image:alt' });
    this.updateCanonical(canonicalUrl);
    for (const link of this.document.querySelectorAll<HTMLLinkElement>('link[hreflang]')) {
      const code = link.hreflang;
      if (this.isSupportedLanguage(code)) link.href = siteOrigin + this.pathForLanguage(code);
      else if (code === 'x-default')
        link.href = siteOrigin + (this.isTool() ? this.pathForLanguage('pt-BR') : '/');
    }
    this.updateStructuredData(description);
  }

  private updateCanonical(url: string): void {
    const canonical = this.document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    canonical?.setAttribute('href', url);
  }

  private getOpenGraphLocale(language: SupportedLanguage): string {
    if (language === 'pt-BR') return 'pt_BR';
    if (language === 'es') return 'es_ES';
    return 'en_US';
  }

  private updateStructuredData(description: string): void {
    const element = this.document.getElementById('structured-data');
    if (!element) return;

    const language = this.selectedLanguage();
    const canonicalUrl = `${siteOrigin}${this.pathForLanguage(language)}`;

    element.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': 'https://britodev.com.br/#organization',
          name: 'BritoDev',
          url: 'https://britodev.com.br/',
          description: this.t('meta.organizationDescription'),
          email: 'contato@britodev.com.br',
          founder: { '@id': 'https://britodev.com.br/#andre-brito' },
          sameAs: ['https://github.com/AndreLBrito', 'https://www.linkedin.com/in/andrel-brito'],
        },
        {
          '@type': 'Person',
          '@id': 'https://britodev.com.br/#andre-brito',
          name: 'André Brito',
          jobTitle: this.t('meta.jobTitle'),
          url: canonicalUrl,
          image: 'https://britodev.com.br/images/andre-brito-studio.jpg',
          email: 'contato@britodev.com.br',
          worksFor: { '@id': 'https://britodev.com.br/#organization' },
          knowsAbout: [
            'C#',
            '.NET',
            'Angular',
            'Delphi',
            'Lazarus',
            'APIs',
            this.t('meta.integrations'),
          ],
          sameAs: ['https://github.com/AndreLBrito', 'https://www.linkedin.com/in/andrel-brito'],
        },
        {
          '@type': 'ProfessionalService',
          '@id': 'https://britodev.com.br/#service',
          name: 'BritoDev',
          url: canonicalUrl,
          image: 'https://britodev.com.br/images/britodev-social.jpg',
          email: 'contato@britodev.com.br',
          areaServed: 'Brasil',
          provider: { '@id': 'https://britodev.com.br/#andre-brito' },
          serviceType: [
            this.t('services.webTitle'),
            this.t('services.apiTitle'),
            this.t('services.automationTitle'),
            this.t('services.maintenanceTitle'),
          ],
        },
        {
          '@type': 'WebPage',
          '@id': `${canonicalUrl}#webpage`,
          url: canonicalUrl,
          name: this.title.getTitle(),
          description,
          inLanguage: language,
          about: { '@id': 'https://britodev.com.br/#organization' },
        },
      ],
    });
  }
}
