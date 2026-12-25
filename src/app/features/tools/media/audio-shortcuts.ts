import { Component, ElementRef, input, viewChild } from '@angular/core';
import { LucideKeyboard } from '@lucide/angular';
import type copy from './copy.json';

@Component({
  selector: 'app-audio-shortcuts',
  imports: [LucideKeyboard],
  templateUrl: './audio-shortcuts.html',
  styleUrls: ['./controls.scss', './audio-shortcuts.scss'],
  host: { '(document:keydown)': 'onKey($event)' },
})
export class AudioShortcuts {
  readonly t = input.required<typeof copy.en>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('help');
  onKey(event: KeyboardEvent) {
    if (
      event.key !== '?' ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest('input,textarea,select,dialog,[contenteditable]')
    )
      return;
    const el = this.dialog().nativeElement;
    if (el.closest('fieldset:disabled')) return;
    event.preventDefault();
    el.showModal();
  }
}
