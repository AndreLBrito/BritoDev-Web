import { Component, inject, signal } from '@angular/core';
import { LucideArrowUpRight, LucideCheck, LucideMail, LucideMapPin } from '@lucide/angular';
import { AnalyticsService } from '../../../../shared/analytics/analytics.service';
import { TrackClickDirective } from '../../../../shared/analytics/track-click.directive';
import { LanguageService } from '../../../../shared/i18n/language.service';

@Component({
  imports: [LucideArrowUpRight, LucideCheck, LucideMail, LucideMapPin, TrackClickDirective],
  selector: 'app-contact-section',
  styleUrl: './contact-section.scss',
  templateUrl: './contact-section.html',
})
export class ContactSection {
  private readonly analytics = inject(AnalyticsService);
  protected readonly i18n = inject(LanguageService);
  protected readonly submissionStatus = signal<'idle' | 'submitting' | 'success' | 'error'>('idle');

  protected async submitForm(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    this.submissionStatus.set('submitting');

    try {
      const response = await fetch('/api/contact', { method: 'POST', body: new FormData(form) });
      if (!response.ok) throw new Error('Contact request failed');

      form.reset();
      this.submissionStatus.set('success');
      this.analytics.track('contact_form_submit', { status: 'success' });
    } catch {
      this.submissionStatus.set('error');
      this.analytics.track('contact_form_submit', { status: 'error' });
    }
  }
}
