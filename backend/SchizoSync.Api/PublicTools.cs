using System.Text.RegularExpressions;

internal static class PublicTools
{
  internal static bool AllowsStatic(HttpRequest request)
  {
    var path = request.Path.Value ?? "";
    if (request.Query["modo"] == "local" &&
        Regex.IsMatch(path, @"\A/(?:pt-br|en|es)/social-manager(?:/(?:index\.html)?)?\z", RegexOptions.IgnoreCase))
      return true;
    return Regex.IsMatch(path, @"\A/[A-Za-z0-9_-]+\.(?:js|css|woff2?|ttf)\z") ||
      (request.Path.StartsWithSegments("/icons") &&
        Regex.IsMatch(Path.GetExtension(path), @"\A\.(?:png|webp|svg|ico)\z")) ||
      path == "/social-manager.yaml";
  }

  internal static void Map(WebApplication app, bool hosted, bool publishingEnabled, bool privateOnly)
  {
    if (hosted) app.MapGet("/", (HttpContext context) => Home(context, true));
    app.MapGet("/schizosync/ferramentas", (HttpContext context) => Home(context, hosted));
    app.MapGet("/schizosync/tempo", Calculator);
    app.MapGet("/schizosync/calendario", Calendar);
    app.MapGet("/schizosync/estado", (HttpContext context) => Status(context, hosted, publishingEnabled, privateOnly));
  }

  private static IResult Home(HttpContext context, bool hosted)
  {
    var panel = context.User.Identity?.IsAuthenticated == true ? "Abrir painel" : "Tenho um convite";
    var panelUrl = context.User.Identity?.IsAuthenticated == true ? "/pt-br/social-manager/" : "/login";
    var intro = hosted
      ? "Prepare publicações e explore as ferramentas do SchizoSync. O painel sincronizado e os envios automáticos estão em homologação por convite."
      : "Prepare publicações e explore as ferramentas do SchizoSync.";
    var error = context.Request.Query["error"] == "oauth"
      ? "<p role=\"alert\">A autorização falhou. Confira se escolheu a conta Google vinculada ao convite.</p>" : "";
    return PublicChannelLookup.Page(context, "SchizoSync", $$"""
      <p>{{intro}}</p>
      {{error}}
      <div class="actions"><a class="button" href="/pt-br/social-manager/?modo=local">Abrir editor local</a>
        <a href="{{panelUrl}}">{{panel}}</a><a href="/schizosync/lista-de-espera">Entrar na lista de espera</a></div>
      <h2>Ferramentas sem login</h2>
      <ul>
        <li><a href="/schizosync/canais">Consultar ou comparar canais do YouTube</a></li>
        <li><a href="/schizosync/tempo">Calcular o tempo gasto publicando</a></li>
        <li><a href="/schizosync/calendario">Gerar um calendário de conteúdo</a></li>
        <li><a href="/schizosync/estado">Ver o estado das integrações</a></li>
      </ul>
      """);
  }

  private static IResult Calculator(HttpContext context) => PublicChannelLookup.Page(context, "Tempo gasto publicando", """
      <p>Compare o tempo do seu fluxo manual com o tempo que espera gastar em um fluxo organizado. Ajuste os valores para sua rotina.</p>
      <form id="time">
        <label for="videos">Vídeos por semana</label><input id="videos" type="number" min="1" max="1000" value="5" required>
        <label for="networks">Redes por vídeo</label><input id="networks" type="number" min="1" max="4" value="3" required>
        <label for="manual">Minutos no fluxo manual, por vídeo e por rede</label><input id="manual" type="number" min="0" max="300" value="8" required>
        <label for="organized">Minutos estimados no outro fluxo, por vídeo e por rede</label><input id="organized" type="number" min="0" max="300" value="3" required>
        <button type="submit">Calcular</button>
      </form>
      <p id="result" role="status"></p>
      <p class="muted">Estimativa para quatro semanas com os valores informados. O cálculo roda no navegador.</p>
      <p><a href="/schizosync/ferramentas">Voltar às ferramentas</a></p>
      """, """
      document.querySelector('#time').addEventListener('submit', event => {
        event.preventDefault();
        const value = id => document.querySelector('#' + id).valueAsNumber;
        const destinations = value('videos') * value('networks') * 4;
        const manual = destinations * value('manual') / 60;
        const organized = destinations * value('organized') / 60;
        const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
        document.querySelector('#result').textContent =
          'Fluxo manual: ' + format.format(manual) + ' h · Outro fluxo: ' + format.format(organized) +
          ' h · Economia estimada: ' + format.format(manual - organized) + ' h.';
      });
      """);

  private static IResult Calendar(HttpContext context) => PublicChannelLookup.Page(context, "Calendário de conteúdo", """
      <p>Monte uma agenda para quatro semanas e baixe o arquivo ICS. Os horários serão exibidos no fuso do calendário em que você importar.</p>
      <form id="calendar">
        <label for="start">Data do primeiro lembrete</label><input id="start" type="date" required>
        <label for="hour">Horário sugerido</label><input id="hour" type="time" value="18:00" required>
        <label for="frequency">Lembretes por semana</label>
        <select id="frequency"><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option><option value="5">5</option><option value="7">7</option></select>
        <fieldset><legend>Redes</legend>
          <label><input type="checkbox" data-network value="YouTube" checked> YouTube</label>
          <label><input type="checkbox" data-network value="Instagram"> Instagram</label>
          <label><input type="checkbox" data-network value="Facebook"> Facebook</label>
          <label><input type="checkbox" data-network value="TikTok"> TikTok</label>
        </fieldset>
        <button type="submit">Baixar calendário ICS</button>
      </form>
      <p id="result" role="status"></p>
      <p class="muted">O arquivo contém lembretes. A publicação é feita separadamente.</p>
      <p><a href="/schizosync/ferramentas">Voltar às ferramentas</a></p>
      """, """
      const start = document.querySelector('#start');
      const local = new Date();
      start.value = new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      document.querySelector('#calendar').addEventListener('submit', event => {
        event.preventDefault();
        const status = document.querySelector('#result');
        const names = [...document.querySelectorAll('[data-network]:checked')].map(input => input.value);
        if (!names.length) { status.textContent = 'Selecione ao menos uma rede.'; return; }
        const days = Number(document.querySelector('#frequency').value);
        const hour = document.querySelector('#hour').value.replace(':', '') + '00';
        const date = Date.parse(start.value + 'T00:00:00Z');
        const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BritoDev//SchizoSync//PT'];
        for (let week = 0; week < 4; week++) {
          for (let slot = 0; slot < days; slot++) {
            const day = new Date(date + (week * 7 + Math.floor(slot * 7 / days)) * 86400000)
              .toISOString().slice(0, 10).replaceAll('-', '');
            lines.push('BEGIN:VEVENT', 'UID:' + crypto.randomUUID() + '@schizosync',
              'DTSTAMP:' + stamp, 'DTSTART:' + day + 'T' + hour, 'DURATION:PT15M',
              'SUMMARY:Revisar publicação em ' + names.join(' / '),
              'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'DESCRIPTION:Revisar publicação',
              'END:VALARM', 'END:VEVENT');
          }
        }
        lines.push('END:VCALENDAR', '');
        const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }));
        const download = document.createElement('a');
        download.href = url; download.download = 'calendario-conteudo.ics'; download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status.textContent = 'Calendário com ' + (days * 4) + ' lembretes pronto para importar.';
      });
      """);

  private static IResult Status(HttpContext context, bool hosted, bool publishingEnabled, bool privateOnly) =>
    PublicChannelLookup.Page(context, "Estado das integrações", $$"""
      <p>Os selos indicam como cada rede funciona neste ambiente.</p>
      <dl>
        <div><dt>YouTube</dt><dd>{{(!publishingEnabled || privateOnly ? "Em homologação" : hosted ? "Automático para convidados" : "Automático")}}</dd>
          <small>{{(publishingEnabled && privateOnly ? "Piloto de envios privados por convite." : "Editor assistido disponível.")}}</small></div>
        <div><dt>Instagram</dt><dd>Assistido</dd><small>Envio automático em homologação.</small></div>
        <div><dt>Facebook</dt><dd>Assistido</dd><small>Envio automático em homologação.</small></div>
        <div><dt>TikTok</dt><dd>Assistido</dd><small>Envio automático em homologação.</small></div>
      </dl>
      <p><a href="/schizosync/ferramentas">Voltar às ferramentas</a></p>
      """);
}
