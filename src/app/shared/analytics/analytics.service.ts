import { Injectable } from '@angular/core';

type EventProperties = Record<string, string>;

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  constructor() {
    document.addEventListener('click', (event) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-analytics]')
          : null;
      const cta = target?.dataset['analytics'];
      if (cta) this.track('cta_click', { cta });
    });
  }

  track(name: string, properties: EventProperties = {}): void {
    const payload = JSON.stringify({ name, properties });

    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/events', new Blob([payload], { type: 'application/json' }));
      return;
    }

    void fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
      keepalive: true,
    });
  }
}
