import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { knownPath, publicPaths } from '../i18n/site-pages';
import { toolActions, trackedCtas } from './events';

type EventProperties = Record<string, string>;
type EventName = 'cta_click' | 'contact_form_submit' | 'tool_use';

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly document = inject(DOCUMENT);

  constructor() {
    this.document.addEventListener('click', (event) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-analytics], [data-tool-use]')
          : null;
      const cta = target?.dataset['analytics'];
      const action = target?.dataset['toolUse'];
      if (cta && trackedCtas.has(cta)) this.track('cta_click', { cta });
      if (action && toolActions.has(action)) this.track('tool_use', { action });
    });
  }

  track(name: EventName, properties: EventProperties = {}): void {
    const location = this.document.location;
    const page = knownPath(location.pathname);
    if (!page) return;
    const sourcePage = knownPath(new URLSearchParams(location.search).get('from')) ?? page;
    const payload = JSON.stringify({
      name,
      properties: { ...properties, page, sourcePage, language: publicPaths.get(page) },
    });

    if (navigator.sendBeacon?.('/api/events', new Blob([payload], { type: 'application/json' })))
      return;
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  }
}
